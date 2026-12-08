/* Smart Parking Management System — data layer
 * Pure business rules + validation shared by browser and server.
 * In the browser it is loaded as a classic script; the Node backend imports
 * this same file so validation logic is never duplicated.
 */
(function (global) {
  'use strict';

  const DATA_KEY = 'spms_data_v2';
  const SESSION_KEY = 'spms_session_v2';
  const GRACE_MINUTES = 15;

  const ROLES = ['driver', 'attendant', 'administrator'];
  const VEHICLE_TYPES = ['car', 'suv', 'motorbike'];
  const SLOT_TYPES = ['car', 'motorbike'];
  const SLOT_STATUS = ['free', 'occupied', 'reserved'];
  const BOOKING_STATUS = ['confirmed', 'cancelled', 'completed', 'expired'];

  const ROLE_LABEL = { driver: 'Driver', attendant: 'Attendant', administrator: 'Administrator' };
  const TYPE_LABEL = { car: 'Car', suv: 'SUV', motorbike: 'Motorbike' };
  const PAYMENT_METHODS = ['cash', 'card', 'bkash'];
  const METHOD_LABEL = { cash: 'Cash', card: 'Card', bkash: 'bKash' };

  // ---------------------------------------------------------------- helpers
  function uid(prefix) {
    return prefix + '_' + Math.random().toString(36).slice(2, 10);
  }
  function nowISO() { return new Date().toISOString(); }
  function isoOffset(minutes) { return new Date(Date.now() + minutes * 60000).toISOString(); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function isDate(value) { return value instanceof Date && !isNaN(value.getTime()); }
  function toDate(value) {
    if (value instanceof Date) return value;
    if (value === null || value === undefined || value === '') return null;
    const d = new Date(value);
    return isDate(d) ? d : null;
  }
  function minutesBetween(start, end) {
    const a = toDate(start), b = toDate(end);
    if (!a || !b) return 0;
    return Math.max(0, (b.getTime() - a.getTime()) / 60000);
  }
  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }
  function roundMoney(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

  // ---------------------------------------------------------------- storage
  let memoryData = null;
  let memorySession = null;

  function readData() {
    try { return localStorage.getItem(DATA_KEY); } catch (e) { return memoryData ? JSON.stringify(memoryData) : null; }
  }
  function writeData(value) {
    try { localStorage.setItem(DATA_KEY, value); } catch (e) { memoryData = JSON.parse(value); }
  }
  function readSession() {
    try { return localStorage.getItem(SESSION_KEY); } catch (e) { return memorySession; }
  }
  function writeSession(value) {
    try {
      if (value) localStorage.setItem(SESSION_KEY, value);
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) { memorySession = value; }
  }

  // ---------------------------------------------------------------- seed data
  function slotIdByNumber(slots, number) {
    const s = slots.find(function (x) { return x.number === number; });
    return s ? s.id : null;
  }

  function setStatus(slots, number, status) {
    const s = slots.find(function (x) { return x.number === number; });
    if (s) s.status = status;
  }

  function buildSlots() {
    const specs = [
      { lotId: 'l1', zoneId: 'z1', prefix: 'A', count: 24 },
      { lotId: 'l2', zoneId: 'z2', prefix: 'B', count: 16 },
      { lotId: 'l3', zoneId: 'z3', prefix: 'C', count: 12 },
    ];
    const slots = [];
    let seq = 1;
    specs.forEach(function (spec) {
      for (let i = 0; i < spec.count; i++) {
        slots.push({
          id: 's' + seq++,
          lotId: spec.lotId,
          zoneId: spec.zoneId,
          number: spec.prefix + '-' + String(i + 1).padStart(2, '0'),
          slotType: (i + 1) % 6 === 0 ? 'motorbike' : 'car',
          status: 'free',
          isActive: true,
          createdAt: nowISO(),
        });
      }
    });
    // Seed a believable live state (occupied / reserved match sessions & bookings below).
    setStatus(slots, 'A-01', 'occupied');
    setStatus(slots, 'A-03', 'reserved');
    setStatus(slots, 'A-12', 'reserved');
    setStatus(slots, 'B-01', 'occupied');
    setStatus(slots, 'B-02', 'reserved');
    setStatus(slots, 'C-01', 'reserved');
    return slots;
  }

  function createSeedState() {
    const createdAt = nowISO();
    const users = [
      { id: 'u1', firstName: 'Alice', lastName: 'Driver', email: 'alice@example.com', password: 'password', phone: '+1-555-0101', role: 'driver', isActive: true, createdAt },
      { id: 'u2', firstName: 'Bob', lastName: 'Attendant', email: 'bob@example.com', password: 'password', phone: '+1-555-0102', role: 'attendant', isActive: true, createdAt },
      { id: 'u3', firstName: 'Carol', lastName: 'Admin', email: 'carol@example.com', password: 'password', phone: '+1-555-0103', role: 'administrator', isActive: true, createdAt },
      { id: 'u4', firstName: 'Maya', lastName: 'Chen', email: 'maya@example.com', password: 'password', phone: '+1-555-0104', role: 'driver', isActive: true, createdAt },
    ];
    const vehicles = [
      { id: 'v1', userId: 'u1', plate: 'ABC-1234', type: 'car', ownerName: 'Alice Driver', phone: '+1-555-0101', active: true, createdAt },
      { id: 'v2', userId: 'u1', plate: 'XYZ-9999', type: 'suv', ownerName: 'Alice Driver', phone: '+1-555-0101', active: true, createdAt },
      { id: 'v3', userId: 'u2', plate: 'ATT-0001', type: 'car', ownerName: 'Bob Attendant', phone: '+1-555-0102', active: true, createdAt },
      { id: 'v5', userId: 'u4', plate: 'MCH-2024', type: 'suv', ownerName: 'Maya Chen', phone: '+1-555-0104', active: true, createdAt },
    ];
    const lots = [
      { id: 'l1', name: 'North Lot', address: 'Campus Main Entrance', isActive: true, createdAt },
      { id: 'l2', name: 'East Lot', address: 'Student Centre Rear', isActive: true, createdAt },
      { id: 'l3', name: 'West Lot', address: 'Admin Wing Side', isActive: true, createdAt },
    ];
    const zones = [
      { id: 'z1', lotId: 'l1', name: 'Zone A', createdAt },
      { id: 'z2', lotId: 'l2', name: 'Zone B', createdAt },
      { id: 'z3', lotId: 'l3', name: 'Zone C', createdAt },
    ];
    const slots = buildSlots();

    const entryA = isoOffset(-45);
    const entryB = isoOffset(-20);
    const oldIn = isoOffset(-1500);
    const oldOut = isoOffset(-1400);
    const oldIn2 = isoOffset(-3100);
    const oldOut2 = isoOffset(-2950);

    const sessions = [
      { id: 'ss1', userId: 'u1', vehicleId: 'v1', slotId: slotIdByNumber(slots, 'A-01'), bookingId: null, entryTime: entryA, exitTime: null, amount: null, paymentId: null, createdAt: entryA },
      { id: 'ss2', userId: 'u2', vehicleId: 'v3', slotId: slotIdByNumber(slots, 'B-01'), bookingId: null, entryTime: entryB, exitTime: null, amount: null, paymentId: null, createdAt: entryB },
      { id: 'ss3', userId: 'u1', vehicleId: 'v2', slotId: slotIdByNumber(slots, 'A-02'), bookingId: null, entryTime: oldIn, exitTime: oldOut, amount: 10, paymentId: 'py1', createdAt: oldIn },
      { id: 'ss4', userId: 'u4', vehicleId: 'v5', slotId: slotIdByNumber(slots, 'C-05'), bookingId: null, entryTime: oldIn2, exitTime: oldOut2, amount: 16, paymentId: 'py2', createdAt: oldIn2 },
    ];
    const payments = [
      { id: 'py1', sessionId: 'ss3', amount: 10, method: 'card', status: 'paid', token: 'tok_ok_seed', createdAt: oldOut },
      { id: 'py2', sessionId: 'ss4', amount: 16, method: 'bkash', status: 'paid', token: 'tok_ok_seed', createdAt: oldOut2 },
    ];
    const bookings = [
      { id: 'bk1', userId: 'u1', vehicleId: 'v1', slotId: slotIdByNumber(slots, 'A-03'), startTime: isoOffset(120), endTime: isoOffset(240), status: 'confirmed', createdAt: nowISO(), cancelledAt: null },
      { id: 'bk2', userId: 'u1', vehicleId: 'v2', slotId: slotIdByNumber(slots, 'B-02'), startTime: isoOffset(300), endTime: isoOffset(420), status: 'confirmed', createdAt: nowISO(), cancelledAt: null },
      { id: 'bk3', userId: 'u4', vehicleId: 'v5', slotId: slotIdByNumber(slots, 'C-01'), startTime: isoOffset(60), endTime: isoOffset(120), status: 'confirmed', createdAt: nowISO(), cancelledAt: null },
    ];
    const tariffs = [
      { id: 't1', vehicleType: 'car', ratePerHour: 5, graceMinutes: GRACE_MINUTES },
      { id: 't2', vehicleType: 'suv', ratePerHour: 8, graceMinutes: GRACE_MINUTES },
      { id: 't3', vehicleType: 'motorbike', ratePerHour: 3, graceMinutes: GRACE_MINUTES },
    ];

    return {
      version: 2,
      users: users,
      vehicles: vehicles,
      lots: lots,
      zones: zones,
      slots: slots,
      bookings: bookings,
      sessions: sessions,
      payments: payments,
      tariffs: tariffs,
      createdAt: nowISO(),
    };
  }

  // ---------------------------------------------------------------- load / save
  function load() {
    const raw = readData();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.slots)) return parsed;
      } catch (e) { /* corrupt -> reseed */ }
    }
    const seed = createSeedState();
    writeData(JSON.stringify(seed));
    return seed;
  }

  function save(state) {
    writeData(JSON.stringify(state));
  }

  function reset() {
    const seed = createSeedState();
    writeData(JSON.stringify(seed));
    writeSession(null);
    return seed;
  }

  function setSessionUserId(userId) { writeSession(userId || null); }
  function getSessionUser(state) {
    const id = readSession();
    if (!id) return null;
    const user = state.users.find(function (u) { return u.id === id && u.isActive; });
    return user || null;
  }

  // ---------------------------------------------------------------- auth / users
  function authenticate(state, email, password) {
    const normalized = String(email || '').trim().toLowerCase();
    return state.users.find(function (u) {
      return u.email.toLowerCase() === normalized && u.password === password && u.isActive;
    }) || null;
  }

  function publicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      name: fullName(user),
      email: user.email,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
    };
  }

  function fullName(user) {
    if (!user) return '';
    return [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email;
  }

  function addUser(state, payload) {
    const email = String(payload.email || '').trim().toLowerCase();
    if (!payload.firstName || !payload.firstName.trim()) return { ok: false, error: 'First name is required.' };
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' };
    if (state.users.some(function (u) { return u.email.toLowerCase() === email; })) return { ok: false, error: 'That email is already registered.' };
    if (!payload.password || String(payload.password).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    const role = ROLES.indexOf(payload.role) >= 0 ? payload.role : 'driver';
    const user = {
      id: uid('u'),
      firstName: String(payload.firstName).trim(),
      lastName: String(payload.lastName || '').trim(),
      email: email,
      password: String(payload.password),
      phone: String(payload.phone || '').trim(),
      role: role,
      isActive: true,
      createdAt: nowISO(),
    };
    state.users.push(user);
    return { ok: true, user: user };
  }

  function updateUser(state, id, patch) {
    const user = state.users.find(function (u) { return u.id === id; });
    if (!user) return { ok: false, error: 'User not found.' };
    if (patch.firstName !== undefined) {
      if (!String(patch.firstName).trim()) return { ok: false, error: 'First name is required.' };
      user.firstName = String(patch.firstName).trim();
    }
    if (patch.lastName !== undefined) user.lastName = String(patch.lastName).trim();
    if (patch.phone !== undefined) user.phone = String(patch.phone).trim();
    if (patch.password) {
      if (String(patch.password).length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
      user.password = String(patch.password);
    }
    if (patch.email !== undefined) {
      const email = String(patch.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' };
      if (state.users.some(function (u) { return u.id !== id && u.email.toLowerCase() === email; })) return { ok: false, error: 'That email is already in use.' };
      user.email = email;
    }
    return { ok: true, user: user };
  }

  function setUserRole(state, id, role) {
    if (ROLES.indexOf(role) < 0) return { ok: false, error: 'Invalid role.' };
    const user = state.users.find(function (u) { return u.id === id; });
    if (!user) return { ok: false, error: 'User not found.' };
    user.role = role;
    return { ok: true, user: user };
  }

  function setUserActive(state, id, active) {
    const user = state.users.find(function (u) { return u.id === id; });
    if (!user) return { ok: false, error: 'User not found.' };
    user.isActive = Boolean(active);
    return { ok: true, user: user };
  }

  // ---------------------------------------------------------------- vehicles
  function normalizePlate(plate) { return String(plate || '').trim().toUpperCase(); }

  function listVehicles(state, userId) {
    const list = userId ? state.vehicles.filter(function (v) { return v.userId === userId; }) : state.vehicles.slice();
    return list.sort(function (a, b) { return a.plate.localeCompare(b.plate); });
  }

  function getVehicle(state, id) { return state.vehicles.find(function (v) { return v.id === id; }) || null; }

  function findVehicleByPlate(state, plate) {
    const p = normalizePlate(plate);
    return state.vehicles.find(function (v) { return v.plate === p; }) || null;
  }

  function addVehicle(state, payload) {
    const plate = normalizePlate(payload.plate);
    if (!plate) return { ok: false, error: 'Plate number is required.' };
    if (state.vehicles.some(function (v) { return v.plate === plate && v.active; })) return { ok: false, error: 'An active vehicle with that plate already exists.' };
    if (VEHICLE_TYPES.indexOf(payload.type) < 0) return { ok: false, error: 'Choose a valid vehicle type.' };
    if (!payload.ownerName || !String(payload.ownerName).trim()) return { ok: false, error: 'Owner name is required.' };
    const vehicle = {
      id: uid('v'),
      userId: payload.userId,
      plate: plate,
      type: payload.type,
      ownerName: String(payload.ownerName).trim(),
      phone: String(payload.phone || '').trim(),
      active: true,
      createdAt: nowISO(),
    };
    state.vehicles.push(vehicle);
    return { ok: true, vehicle: vehicle };
  }

  function updateVehicle(state, id, patch) {
    const vehicle = state.vehicles.find(function (v) { return v.id === id; });
    if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
    if (patch.plate !== undefined) {
      const plate = normalizePlate(patch.plate);
      if (!plate) return { ok: false, error: 'Plate number is required.' };
      if (state.vehicles.some(function (v) { return v.id !== id && v.plate === plate && v.active; })) return { ok: false, error: 'That plate is already registered.' };
      vehicle.plate = plate;
    }
    if (patch.type !== undefined) {
      if (VEHICLE_TYPES.indexOf(patch.type) < 0) return { ok: false, error: 'Choose a valid vehicle type.' };
      vehicle.type = patch.type;
    }
    if (patch.ownerName !== undefined) {
      if (!String(patch.ownerName).trim()) return { ok: false, error: 'Owner name is required.' };
      vehicle.ownerName = String(patch.ownerName).trim();
    }
    if (patch.phone !== undefined) vehicle.phone = String(patch.phone).trim();
    return { ok: true, vehicle: vehicle };
  }

  function setVehicleActive(state, id, active) {
    const vehicle = state.vehicles.find(function (v) { return v.id === id; });
    if (!vehicle) return { ok: false, error: 'Vehicle not found.' };
    if (active && state.vehicles.some(function (v) { return v.id !== id && v.plate === vehicle.plate && v.active; })) {
      return { ok: false, error: 'Another active vehicle already uses that plate.' };
    }
    vehicle.active = Boolean(active);
    return { ok: true, vehicle: vehicle };
  }

  // ---------------------------------------------------------------- lots / zones / slots
  function listLots(state) {
    return state.lots.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function getLot(state, id) { return state.lots.find(function (l) { return l.id === id; }) || null; }

  function listZones(state, lotId) {
    let list = state.zones.slice();
    if (lotId) list = list.filter(function (z) { return z.lotId === lotId; });
    return list.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function getZone(state, id) { return state.zones.find(function (z) { return z.id === id; }) || null; }

  function listSlots(state, filters) {
    const f = filters || {};
    let list = state.slots.slice();
    if (f.lotId) list = list.filter(function (s) { return s.lotId === f.lotId; });
    if (f.zoneId) list = list.filter(function (s) { return s.zoneId === f.zoneId; });
    if (f.slotType) list = list.filter(function (s) { return s.slotType === f.slotType; });
    if (f.status) list = list.filter(function (s) { return s.status === f.status; });
    if (f.activeOnly) list = list.filter(function (s) { return s.isActive; });
    return list.sort(function (a, b) {
      return (a.lotId + a.number).localeCompare(b.lotId + b.number, undefined, { numeric: true });
    });
  }

  function getSlot(state, id) { return state.slots.find(function (s) { return s.id === id; }) || null; }

  function setSlotStatus(state, id, status) {
    if (SLOT_STATUS.indexOf(status) < 0) return { ok: false, error: 'Invalid slot status.' };
    const slot = state.slots.find(function (s) { return s.id === id; });
    if (!slot) return { ok: false, error: 'Slot not found.' };
    slot.status = status;
    return { ok: true, slot: slot };
  }

  function addSlots(state, payload) {
    const lot = getLot(state, payload.lotId);
    if (!lot) return { ok: false, error: 'Lot not found.' };
    const zone = getZone(state, payload.zoneId);
    if (!zone || zone.lotId !== lot.id) return { ok: false, error: 'Choose a zone in the selected lot.' };
    const count = Math.max(1, Math.min(200, parseInt(payload.count, 10) || 1));
    const type = SLOT_TYPES.indexOf(payload.slotType) >= 0 ? payload.slotType : 'car';
    const existing = state.slots.filter(function (s) { return s.lotId === lot.id; });
    let next = existing.reduce(function (max, s) {
      const m = /(\d+)$/.exec(s.number);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    const prefix = String(zone.name).replace(/[^A-Za-z0-9]/g, '').slice(-1).toUpperCase() || 'X';
    const created = [];
    for (let i = 0; i < count; i++) {
      next += 1;
      let number = prefix + '-' + String(next).padStart(2, '0');
      // Guarantee uniqueness even if the naming scheme collides.
      let n = next;
      while (state.slots.some(function (s) { return s.lotId === lot.id && s.number === number; })) {
        n += 1;
        number = prefix + '-' + String(n).padStart(2, '0');
      }
      const slot = {
        id: uid('s'),
        lotId: lot.id,
        zoneId: zone.id,
        number: number,
        slotType: type,
        status: 'free',
        isActive: true,
        createdAt: nowISO(),
      };
      state.slots.push(slot);
      created.push(slot);
    }
    return { ok: true, slots: created };
  }

  function addLot(state, payload) {
    const name = String(payload.name || '').trim();
    if (!name) return { ok: false, error: 'Lot name is required.' };
    if (state.lots.some(function (l) { return l.name.toLowerCase() === name.toLowerCase(); })) return { ok: false, error: 'A lot with that name already exists.' };
    const zoneName = String(payload.zoneName || 'Zone A').trim() || 'Zone A';
    const count = Math.max(1, Math.min(400, parseInt(payload.slotCount, 10) || 12));
    const lot = { id: uid('l'), name: name, address: String(payload.address || '').trim(), isActive: true, createdAt: nowISO() };
    state.lots.push(lot);
    const zone = { id: uid('z'), lotId: lot.id, name: zoneName, createdAt: nowISO() };
    state.zones.push(zone);
    const result = addSlots(state, { lotId: lot.id, zoneId: zone.id, count: count, slotType: payload.slotType || 'car' });
    if (!result.ok) return result;
    return { ok: true, lot: lot, zone: zone, slots: result.slots };
  }

  function deleteLot(state, id) {
    const lot = getLot(state, id);
    if (!lot) return { ok: false, error: 'Lot not found.' };
    const slotIds = state.slots.filter(function (s) { return s.lotId === id; }).map(function (s) { return s.id; });
    const hasHistory = state.sessions.some(function (s) { return slotIds.indexOf(s.slotId) >= 0; }) ||
      state.bookings.some(function (b) { return slotIds.indexOf(b.slotId) >= 0; });
    if (hasHistory) return { ok: false, error: 'Cannot delete a lot with recorded sessions or bookings. Archive it instead.' };
    state.slots = state.slots.filter(function (s) { return s.lotId !== id; });
    state.zones = state.zones.filter(function (z) { return z.lotId !== id; });
    state.lots = state.lots.filter(function (l) { return l.id !== id; });
    return { ok: true };
  }

  function addZone(state, lotId, name) {
    const lot = getLot(state, lotId);
    if (!lot) return { ok: false, error: 'Lot not found.' };
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'Zone name is required.' };
    if (state.zones.some(function (z) { return z.lotId === lotId && z.name.toLowerCase() === clean.toLowerCase(); })) {
      return { ok: false, error: 'That zone already exists in this lot.' };
    }
    const zone = { id: uid('z'), lotId: lotId, name: clean, createdAt: nowISO() };
    state.zones.push(zone);
    return { ok: true, zone: zone };
  }

  function availabilitySummary(state) {
    return listLots(state).filter(function (l) { return l.isActive; }).map(function (lot) {
      const slots = state.slots.filter(function (s) { return s.lotId === lot.id && s.isActive; });
      return {
        id: lot.id,
        name: lot.name,
        address: lot.address,
        total: slots.length,
        free: slots.filter(function (s) { return s.status === 'free'; }).length,
        occupied: slots.filter(function (s) { return s.status === 'occupied'; }).length,
        reserved: slots.filter(function (s) { return s.status === 'reserved'; }).length,
        zones: listZones(state, lot.id),
      };
    });
  }

  // ---------------------------------------------------------------- bookings
  function listBookings(state, userId) {
    let list = state.bookings.slice();
    if (userId) list = list.filter(function (b) { return b.userId === userId; });
    return list.sort(function (a, b) { return new Date(b.startTime) - new Date(a.startTime); });
  }

  function getBooking(state, id) { return state.bookings.find(function (b) { return b.id === id; }) || null; }

  function confirmedOverlap(state, slotId, start, end, excludeId) {
    const s = toDate(start), e = toDate(end);
    if (!s || !e) return null;
    return state.bookings.find(function (b) {
      if (b.slotId !== slotId || b.status !== 'confirmed' || b.id === excludeId) return false;
      const bs = toDate(b.startTime), be = toDate(b.endTime);
      return bs && be && overlaps(s, e, bs, be);
    }) || null;
  }

  function isSlotBookable(state, slot, start, end, excludeId) {
    if (!slot || !slot.isActive) return { ok: false, error: 'Slot is not available.' };
    if (slot.status === 'occupied') return { ok: false, error: 'That slot is currently occupied.' };
    const s = toDate(start), e = toDate(end);
    if (!s || !e) return { ok: false, error: 'Enter a valid start and end time.' };
    if (e <= s) return { ok: false, error: 'End time must be after start time.' };
    const conflict = confirmedOverlap(state, slot.id, s, e, excludeId);
    if (conflict) return { ok: false, error: 'That slot is already booked for part of this window.' };
    return { ok: true };
  }

  function availableSlotsForWindow(state, lotId, zoneId, start, end) {
    const filters = { activeOnly: true };
    if (lotId) filters.lotId = lotId;
    if (zoneId) filters.zoneId = zoneId;
    let slots = listSlots(state, filters).filter(function (s) { return s.status !== 'occupied'; });
    if (start && end) {
      slots = slots.filter(function (s) { return isSlotBookable(state, s, start, end).ok; });
    }
    // Free slots first, then reserved slots that are not in conflict.
    return slots.sort(function (a, b) {
      const rank = function (s) { return s.status === 'free' ? 0 : 1; };
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      return a.number.localeCompare(b.number, undefined, { numeric: true });
    });
  }

  function addBooking(state, payload) {
    const user = state.users.find(function (u) { return u.id === payload.userId; });
    if (!user) return { ok: false, error: 'User not found.' };
    const vehicle = getVehicle(state, payload.vehicleId);
    if (!vehicle || !vehicle.active) return { ok: false, error: 'Choose an active vehicle.' };
    if (vehicle.userId !== user.id && user.role === 'driver') return { ok: false, error: 'You can only book for your own vehicles.' };
    const slot = getSlot(state, payload.slotId);
    if (!slot) return { ok: false, error: 'Choose a slot.' };
    const start = toDate(payload.startTime), end = toDate(payload.endTime);
    if (!start || !end) return { ok: false, error: 'Enter a valid start and end time.' };
    if (end <= start) return { ok: false, error: 'End time must be after start time.' };
    if (start.getTime() < Date.now() - 5 * 60000) return { ok: false, error: 'Start time cannot be in the past.' };
    const check = isSlotBookable(state, slot, start, end);
    if (!check.ok) return check;
    const booking = {
      id: uid('bk'),
      userId: user.id,
      vehicleId: vehicle.id,
      slotId: slot.id,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      status: 'confirmed',
      createdAt: nowISO(),
      cancelledAt: null,
    };
    state.bookings.push(booking);
    slot.status = 'reserved';
    return { ok: true, booking: booking };
  }

  function modifyBooking(state, id, payload) {
    const booking = getBooking(state, id);
    if (!booking) return { ok: false, error: 'Booking not found.' };
    if (booking.status !== 'confirmed') return { ok: false, error: 'Only confirmed bookings can be modified.' };
    const start = payload.startTime !== undefined ? toDate(payload.startTime) : toDate(booking.startTime);
    const end = payload.endTime !== undefined ? toDate(payload.endTime) : toDate(booking.endTime);
    if (!start || !end) return { ok: false, error: 'Enter a valid start and end time.' };
    if (end <= start) return { ok: false, error: 'End time must be after start time.' };
    if (start.getTime() < Date.now() - 5 * 60000) return { ok: false, error: 'Start time cannot be in the past.' };
    if (payload.vehicleId) {
      const vehicle = getVehicle(state, payload.vehicleId);
      if (!vehicle || !vehicle.active) return { ok: false, error: 'Choose an active vehicle.' };
      if (vehicle.userId !== booking.userId) return { ok: false, error: 'Choose one of the booking owner\'s vehicles.' };
      booking.vehicleId = vehicle.id;
    }
    const slot = getSlot(state, booking.slotId);
    const check = isSlotBookable(state, slot, start, end, booking.id);
    if (!check.ok) return check;
    booking.startTime = start.toISOString();
    booking.endTime = end.toISOString();
    return { ok: true, booking: booking };
  }

  function cancelBooking(state, id) {
    const booking = getBooking(state, id);
    if (!booking) return { ok: false, error: 'Booking not found.' };
    if (booking.status !== 'confirmed') return { ok: false, error: 'Only confirmed bookings can be cancelled.' };
    booking.status = 'cancelled';
    booking.cancelledAt = nowISO();
    const stillHeld = state.bookings.some(function (b) {
      return b.id !== booking.id && b.slotId === booking.slotId && b.status === 'confirmed';
    });
    const slot = getSlot(state, booking.slotId);
    if (slot && !stillHeld && slot.status === 'reserved') slot.status = 'free';
    return { ok: true, booking: booking };
  }

  function releaseExpiredBookings(state, graceMinutes) {
    const grace = graceMinutes === undefined ? GRACE_MINUTES : graceMinutes;
    const cutoff = Date.now() - grace * 60000;
    let count = 0;
    state.bookings.forEach(function (booking) {
      if (booking.status !== 'confirmed') return;
      if (new Date(booking.startTime).getTime() >= cutoff) return;
      booking.status = 'expired';
      const stillHeld = state.bookings.some(function (b) {
        return b.id !== booking.id && b.slotId === booking.slotId && b.status === 'confirmed';
      });
      const slot = getSlot(state, booking.slotId);
      if (slot && !stillHeld && slot.status === 'reserved') slot.status = 'free';
      count += 1;
    });
    return count;
  }

  // ---------------------------------------------------------------- sessions
  function listSessions(state, filters) {
    const f = filters || {};
    let list = state.sessions.slice();
    if (f.userId) list = list.filter(function (s) { return s.userId === f.userId; });
    if (f.vehicleId) list = list.filter(function (s) { return s.vehicleId === f.vehicleId; });
    if (f.status === 'active') list = list.filter(function (s) { return !s.exitTime; });
    if (f.status === 'completed') list = list.filter(function (s) { return Boolean(s.exitTime); });
    if (f.plate) {
      const plate = normalizePlate(f.plate);
      list = list.filter(function (s) {
        const v = getVehicle(state, s.vehicleId);
        return v && v.plate.indexOf(plate) >= 0;
      });
    }
    if (f.dateFrom) {
      const from = new Date(f.dateFrom + 'T00:00:00');
      list = list.filter(function (s) { return new Date(s.entryTime) >= from; });
    }
    if (f.dateTo) {
      const to = new Date(f.dateTo + 'T23:59:59');
      list = list.filter(function (s) { return new Date(s.entryTime) <= to; });
    }
    return list.sort(function (a, b) { return new Date(b.entryTime) - new Date(a.entryTime); });
  }

  function getSession(state, id) { return state.sessions.find(function (s) { return s.id === id; }) || null; }

  function checkIn(state, payload) {
    const vehicle = getVehicle(state, payload.vehicleId) || findVehicleByPlate(state, payload.plate);
    if (!vehicle || !vehicle.active) return { ok: false, error: 'Unknown or inactive vehicle plate.' };
    const slot = getSlot(state, payload.slotId);
    if (!slot || !slot.isActive) return { ok: false, error: 'Choose an active slot.' };
    if (slot.status === 'occupied') return { ok: false, error: 'That slot is already occupied.' };
    const alreadyActive = state.sessions.some(function (s) { return s.vehicleId === vehicle.id && !s.exitTime; });
    if (alreadyActive) return { ok: false, error: 'That vehicle already has an active session.' };
    const now = new Date();
    const overlappingBooking = state.bookings.find(function (b) {
      return b.slotId === slot.id && b.status === 'confirmed' &&
        new Date(b.startTime) <= now && new Date(b.endTime) >= now;
    }) || null;
    if (slot.status === 'reserved' && overlappingBooking && overlappingBooking.vehicleId !== vehicle.id) {
      return { ok: false, error: 'That slot is reserved for another vehicle for this time window.' };
    }
    const booking = state.bookings.find(function (b) {
      return b.vehicleId === vehicle.id && b.slotId === slot.id && b.status === 'confirmed' &&
        new Date(b.startTime) <= now && new Date(b.endTime) >= now;
    }) || null;
    slot.status = 'occupied';
    const session = {
      id: uid('ss'),
      userId: vehicle.userId,
      vehicleId: vehicle.id,
      slotId: slot.id,
      bookingId: booking ? booking.id : null,
      entryTime: now.toISOString(),
      exitTime: null,
      amount: null,
      paymentId: null,
      createdAt: now.toISOString(),
    };
    state.sessions.push(session);
    return { ok: true, session: session };
  }

  function checkOut(state, id) {
    const session = getSession(state, id);
    if (!session) return { ok: false, error: 'Session not found.' };
    if (session.exitTime) return { ok: false, error: 'That session has already been checked out.' };
    session.exitTime = nowISO();
    const slot = getSlot(state, session.slotId);
    if (slot && slot.status === 'occupied') slot.status = 'free';
    completeBookingForSession(state, session);
    return { ok: true, session: session };
  }

  function completeBookingForSession(state, session) {
    const exit = toDate(session.exitTime) || new Date();
    const entry = toDate(session.entryTime);
    let booking = null;
    if (session.bookingId) booking = getBooking(state, session.bookingId);
    if (!booking && entry) {
      booking = state.bookings.find(function (b) {
        if (b.status !== 'confirmed' || b.vehicleId !== session.vehicleId || b.slotId !== session.slotId) return false;
        const bs = toDate(b.startTime), be = toDate(b.endTime);
        return bs && be && overlaps(entry, exit, bs, be);
      }) || null;
    }
    if (booking && booking.status === 'confirmed') booking.status = 'completed';
  }

  // ---------------------------------------------------------------- tariffs / fees / payments
  function listTariffs(state) { return state.tariffs.slice(); }
  function getTariff(state, vehicleType) { return state.tariffs.find(function (t) { return t.vehicleType === vehicleType; }) || null; }

  function updateTariff(state, id, rate, grace) {
    const tariff = state.tariffs.find(function (t) { return t.id === id; });
    if (!tariff) return { ok: false, error: 'Tariff not found.' };
    const r = Number(rate), g = Number(grace);
    if (!isFinite(r) || r < 0) return { ok: false, error: 'Rate must be zero or more.' };
    if (!isFinite(g) || g < 0) return { ok: false, error: 'Grace minutes must be zero or more.' };
    tariff.ratePerHour = r;
    tariff.graceMinutes = Math.floor(g);
    return { ok: true, tariff: tariff };
  }

  function computeFee(state, vehicleType, entryISO, exitISO) {
    const tariff = getTariff(state, vehicleType);
    if (!tariff) return { rate: 0, graceMinutes: 0, minutes: 0, billableMinutes: 0, hours: 0, amount: 0, vehicleType: vehicleType };
    const minutes = minutesBetween(entryISO, exitISO);
    const billable = Math.max(0, minutes - tariff.graceMinutes);
    const hours = Math.ceil(billable / 60);
    return {
      vehicleType: vehicleType,
      rate: tariff.ratePerHour,
      graceMinutes: tariff.graceMinutes,
      minutes: Math.round(minutes),
      billableMinutes: Math.round(billable),
      hours: hours,
      amount: roundMoney(hours * tariff.ratePerHour),
    };
  }

  function sessionFee(state, session, atISO) {
    if (!session) return null;
    const vehicle = getVehicle(state, session.vehicleId);
    const exit = session.exitTime || atISO || nowISO();
    const fee = computeFee(state, vehicle ? vehicle.type : 'car', session.entryTime, exit);
    return { entryTime: session.entryTime, exitTime: exit, fee: fee, vehicle: vehicle };
  }

  function gatewayApproves(token) {
    const t = String(token || '').trim();
    if (!t) return true; // cash / no token
    if (/^tok_decline/i.test(t)) return false;
    return true;
  }

  function listPayments(state) {
    return state.payments.slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  }
  function getPayment(state, id) { return state.payments.find(function (p) { return p.id === id; }) || null; }

  function addPayment(state, payload) {
    const session = getSession(state, payload.sessionId);
    if (!session) return { ok: false, error: 'Session not found.' };
    if (session.paymentId) return { ok: false, error: 'This session is already paid.' };
    if (!session.exitTime) return { ok: false, error: 'Check the vehicle out before recording payment.' };
    const vehicle = getVehicle(state, session.vehicleId);
    const fee = computeFee(state, vehicle ? vehicle.type : 'car', session.entryTime, session.exitTime);
    if (!gatewayApproves(payload.token)) return { ok: false, error: 'Payment declined by the demo gateway (token starts with tok_decline_).' };
    const payment = {
      id: uid('py'),
      sessionId: session.id,
      amount: fee.amount,
      method: PAYMENT_METHODS.indexOf(payload.method) >= 0 ? payload.method : 'cash',
      status: 'paid',
      token: String(payload.token || '').trim(),
      createdAt: nowISO(),
    };
    state.payments.push(payment);
    session.amount = fee.amount;
    session.paymentId = payment.id;
    return { ok: true, payment: payment, fee: fee };
  }

  function unpaidCompletedSessions(state) {
    return listSessions(state, { status: 'completed' }).filter(function (s) { return !s.paymentId; });
  }

  function receiptFor(state, paymentId) {
    const payment = getPayment(state, paymentId);
    if (!payment) return null;
    const session = getSession(state, payment.sessionId);
    if (!session) return null;
    const vehicle = getVehicle(state, session.vehicleId);
    const slot = getSlot(state, session.slotId);
    const lot = slot ? getLot(state, slot.lotId) : null;
    const zone = slot ? getZone(state, slot.zoneId) : null;
    const user = state.users.find(function (u) { return u.id === session.userId; }) || null;
    const fee = computeFee(state, vehicle ? vehicle.type : 'car', session.entryTime, session.exitTime);
    return { payment: payment, session: session, vehicle: vehicle, slot: slot, lot: lot, zone: zone, user: user, fee: fee };
  }

  // ---------------------------------------------------------------- dashboard / reports
  function dashboardStats(state) {
    const slots = state.slots;
    const paid = state.payments.filter(function (p) { return p.status === 'paid'; });
    return {
      lots: state.lots.filter(function (l) { return l.isActive; }).length,
      zones: state.zones.length,
      totalSlots: slots.length,
      free: slots.filter(function (s) { return s.status === 'free'; }).length,
      occupied: slots.filter(function (s) { return s.status === 'occupied'; }).length,
      reserved: slots.filter(function (s) { return s.status === 'reserved'; }).length,
      activeSessions: state.sessions.filter(function (s) { return !s.exitTime; }).length,
      completedSessions: state.sessions.filter(function (s) { return Boolean(s.exitTime); }).length,
      bookings: state.bookings.filter(function (b) { return b.status === 'confirmed'; }).length,
      users: state.users.filter(function (u) { return u.isActive; }).length,
      vehicles: state.vehicles.filter(function (v) { return v.active; }).length,
      revenue: roundMoney(paid.reduce(function (sum, p) { return sum + Number(p.amount || 0); }, 0)),
      payments: paid.length,
    };
  }

  function startOfToday() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function startOfWeek() {
    const d = startOfToday();
    d.setDate(d.getDate() - 6);
    return d;
  }
  function startOfMonth() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }
  function sumRevenue(payments, from) {
    return roundMoney(payments.reduce(function (sum, p) {
      return new Date(p.createdAt) >= from ? sum + Number(p.amount || 0) : sum;
    }, 0));
  }

  function report(state) {
    const paid = state.payments.filter(function (p) { return p.status === 'paid'; });
    const methods = {};
    paid.forEach(function (p) { methods[p.method] = roundMoney((methods[p.method] || 0) + Number(p.amount || 0)); });
    const completed = state.sessions.filter(function (s) { return s.exitTime; });
    const totalMinutes = completed.reduce(function (sum, s) {
      return sum + (new Date(s.exitTime) - new Date(s.entryTime)) / 60000;
    }, 0);
    return {
      revenue: {
        today: sumRevenue(paid, startOfToday()),
        week: sumRevenue(paid, startOfWeek()),
        month: sumRevenue(paid, startOfMonth()),
        all: roundMoney(paid.reduce(function (sum, p) { return sum + Number(p.amount || 0); }, 0)),
      },
      methods: methods,
      paymentsCount: paid.length,
      occupancy: availabilitySummary(state),
      usage: {
        totalSessions: state.sessions.length,
        activeSessions: state.sessions.filter(function (s) { return !s.exitTime; }).length,
        completedSessions: completed.length,
        averageMinutes: completed.length ? Math.round(totalMinutes / completed.length) : 0,
        confirmedBookings: state.bookings.filter(function (b) { return b.status === 'confirmed'; }).length,
        cancelledBookings: state.bookings.filter(function (b) { return b.status === 'cancelled'; }).length,
        expiredBookings: state.bookings.filter(function (b) { return b.status === 'expired'; }).length,
      },
      recentPayments: listPayments(state).slice(0, 8),
    };
  }

  // ---------------------------------------------------------------- exports
  function paymentsCsv(state) {
    const rows = [['Payment ID', 'Created', 'Session', 'Plate', 'Vehicle', 'Slot', 'Lot', 'Method', 'Status', 'Amount']];
    listPayments(state).forEach(function (p) {
      const session = getSession(state, p.sessionId);
      const vehicle = session ? getVehicle(state, session.vehicleId) : null;
      const slot = session ? getSlot(state, session.slotId) : null;
      const lot = slot ? getLot(state, slot.lotId) : null;
      rows.push([
        p.id, p.createdAt, p.sessionId,
        vehicle ? vehicle.plate : '', vehicle ? vehicle.type : '',
        slot ? slot.number : '', lot ? lot.name : '',
        METHOD_LABEL[p.method] || p.method, p.status, p.amount,
      ]);
    });
    return rows;
  }

  function sessionsCsv(state) {
    const rows = [['Session ID', 'Plate', 'Vehicle', 'Slot', 'Lot', 'Entry', 'Exit', 'Status', 'Amount', 'Paid']];
    listSessions(state).forEach(function (s) {
      const vehicle = getVehicle(state, s.vehicleId);
      const slot = getSlot(state, s.slotId);
      const lot = slot ? getLot(state, slot.lotId) : null;
      rows.push([
        s.id, vehicle ? vehicle.plate : '', vehicle ? vehicle.type : '',
        slot ? slot.number : '', lot ? lot.name : '',
        s.entryTime, s.exitTime || '', s.exitTime ? 'completed' : 'active',
        s.amount === null ? '' : s.amount, s.paymentId ? 'yes' : 'no',
      ]);
    });
    return rows;
  }

  // ---------------------------------------------------------------- public API
  const Data = {
    KEYS: { data: DATA_KEY, session: SESSION_KEY },
    ROLES: ROLES,
    VEHICLE_TYPES: VEHICLE_TYPES,
    SLOT_TYPES: SLOT_TYPES,
    SLOT_STATUS: SLOT_STATUS,
    BOOKING_STATUS: BOOKING_STATUS,
    ROLE_LABEL: ROLE_LABEL,
    TYPE_LABEL: TYPE_LABEL,
    PAYMENT_METHODS: PAYMENT_METHODS,
    METHOD_LABEL: METHOD_LABEL,
    GRACE_MINUTES: GRACE_MINUTES,

    load: load,
    save: save,
    reset: reset,
    createSeedState: createSeedState,
    setSessionUserId: setSessionUserId,
    getSessionUser: getSessionUser,
    authenticate: authenticate,
    publicUser: publicUser,
    fullName: fullName,

    listUsers: function (state) { return state.users.slice(); },
    getUser: function (state, id) { return state.users.find(function (u) { return u.id === id; }) || null; },
    addUser: addUser,
    updateUser: updateUser,
    setUserRole: setUserRole,
    setUserActive: setUserActive,

    listVehicles: listVehicles,
    getVehicle: getVehicle,
    findVehicleByPlate: findVehicleByPlate,
    addVehicle: addVehicle,
    updateVehicle: updateVehicle,
    setVehicleActive: setVehicleActive,

    listLots: listLots,
    getLot: getLot,
    addLot: addLot,
    deleteLot: deleteLot,
    listZones: listZones,
    getZone: getZone,
    addZone: addZone,
    listSlots: listSlots,
    getSlot: getSlot,
    addSlots: addSlots,
    setSlotStatus: setSlotStatus,
    availabilitySummary: availabilitySummary,

    listBookings: listBookings,
    getBooking: getBooking,
    addBooking: addBooking,
    modifyBooking: modifyBooking,
    cancelBooking: cancelBooking,
    isSlotBookable: isSlotBookable,
    availableSlotsForWindow: availableSlotsForWindow,
    releaseExpiredBookings: releaseExpiredBookings,

    listSessions: listSessions,
    getSession: getSession,
    checkIn: checkIn,
    checkOut: checkOut,
    sessionFee: sessionFee,

    listTariffs: listTariffs,
    getTariff: getTariff,
    updateTariff: updateTariff,
    computeFee: computeFee,
    gatewayApproves: gatewayApproves,
    listPayments: listPayments,
    getPayment: getPayment,
    addPayment: addPayment,
    unpaidCompletedSessions: unpaidCompletedSessions,
    receiptFor: receiptFor,

    dashboardStats: dashboardStats,
    report: report,
    paymentsCsv: paymentsCsv,
    sessionsCsv: sessionsCsv,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Data;
  } else {
    global.Data = Data;
  }
})(typeof window !== 'undefined' ? window : globalThis);
