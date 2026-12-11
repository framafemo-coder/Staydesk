-- StayDesk database schema (SQLite).
-- This file is the single source of truth: the server runs it every time it starts,
-- and every statement is safe to run again ("IF NOT EXISTS").
--
-- What each table holds (everything the website captures):
--   users          landlord and student accounts (name, email, phone, password hash)
--   properties     a landlord's buildings
--   rooms          rooms in a property: number, type, rent, status, listed on the vacancy board, photo file
--   room_items     the condition of each standard item in a room (bed, desk, wardrobe, ...)
--   leases         a tenant in a room: who pays (funding), start and end dates, active or ended
--   payments       one rent line per lease per month: amount due/paid, due date, status
--   reminders      every rent reminder that was queued (for the record)
--   applications   a student's application for a listed room, and the landlord's decision
--   issues         repair and fault reports, with priority and status
--   assets         shared items in a property (geyser, washing machine, ...) and their condition
--   stock          consumables and spares, with the minimum to keep
--   documents      the three tenant documents (lease, ID copy, deposit receipt): file name, type, size
--
-- The uploaded files themselves (room photos, documents) are stored on disk in storage/;
-- the database keeps their names and details.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('landlord','student')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS properties (
  id INTEGER PRIMARY KEY,
  landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  no TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Single','En-suite','Studio','Shared')),
  rent INTEGER NOT NULL CHECK (rent >= 0),
  status TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant','occupied','maintenance')),
  listed INTEGER NOT NULL DEFAULT 0,
  photo TEXT,
  UNIQUE (property_id, no)
);

CREATE TABLE IF NOT EXISTS room_items (
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  cond TEXT NOT NULL CHECK (cond IN ('Good','Fair','Poor')),
  PRIMARY KEY (room_id, idx)
);

CREATE TABLE IF NOT EXISTS leases (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  student_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  funding TEXT NOT NULL CHECK (funding IN ('Parent-paid','NSFAS','Bursary','Self-paid')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_lease_per_room ON leases(room_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  amount_due INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','reported','partial','paid')),
  reported_at TEXT,
  paid_at TEXT,
  UNIQUE (lease_id, period)
);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  to_phone TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  delivery TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  funding TEXT NOT NULL CHECK (funding IN ('Parent-paid','NSFAS','Bursary','Self-paid')),
  phone TEXT NOT NULL DEFAULT '',
  move_in TEXT,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  note TEXT NOT NULL DEFAULT '',
  lease_id INTEGER REFERENCES leases(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_application ON applications(room_id, student_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL CHECK (priority IN ('Low','Medium','High')),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','progress','done')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  cond TEXT NOT NULL CHECK (cond IN ('Good','Fair','Poor')),
  checked_at TEXT NOT NULL DEFAULT (date('now'))
);

CREATE TABLE IF NOT EXISTS stock (
  id INTEGER PRIMARY KEY,
  landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id INTEGER REFERENCES properties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 0),
  min_qty INTEGER NOT NULL CHECK (min_qty >= 0)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('lease','id','deposit')),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (lease_id, kind)
);

CREATE INDEX IF NOT EXISTS idx_rooms_property ON rooms(property_id);
CREATE INDEX IF NOT EXISTS idx_leases_student ON leases(student_id);
CREATE INDEX IF NOT EXISTS idx_issues_property ON issues(property_id);
