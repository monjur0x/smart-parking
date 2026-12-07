'use strict';
/* Smart Parking Management System — API + static server.
 * Serves the HTML/CSS/JS client and a JSON API backed by Neon Postgres.
 * Business rules are shared with the browser via ../data.js. */

const path = require('path');
const express = require('express');
const Data = require('../data.js');
const db = require('./db.js');
const auth = require('./auth.js');
const { hashPassword, verifyPassword } = require('./passwords.js');

const ROOT = path.join(__dirname, '..');
const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
// Resolve the bearer token (if any) for every API request.
app.use('/api', auth.attachUser);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new HttpError(status, message);
}
function requireResult(result) {
  if (!result || !result.ok) fail(400, (result && result.error) || 'Request could not be completed.');
  return result;
}
// Wrap async handlers so rejections reach the error middleware.
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Resolve the acting user's own id, or a target id for administrators.
function ownerId(req, requested) {
  if (req.user.role === 'administrator' && requested) return requested;
  return req.user.id;
}

// ---------------------------------------------------------------- health / state
app.get('/api/health', ah(async (req, res) => {
  await db.pool.query('SELECT 1');
  const { rows } = await db.pool.query('SELECT count(*)::int AS users FROM users');
  res.json({ ok: true, users: rows[0].users });
}));

app.get('/api/state', ah(async (req, res) => {
  res.json({ state: await db.readState() });
}));

// ---------------------------------------------------------------- auth
app.post('/api/auth/register', ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const created = Data.addUser(state, body);
    requireResult(created);
    created.user.passwordHash = hashPassword(body.password);
    delete created.user.password;
    return { user: Data.publicUser(created.user) };
  });
  const token = await auth.createSession(result.extra.user.id);
  res.status(201).json({ token, user: result.extra.user, state: result.state });
}));

app.post('/api/auth/login', ah(async (req, res) => {
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  const password = String((req.body && req.body.password) || '');
  const { rows } = await db.pool.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
  const row = rows[0];
  if (!row || !verifyPassword(password, row.password_hash)) fail(401, 'Invalid email or password.');
  if (!row.is_active) fail(403, 'This account is deactivated.');
  const user = auth.mapUserRow(row);
  const token = await auth.createSession(user.id);
  res.json({ token, user: auth.publicUser(user), state: await db.readState() });
}));

app.post('/api/auth/logout', ah(async (req, res) => {
  await auth.revokeSession(req.token);
  res.json({ ok: true });
}));

app.get('/api/auth/me', auth.requireAuth, ah(async (req, res) => {
  res.json({ user: auth.publicUser(req.user), state: await db.readState() });
}));

app.patch('/api/auth/profile', auth.requireAuth, ah(async (req, res) => {
  const patch = req.body || {};
  const result = await db.mutate(async (state) => {
    const updated = Data.updateUser(state, req.user.id, patch);
    requireResult(updated);
    if (patch.password) {
      updated.user.passwordHash = hashPassword(patch.password);
      delete updated.user.password;
    }
    return { user: Data.publicUser(updated.user) };
  });
  res.json({ user: result.extra.user, state: result.state });
}));

// ---------------------------------------------------------------- users (admin)
app.get('/api/users', auth.requireRole('administrator'), ah(async (req, res) => {
  const state = await db.readState();
  res.json({ users: state.users });
}));

app.post('/api/users', auth.requireRole('administrator'), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const created = Data.addUser(state, body);
    requireResult(created);
    created.user.passwordHash = hashPassword(body.password);
    delete created.user.password;
    return { user: Data.publicUser(created.user) };
  });
  res.status(201).json({ user: result.extra.user, state: result.state });
}));

app.patch('/api/users/:id/role', auth.requireRole('administrator'), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    requireResult(Data.setUserRole(state, req.params.id, (req.body || {}).role));
  });
  res.json({ state: result.state });
}));

app.patch('/api/users/:id/active', auth.requireRole('administrator'), ah(async (req, res) => {
  if (req.params.id === req.user.id && (req.body || {}).active === false) {
    fail(400, 'You cannot deactivate your own account.');
  }
  const result = await db.mutate(async (state) => {
    requireResult(Data.setUserActive(state, req.params.id, Boolean((req.body || {}).active)));
  });
  res.json({ state: result.state });
}));

