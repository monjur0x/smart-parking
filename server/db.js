'use strict';
/* Database layer: Neon/Postgres connection, schema, state hydration and
 * transactional persistence. Business rules come from ../data.js so the
 * server and browser validate identically. */

const fs = require('fs');
const net = require('net');
const path = require('path');
const { Pool } = require('pg');
const Data = require('../data.js');
const { hashPassword } = require('./passwords.js');

// Node's happy-eyeballs (autoSelectFamily) races IPv4/IPv6 addresses. On
// networks with a blackholed IPv6 route it stalls and every pooled query
// fails with ETIMEDOUT even though TCP to the IPv4 endpoint is fine. Neon's
// pooled endpoints publish A records, so fall back to the resolver's first
// address instead of racing families.
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

const DATABASE_URL = process.env.DATABASE_URL || '';

const needsSsl = DATABASE_URL && !/localhost|127\.0\.0\.1|sslmode=disable/i.test(DATABASE_URL);
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
  max: 5,
  idleTimeoutMillis: 30000,
});

function iso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function num(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function ensureSchema() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

// ---------------------------------------------------------------- assemble
// One round trip: aggregate every table into a single JSON row. The client is
// a single connection (transactions are per-connection), so issuing nine
// separate queries would serialize nine network round trips to Neon.
async function assembleState(client) {
  const { rows } = await client.query(`
    SELECT
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, first_name AS "firstName", last_name AS "lastName", email, phone, role,
               is_active AS "isActive", created_at AS "createdAt",
               password_hash AS "passwordHash" FROM users) x), '[]'::json) AS users,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, user_id AS "userId", plate, type, owner_name AS "ownerName", phone,
               active, created_at AS "createdAt" FROM vehicles) x), '[]'::json) AS vehicles,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, name, address, is_active AS "isActive", created_at AS "createdAt" FROM lots) x), '[]'::json) AS lots,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, lot_id AS "lotId", name, created_at AS "createdAt" FROM zones) x), '[]'::json) AS zones,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, lot_id AS "lotId", zone_id AS "zoneId", number, slot_type AS "slotType",
               status, is_active AS "isActive", created_at AS "createdAt" FROM slots) x), '[]'::json) AS slots,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, user_id AS "userId", vehicle_id AS "vehicleId", slot_id AS "slotId",
               start_time AS "startTime", end_time AS "endTime", status,
               created_at AS "createdAt", cancelled_at AS "cancelledAt" FROM bookings) x), '[]'::json) AS bookings,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, user_id AS "userId", vehicle_id AS "vehicleId", slot_id AS "slotId",
               booking_id AS "bookingId", entry_time AS "entryTime", exit_time AS "exitTime",
               amount, payment_id AS "paymentId", created_at AS "createdAt" FROM sessions) x), '[]'::json) AS sessions,
      COALESCE((SELECT json_agg(x ORDER BY x."createdAt") FROM (
        SELECT id, session_id AS "sessionId", amount, method, status, token,
               created_at AS "createdAt" FROM payments) x), '[]'::json) AS payments,
      COALESCE((SELECT json_agg(x ORDER BY x."vehicleType") FROM (
        SELECT id, vehicle_type AS "vehicleType", rate_per_hour AS "ratePerHour",
               grace_minutes AS "graceMinutes" FROM tariffs) x), '[]'::json) AS tariffs
  `);

  const row = rows[0];
  const list = (key) => (Array.isArray(row[key]) ? row[key] : []);
  const withTimes = (key, fields) => list(key).map((record) => {
    const copy = { ...record };
    for (const field of fields) copy[field] = iso(copy[field]);
    return copy;
  });

  return {
    version: 2,
    users: withTimes('users', ['createdAt']),
    vehicles: withTimes('vehicles', ['createdAt']),
    lots: withTimes('lots', ['createdAt']),
    zones: withTimes('zones', ['createdAt']),
    slots: withTimes('slots', ['createdAt']),
    bookings: withTimes('bookings', ['startTime', 'endTime', 'createdAt', 'cancelledAt']),
    sessions: list('sessions').map((r) => ({
      ...r,
      entryTime: iso(r.entryTime),
      exitTime: iso(r.exitTime),
      createdAt: iso(r.createdAt),
      amount: num(r.amount),
    })),
    payments: list('payments').map((r) => ({ ...r, createdAt: iso(r.createdAt), amount: num(r.amount) })),
    tariffs: list('tariffs').map((r) => ({ ...r, ratePerHour: num(r.ratePerHour), graceMinutes: num(r.graceMinutes) })),
    createdAt: new Date().toISOString(),
  };
}

function sanitize(state) {
  return {
    ...state,
    users: state.users.map((u) => {
      const copy = { ...u };
      delete copy.password;
      delete copy.passwordHash;
      return copy;
    }),
  };
}

// ---------------------------------------------------------------- persist
// Replaces the mutable tables from an in-memory state snapshot. Users are
// upserted so password hashes and auth tokens are never clobbered by a plain
// state sync. Every table is written with a single bulk statement so a
// mutation costs one round trip per table instead of one per row.
async function persistState(client, state) {
  // Advisory lock + every delete in one round trip (no parameters needed).
  await client.query(`
    SELECT pg_advisory_xact_lock(727274);
    DELETE FROM payments;
    DELETE FROM sessions;
    DELETE FROM bookings;
    DELETE FROM slots;
    DELETE FROM zones;
    DELETE FROM lots;
    DELETE FROM vehicles;
    DELETE FROM tariffs;
  `);

  if (state.users.length) {
    const u = state.users;
    await client.query(
      `INSERT INTO users (id, first_name, last_name, email, password_hash, phone, role, is_active, created_at)
       SELECT id, first_name, last_name, email, password_hash, phone, role, is_active,
              COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[],
                   $6::text[], $7::text[], $8::boolean[], $9::timestamptz[])
         AS t(id, first_name, last_name, email, password_hash, phone, role, is_active, created_at)
       ON CONFLICT (id) DO UPDATE SET
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         email = EXCLUDED.email,
         phone = EXCLUDED.phone,
         role = EXCLUDED.role,
         is_active = EXCLUDED.is_active,
         password_hash = EXCLUDED.password_hash`,
      [
        u.map((x) => x.id),
        u.map((x) => x.firstName),
        u.map((x) => x.lastName || ''),
        u.map((x) => String(x.email).toLowerCase()),
        u.map((x) => {
          if (!x.passwordHash) throw new Error('Missing password hash for user ' + x.id);
          return x.passwordHash;
        }),
        u.map((x) => x.phone || ''),
        u.map((x) => x.role),
        u.map((x) => Boolean(x.isActive)),
        u.map((x) => x.createdAt || null),
      ]
    );
  }

  if (state.tariffs.length) {
    const t = state.tariffs;
    await client.query(
      `INSERT INTO tariffs (id, vehicle_type, rate_per_hour, grace_minutes)
       SELECT * FROM unnest($1::text[], $2::text[], $3::numeric[], $4::int[])
       ON CONFLICT (id) DO UPDATE SET
         rate_per_hour = EXCLUDED.rate_per_hour,
         grace_minutes = EXCLUDED.grace_minutes,
         vehicle_type = EXCLUDED.vehicle_type`,
      [t.map((x) => x.id), t.map((x) => x.vehicleType), t.map((x) => Number(x.ratePerHour) || 0), t.map((x) => Number(x.graceMinutes) || 0)]
    );
  }

  if (state.vehicles.length) {
    const v = state.vehicles;
    await client.query(
      `INSERT INTO vehicles (id, user_id, plate, type, owner_name, phone, active, created_at)
       SELECT id, user_id, plate, type, owner_name, phone, active, COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[], $8::timestamptz[])
         AS t(id, user_id, plate, type, owner_name, phone, active, created_at)`,
      [
        v.map((x) => x.id), v.map((x) => x.userId), v.map((x) => x.plate), v.map((x) => x.type),
        v.map((x) => x.ownerName), v.map((x) => x.phone || ''), v.map((x) => Boolean(x.active)), v.map((x) => x.createdAt || null),
      ]
    );
  }

  if (state.lots.length) {
    const l = state.lots;
    await client.query(
      `INSERT INTO lots (id, name, address, is_active, created_at)
       SELECT id, name, address, is_active, COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::boolean[], $5::timestamptz[])
         AS t(id, name, address, is_active, created_at)`,
      [l.map((x) => x.id), l.map((x) => x.name), l.map((x) => x.address || ''), l.map((x) => x.isActive !== false), l.map((x) => x.createdAt || null)]
    );
  }

  if (state.zones.length) {
    const z = state.zones;
    await client.query(
      `INSERT INTO zones (id, lot_id, name, created_at)
       SELECT id, lot_id, name, COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[])
         AS t(id, lot_id, name, created_at)`,
      [z.map((x) => x.id), z.map((x) => x.lotId), z.map((x) => x.name), z.map((x) => x.createdAt || null)]
    );
  }

  if (state.slots.length) {
    const s = state.slots;
    await client.query(
      `INSERT INTO slots (id, lot_id, zone_id, number, slot_type, status, is_active, created_at)
       SELECT id, lot_id, zone_id, number, slot_type, status, is_active, COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[], $8::timestamptz[])
         AS t(id, lot_id, zone_id, number, slot_type, status, is_active, created_at)`,
      [
        s.map((x) => x.id), s.map((x) => x.lotId), s.map((x) => x.zoneId), s.map((x) => x.number),
        s.map((x) => x.slotType), s.map((x) => x.status), s.map((x) => x.isActive !== false), s.map((x) => x.createdAt || null),
      ]
    );
  }

  if (state.bookings.length) {
    const b = state.bookings;
    await client.query(
      `INSERT INTO bookings (id, user_id, vehicle_id, slot_id, start_time, end_time, status, created_at, cancelled_at)
       SELECT id, user_id, vehicle_id, slot_id, start_time, end_time, status,
              COALESCE(created_at, now()), cancelled_at
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::timestamptz[], $6::timestamptz[],
                   $7::text[], $8::timestamptz[], $9::timestamptz[])
         AS t(id, user_id, vehicle_id, slot_id, start_time, end_time, status, created_at, cancelled_at)`,
      [
        b.map((x) => x.id), b.map((x) => x.userId), b.map((x) => x.vehicleId), b.map((x) => x.slotId),
        b.map((x) => x.startTime), b.map((x) => x.endTime), b.map((x) => x.status),
        b.map((x) => x.createdAt || null), b.map((x) => x.cancelledAt || null),
      ]
    );
  }

  if (state.sessions.length) {
    const s = state.sessions;
    await client.query(
      `INSERT INTO sessions (id, user_id, vehicle_id, slot_id, booking_id, entry_time, exit_time, amount, payment_id, created_at)
       SELECT id, user_id, vehicle_id, slot_id, booking_id, entry_time, exit_time, amount, payment_id,
              COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[], $7::timestamptz[],
                   $8::numeric[], $9::text[], $10::timestamptz[])
         AS t(id, user_id, vehicle_id, slot_id, booking_id, entry_time, exit_time, amount, payment_id, created_at)`,
      [
        s.map((x) => x.id), s.map((x) => x.userId), s.map((x) => x.vehicleId), s.map((x) => x.slotId),
        s.map((x) => x.bookingId || null), s.map((x) => x.entryTime), s.map((x) => x.exitTime || null),
        s.map((x) => (x.amount === null || x.amount === undefined ? null : Number(x.amount))),
        s.map((x) => x.paymentId || null), s.map((x) => x.createdAt || null),
      ]
    );
  }

  if (state.payments.length) {
    const p = state.payments;
    await client.query(
      `INSERT INTO payments (id, session_id, amount, method, status, token, created_at)
       SELECT id, session_id, amount, method, status, token, COALESCE(created_at, now())
       FROM unnest($1::text[], $2::text[], $3::numeric[], $4::text[], $5::text[], $6::text[], $7::timestamptz[])
         AS t(id, session_id, amount, method, status, token, created_at)`,
      [
        p.map((x) => x.id), p.map((x) => x.sessionId), p.map((x) => Number(x.amount) || 0),
        p.map((x) => x.method), p.map((x) => x.status || 'paid'), p.map((x) => x.token || ''), p.map((x) => x.createdAt || null),
      ]
    );
  }
}

// Loads the current state and releases bookings whose grace period elapsed.
async function loadFresh(client) {
  const state = await assembleState(client);
  const released = Data.releaseExpiredBookings(state, Data.GRACE_MINUTES);
  return { state, released };
}

// Read-only hydration. Only opens a transaction (and writes) when expired
// bookings were released, so the normal read path is one round trip.
async function readState() {
  const client = await pool.connect();
  try {
    const { state, released } = await loadFresh(client);
    if (released > 0) {
      await client.query('BEGIN');
      try {
        await persistState(client, state);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
    return sanitize(state);
  } finally {
    client.release();
  }
}

// Applies a mutation using shared Data rules, then persists once.
async function mutate(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { state } = await loadFresh(client);
    const extra = await fn(state, client);
    await persistState(client, state);
    await client.query('COMMIT');
    return { state: sanitize(state), extra: extra || {} };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------- seed / reset
function seedState() {
  const state = Data.createSeedState();
  for (const u of state.users) {
    u.passwordHash = hashPassword('password');
    delete u.password;
  }
  return state;
}

async function seedIfEmpty() {
  const { rows } = await pool.query('SELECT count(*)::int AS c FROM users');
  if (rows[0].c > 0) return false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await persistState(client, seedState());
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  return true;
}

async function resetAll() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('TRUNCATE auth_tokens, payments, sessions, bookings, slots, zones, lots, vehicles, tariffs, users CASCADE');
    await persistState(client, seedState());
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  ensureSchema,
  readState,
  mutate,
  assembleState,
  sanitize,
  seedIfEmpty,
  resetAll,
  iso,
};
