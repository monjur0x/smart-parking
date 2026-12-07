-- Smart Parking Management System — Neon/Postgres schema
-- Normalized tables. Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  first_name    TEXT NOT NULL,
  last_name     TEXT NOT NULL DEFAULT '',
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone         TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL DEFAULT 'driver',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate      TEXT NOT NULL,
  type       TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  phone      TEXT NOT NULL DEFAULT '',
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS lots (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  address    TEXT NOT NULL DEFAULT '',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS zones (
  id         TEXT PRIMARY KEY,
  lot_id     TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS slots (
  id         TEXT PRIMARY KEY,
  lot_id     TEXT NOT NULL REFERENCES lots(id) ON DELETE CASCADE,
  zone_id    TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  number     TEXT NOT NULL,
  slot_type  TEXT NOT NULL DEFAULT 'car',
  status     TEXT NOT NULL DEFAULT 'free',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id   TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  slot_id      TEXT NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  start_time   TIMESTAMPTZ NOT NULL,
  end_time     TIMESTAMPTZ NOT NULL,
  status       TEXT NOT NULL DEFAULT 'confirmed',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  slot_id    TEXT NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  booking_id TEXT,
  entry_time TIMESTAMPTZ NOT NULL,
  exit_time  TIMESTAMPTZ,
  amount     NUMERIC(12, 2),
  payment_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  amount     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  method     TEXT NOT NULL DEFAULT 'cash',
  status     TEXT NOT NULL DEFAULT 'paid',
  token      TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tariffs (
  id            TEXT PRIMARY KEY,
  vehicle_type  TEXT NOT NULL UNIQUE,
  rate_per_hour NUMERIC(12, 2) NOT NULL DEFAULT 0,
  grace_minutes INTEGER NOT NULL DEFAULT 15
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings(slot_id);
CREATE INDEX IF NOT EXISTS idx_sessions_vehicle ON sessions(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(exit_time);
CREATE INDEX IF NOT EXISTS idx_slots_lot ON slots(lot_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);