// ---------------------------------------------------------------- vehicles
app.get('/api/vehicles', auth.requireAuth, ah(async (req, res) => {
  const state = await db.readState();
  const mine = req.query.mine === '1' || req.user.role !== 'administrator';
  res.json({ vehicles: mine ? Data.listVehicles(state, req.user.id) : Data.listVehicles(state) });
}));

app.post('/api/vehicles', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const created = Data.addVehicle(state, {
      userId: ownerId(req, body.userId),
      plate: body.plate,
      type: body.type,
      ownerName: body.ownerName,
      phone: body.phone,
    });
    return { vehicle: requireResult(created).vehicle };
  });
  res.status(201).json({ vehicle: result.extra.vehicle, state: result.state });
}));

app.patch('/api/vehicles/:id', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const vehicle = Data.getVehicle(state, req.params.id);
    if (!vehicle) fail(404, 'Vehicle not found.');
    if (req.user.role !== 'administrator' && vehicle.userId !== req.user.id) {
      fail(403, 'You can only edit your own vehicles.');
    }
    return { vehicle: requireResult(Data.updateVehicle(state, req.params.id, req.body || {})).vehicle };
  });
  res.json({ vehicle: result.extra.vehicle, state: result.state });
}));

app.patch('/api/vehicles/:id/active', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const vehicle = Data.getVehicle(state, req.params.id);
    if (!vehicle) fail(404, 'Vehicle not found.');
    if (req.user.role !== 'administrator' && vehicle.userId !== req.user.id) {
      fail(403, 'You can only manage your own vehicles.');
    }
    return { vehicle: requireResult(Data.setVehicleActive(state, req.params.id, Boolean((req.body || {}).active))).vehicle };
  });
  res.json({ vehicle: result.extra.vehicle, state: result.state });
}));

// ---------------------------------------------------------------- facility
app.get('/api/facility', ah(async (req, res) => {
  const state = await db.readState();
  res.json({ lots: Data.listLots(state), zones: state.zones, slots: Data.listSlots(state) });
}));

app.post('/api/facility/lots', auth.requireRole('administrator'), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const created = requireResult(Data.addLot(state, req.body || {}));
    return { lot: created.lot, zone: created.zone, slots: created.slots };
  });
  res.status(201).json({ ...result.extra, state: result.state });
}));

app.delete('/api/facility/lots/:id', auth.requireRole('administrator'), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    requireResult(Data.deleteLot(state, req.params.id));
  });
  res.json({ state: result.state });
}));

app.post('/api/facility/zones', auth.requireRole('administrator'), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const created = requireResult(Data.addZone(state, body.lotId, body.name));
    return { zone: created.zone };
  });
  res.status(201).json({ zone: result.extra.zone, state: result.state });
}));

app.post('/api/facility/slots', auth.requireRole('administrator'), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const created = requireResult(Data.addSlots(state, req.body || {}));
    return { slots: created.slots };
  });
  res.status(201).json({ slots: result.extra.slots, state: result.state });
}));

app.patch('/api/slots/:id/status', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const active = state.sessions.some((s) => s.slotId === req.params.id && !s.exitTime);
    const status = (req.body || {}).status;
    if (active && status !== 'occupied') fail(400, 'Check the vehicle out before changing this slot manually.');
    requireResult(Data.setSlotStatus(state, req.params.id, status));
  });
  res.json({ state: result.state });
}));

// ---------------------------------------------------------------- bookings
app.get('/api/bookings', auth.requireAuth, ah(async (req, res) => {
  const state = await db.readState();
  const mine = req.query.mine === '1' || req.user.role !== 'administrator';
  res.json({ bookings: Data.listBookings(state, mine ? req.user.id : undefined) });
}));

app.post('/api/bookings', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const created = Data.addBooking(state, {
      userId: ownerId(req, body.userId),
      vehicleId: body.vehicleId,
      slotId: body.slotId,
      startTime: body.startTime,
      endTime: body.endTime,
    });
    return { booking: requireResult(created).booking };
  });
  res.status(201).json({ booking: result.extra.booking, state: result.state });
}));

app.patch('/api/bookings/:id', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const booking = Data.getBooking(state, req.params.id);
    if (!booking) fail(404, 'Booking not found.');
    if (req.user.role !== 'administrator' && booking.userId !== req.user.id) {
      fail(403, 'You can only modify your own bookings.');
    }
    return { booking: requireResult(Data.modifyBooking(state, req.params.id, req.body || {})).booking };
  });
  res.json({ booking: result.extra.booking, state: result.state });
}));

