// Fills an empty database with demo data so you can sign in and look around.
//   npm run seed           only runs when there are no users yet
//   npm run seed -- --force   adds the demo data even if users exist
const cfg = require('./config');
const { open } = require('./db');
const { hash } = require('./auth');
const L = require('./lib');

const db = open(cfg.dbPath);
const force = process.argv.includes('--force');
if (!force && db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
  console.log('The database already has users, so nothing was added. Use --force to add the demo data anyway.');
  process.exit(0);
}

const PASSWORD = 'password123';
const user = (role, name, email, phone) => Number(db.prepare('INSERT INTO users (role, name, email, phone, password_hash) VALUES (?,?,?,?,?)').run(role, name, email, phone, hash(PASSWORD)).lastInsertRowid);

db.transaction(() => {
  const landlord = user('landlord', 'Demo Landlord', 'landlord@example.com', '0710000000');
  const thandiwe = user('student', 'Thandiwe Mokoena', 'student@example.com', '0720000000');
  const karabo = user('student', 'Karabo Nkosi', 'karabo@example.com', '0730000000');

  const prop = (name, area) => Number(db.prepare('INSERT INTO properties (landlord_id, name, area) VALUES (?,?,?)').run(landlord, name, area).lastInsertRowid);
  const room = (p, no, type, rent, status = 'vacant', listed = 0) => Number(db.prepare('INSERT INTO rooms (property_id, no, type, rent, status, listed) VALUES (?,?,?,?,?,?)').run(p, no, type, rent, status, listed).lastInsertRowid);
  const lease = (rid, sid, name, funding, end) => Number(db.prepare('INSERT INTO leases (room_id, student_id, name, funding, start_date, end_date) VALUES (?,?,?,?,?,?)').run(rid, sid, name, funding, L.today(), end).lastInsertRowid);

  const belhar = prop('Belhar House', 'Belhar');
  const modder = prop('Modderdam Lodge', 'Modderdam');

  const b1 = room(belhar, 'B1', 'Single', 3200, 'occupied');
  const b2 = room(belhar, 'B2', 'Single', 3200, 'occupied');
  room(belhar, 'B3', 'Single', 3200, 'vacant', 1);
  const b4 = room(belhar, 'B4', 'En-suite', 3900, 'occupied');
  room(belhar, 'B5', 'Single', 3200, 'maintenance');
  const m1 = room(modder, 'M1', 'Single', 3200, 'occupied');
  room(modder, 'M2', 'En-suite', 3900, 'vacant', 1);
  const m3 = room(modder, 'M3', 'Single', 3200, 'vacant', 1);

  lease(b1, thandiwe, 'Thandiwe Mokoena', 'Bursary', L.leaseEndDefault());
  lease(b2, null, 'Sipho Ndlovu', 'Parent-paid', L.leaseEndDefault());
  lease(b4, null, 'Lwazi Dlamini', 'NSFAS', L.leaseEndDefault());
  lease(m1, null, 'Kagiso Molefe', 'Parent-paid', L.leaseEndDefault());

  db.prepare('INSERT INTO applications (room_id, student_id, funding, phone, message) VALUES (?,?,?,?,?)')
    .run(m3, karabo, 'NSFAS', '0730000000', 'Second-year BSc student, quiet and tidy. I can pay the deposit once NSFAS confirms.');

  db.prepare('INSERT INTO issues (property_id, room_id, reporter_id, title, priority, status) VALUES (?,?,?,?,?,?)').run(belhar, b4, landlord, 'Geyser not heating', 'High', 'progress');
  db.prepare('INSERT INTO issues (property_id, room_id, reporter_id, title, priority, status) VALUES (?,?,?,?,?,?)').run(modder, null, landlord, 'Leaking tap in shared bathroom', 'Medium', 'new');

  const asset = (p, name, category, cond) => db.prepare('INSERT INTO assets (property_id, name, category, cond) VALUES (?,?,?,?)').run(p, name, category, cond);
  asset(belhar, 'Geyser', 'Plumbing', 'Fair');
  asset(belhar, 'Washing machine', 'Laundry', 'Poor');
  asset(belhar, 'Wi-Fi router', 'Internet', 'Fair');
  asset(modder, 'Stove and oven', 'Kitchen', 'Good');
  asset(modder, 'CCTV cameras', 'Security', 'Good');

  const stock = (p, name, qty, min) => db.prepare('INSERT INTO stock (landlord_id, property_id, name, qty, min_qty) VALUES (?,?,?,?,?)').run(landlord, p, name, qty, min);
  stock(belhar, 'Gas bottles (9 kg)', 1, 2);
  stock(modder, 'Cleaning supplies', 2, 4);
  stock(null, 'Spare key sets', 6, 4);
})();

console.log('Demo data added. Sign in with password "' + PASSWORD + '":');
console.log('  landlord@example.com   landlord');
console.log('  student@example.com    student with a room (Thandiwe, B1)');
console.log('  karabo@example.com     student with a pending application');