app.delete('/api/bookings/:id', auth.requireRole(['driver', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const booking = Data.getBooking(state, req.params.id);
    if (!booking) fail(404, 'Booking not found.');
    if (req.user.role !== 'administrator' && booking.userId !== req.user.id) {
      fail(403, 'You can only cancel your own bookings.');
    }
    requireResult(Data.cancelBooking(state, req.params.id));
  });
  res.json({ state: result.state });
}));

// ---------------------------------------------------------------- sessions
app.get('/api/sessions', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const state = await db.readState();
  res.json({ sessions: Data.listSessions(state, { status: req.query.status, plate: req.query.plate, dateFrom: req.query.dateFrom, dateTo: req.query.dateTo }) });
}));

app.post('/api/sessions/checkin', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const vehicle = body.plate ? Data.findVehicleByPlate(state, body.plate) : Data.getVehicle(state, body.vehicleId);
    if (!vehicle) fail(404, 'Unknown vehicle plate.');
    const created = Data.checkIn(state, { vehicleId: vehicle.id, slotId: body.slotId });
    return { session: requireResult(created).session };
  });
  res.status(201).json({ session: result.extra.session, state: result.state });
}));

app.post('/api/sessions/:id/checkout', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const result = await db.mutate(async (state) => {
    const out = Data.checkOut(state, req.params.id);
    return { session: requireResult(out).session };
  });
  res.json({ session: result.extra.session, state: result.state });
}));

app.post('/api/sessions/:id/pay', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    const session = Data.getSession(state, req.params.id);
    if (!session) fail(404, 'Session not found.');
    if (session.paymentId) fail(400, 'This session is already paid.');
    if (!Data.gatewayApproves(body.token)) fail(402, 'Payment declined by the demo gateway (token starts with tok_decline_).');
    if (!session.exitTime) requireResult(Data.checkOut(state, req.params.id));
    const paid = requireResult(Data.addPayment(state, { sessionId: req.params.id, method: body.method || 'cash', token: body.token }));
    return { payment: paid.payment, fee: paid.fee };
  });
  res.status(201).json({ payment: result.extra.payment, fee: result.extra.fee, state: result.state });
}));

// ---------------------------------------------------------------- tariffs / reports
app.get('/api/tariffs', ah(async (req, res) => {
  const state = await db.readState();
  res.json({ tariffs: Data.listTariffs(state) });
}));

app.patch('/api/tariffs/:id', auth.requireRole('administrator'), ah(async (req, res) => {
  const body = req.body || {};
  const result = await db.mutate(async (state) => {
    return { tariff: requireResult(Data.updateTariff(state, req.params.id, body.ratePerHour, body.graceMinutes)).tariff };
  });
  res.json({ tariff: result.extra.tariff, state: result.state });
}));

app.get('/api/reports', auth.requireRole(['attendant', 'administrator']), ah(async (req, res) => {
  const state = await db.readState();
  res.json({ stats: Data.dashboardStats(state), report: Data.report(state) });
}));

// ---------------------------------------------------------------- reset (admin)
app.post('/api/reset', auth.requireRole('administrator'), ah(async (req, res) => {
  await db.resetAll();
  res.json({ state: await db.readState(), loggedOut: true });
}));

// ---------------------------------------------------------------- static client
// Serve ONLY the browser assets. Everything else in the repository (server
// source, configs, env files) must never be reachable over HTTP.
const CLIENT_FILES = new Set(['index.html', 'style.css', 'data.js', 'api.js', 'app.js', 'view.js']);
app.get(/^\/([^/]+)$/, (req, res, next) => {
  const name = req.params[0];
  if (!CLIENT_FILES.has(name)) return next();
  res.sendFile(path.join(ROOT, name));
});

// Fallback for page loads (hash routing keeps every page on '/').
app.get(/^\/(?!api\/).*/, (req, res, next) => {
  const looksLikeFile = path.extname(req.path) || req.path.split('/').some((seg) => seg.startsWith('.'));
  if (looksLikeFile) return next();
  res.sendFile(path.join(ROOT, 'index.html'));
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// Error handler
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Internal server error.' });
});

module.exports = app;
