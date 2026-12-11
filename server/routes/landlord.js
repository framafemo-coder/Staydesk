const express = require('express');
const cfg = require('../config');
const C = require('../constants');
const { HttpError, notFound, str, int, oneOf, date, id } = require('../validate');
const { upload, saveFile, removeFile } = require('../uploads');
const { sendReminder } = require('../notify');
const L = require('../lib');

// Every route here is for signed-in landlords and only ever touches that landlord's own data.
// Anything that belongs to someone else answers 404, the same as something that does not exist.
module.exports = function landlordRoutes(db) {
  const r = express.Router();

  const ownedProperty = (uid, pid) => db.prepare('SELECT * FROM properties WHERE id = ? AND landlord_id = ?').get(id(pid, 'Property'), uid) || (() => { throw notFound('Property'); })();
  const ownedRoom = (uid, rid) => db.prepare('SELECT r.* FROM rooms r JOIN properties p ON p.id = r.property_id WHERE r.id = ? AND p.landlord_id = ?').get(id(rid, 'Room'), uid) || (() => { throw notFound('Room'); })();
  const ownedLease = (uid, lid) => db.prepare(`SELECT l.*, r.property_id FROM leases l JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id WHERE l.id = ? AND p.landlord_id = ?`).get(id(lid, 'Lease'), uid) || (() => { throw notFound('Lease'); })();
  const ownedPayment = (uid, pid) => db.prepare(`SELECT pay.*, l.funding, l.name AS tenant_name, l.student_id, r.no AS room_no FROM payments pay JOIN leases l ON l.id = pay.lease_id JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id WHERE pay.id = ? AND p.landlord_id = ?`).get(id(pid, 'Payment'), uid) || (() => { throw notFound('Payment'); })();
  const ownedApplication = (uid, aid) => db.prepare(`SELECT a.* FROM applications a JOIN rooms r ON r.id = a.room_id JOIN properties p ON p.id = r.property_id WHERE a.id = ? AND p.landlord_id = ?`).get(id(aid, 'Application'), uid) || (() => { throw notFound('Application'); })();
  const ownedIssue = (uid, iid) => db.prepare(`SELECT i.* FROM issues i JOIN properties p ON p.id = i.property_id WHERE i.id = ? AND p.landlord_id = ?`).get(id(iid, 'Request'), uid) || (() => { throw notFound('Request'); })();
  const ownedAsset = (uid, aid) => db.prepare(`SELECT a.* FROM assets a JOIN properties p ON p.id = a.property_id WHERE a.id = ? AND p.landlord_id = ?`).get(id(aid, 'Asset'), uid) || (() => { throw notFound('Asset'); })();
  const ownedStock = (uid, sid) => db.prepare('SELECT * FROM stock WHERE id = ? AND landlord_id = ?').get(id(sid, 'Item'), uid) || (() => { throw notFound('Item'); })();

  /* ---------- everything the dashboard shows, in one call ---------- */
  r.get('/snapshot', (req, res) => {
    const uid = req.user.id;
    const period = L.currentPeriod();
    L.ensurePeriod(db, period);

    const properties = db.prepare('SELECT id, name, area FROM properties WHERE landlord_id = ? ORDER BY id').all(uid);
    const roomRows = db.prepare('SELECT r.* FROM rooms r JOIN properties p ON p.id = r.property_id WHERE p.landlord_id = ? ORDER BY r.property_id, r.id').all(uid);
    const condRows = db.prepare('SELECT ri.room_id, ri.idx, ri.cond FROM room_items ri JOIN rooms r ON r.id = ri.room_id JOIN properties p ON p.id = r.property_id WHERE p.landlord_id = ?').all(uid);
    const conds = {};
    condRows.forEach((x) => { conds[x.room_id + ':' + x.idx] = x.cond; });
    const rooms = roomRows.map((room) => ({
      ...L.roomOut(room),
      items: C.ROOM_ITEMS.map((name, idx) => ({ idx, name, cond: conds[room.id + ':' + idx] || 'Good' }))
    }));

    const leaseRows = db.prepare(`SELECT l.* FROM leases l JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id WHERE p.landlord_id = ? AND l.status = 'active' ORDER BY l.id`).all(uid);
    const docRows = db.prepare(`SELECT d.lease_id, d.kind, d.id, d.original_name, d.uploaded_at FROM documents d JOIN leases l ON l.id = d.lease_id JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id WHERE p.landlord_id = ? AND l.status = 'active'`).all(uid);
    const docsByLease = {};
    docRows.forEach((d) => {
      (docsByLease[d.lease_id] = docsByLease[d.lease_id] || {})[d.kind] = { id: d.id, fileName: d.original_name, uploadedAt: d.uploaded_at };
    });
    const tenants = leaseRows.map((l) => ({
      leaseId: l.id, roomId: l.room_id, studentId: l.student_id, name: l.name, funding: l.funding,
      startDate: l.start_date, endDate: l.end_date, documents: docsByLease[l.id] || {}
    }));

    const payRows = db.prepare(`
      SELECT pay.*, l.funding, EXISTS(SELECT 1 FROM reminders m WHERE m.payment_id = pay.id) AS reminded
      FROM payments pay JOIN leases l ON l.id = pay.lease_id JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id
      WHERE p.landlord_id = ? AND pay.period = ? AND l.status = 'active' ORDER BY pay.id`).all(uid, period);
    const payments = payRows.map((p) => L.paymentOut(p, p.funding, p.reminded));

    const applications = db.prepare(`
      SELECT a.id, a.room_id, a.student_id, a.funding, a.phone, a.move_in, a.message, a.status, a.note, a.created_at,
             u.name, u.email, r.no AS room_no, r.property_id
      FROM applications a JOIN users u ON u.id = a.student_id JOIN rooms r ON r.id = a.room_id JOIN properties p ON p.id = r.property_id
      WHERE p.landlord_id = ? ORDER BY (a.status = 'pending') DESC, a.id DESC`).all(uid).map(L.camel);

    const issues = db.prepare(`
      SELECT i.*, u.name AS reporter FROM issues i JOIN properties p ON p.id = i.property_id LEFT JOIN users u ON u.id = i.reporter_id
      WHERE p.landlord_id = ? ORDER BY i.id DESC`).all(uid).map(L.camel);
    const assets = db.prepare('SELECT a.* FROM assets a JOIN properties p ON p.id = a.property_id WHERE p.landlord_id = ? ORDER BY a.id').all(uid).map(L.camel);
    const stock = db.prepare('SELECT * FROM stock WHERE landlord_id = ? ORDER BY id').all(uid).map(L.camel);

    res.json({ period, properties, rooms, tenants, payments, applications, issues, assets, stock });
  });

  /* ---------- properties ---------- */
  r.post('/properties', (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 'name', { max: 100 });
    const area = str(b.area, 'area', { optional: true, max: 100 });
    const info = db.prepare('INSERT INTO properties (landlord_id, name, area) VALUES (?,?,?)').run(req.user.id, name, area);
    res.status(201).json({ id: Number(info.lastInsertRowid), name, area });
  });

  r.delete('/properties/:id', (req, res) => {
    const p = ownedProperty(req.user.id, req.params.id);
    const active = db.prepare(`SELECT COUNT(*) AS n FROM leases l JOIN rooms r ON r.id = l.room_id WHERE r.property_id = ? AND l.status = 'active'`).get(p.id).n;
    if (active) throw new HttpError(409, 'Move out the tenants before deleting this property');
    db.prepare('SELECT photo FROM rooms WHERE property_id = ? AND photo IS NOT NULL').all(p.id).forEach((x) => removeFile(cfg.photoDir, x.photo));
    db.prepare('DELETE FROM properties WHERE id = ?').run(p.id);
    res.json({ ok: true });
  });

  /* ---------- rooms ---------- */
  r.post('/properties/:id/rooms', (req, res) => {
    const p = ownedProperty(req.user.id, req.params.id);
    const b = req.body || {};
    const no = str(b.no, 'room number', { max: 30 });
    const type = oneOf(b.type, 'type', C.ROOM_TYPES, 'Single');
    const rent = int(b.rent, 'rent', { optional: true, max: 200000 }) ?? C.TYPE_RENT[type];
    if (db.prepare('SELECT 1 FROM rooms WHERE property_id = ? AND no = ?').get(p.id, no)) throw new HttpError(409, 'Room ' + no + ' already exists in this property');
    const info = db.prepare('INSERT INTO rooms (property_id, no, type, rent) VALUES (?,?,?,?)').run(p.id, no, type, rent);
    res.status(201).json(L.roomOut(db.prepare('SELECT * FROM rooms WHERE id = ?').get(info.lastInsertRowid)));
  });

  r.patch('/rooms/:id', (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    const b = req.body || {};
    let { no, type, rent, status, listed } = room;
    if (b.no !== undefined) {
      no = str(b.no, 'room number', { max: 30 });
      if (no !== room.no && db.prepare('SELECT 1 FROM rooms WHERE property_id = ? AND no = ?').get(room.property_id, no)) throw new HttpError(409, 'Room ' + no + ' already exists in this property');
    }
    if (b.type !== undefined) type = oneOf(b.type, 'type', C.ROOM_TYPES);
    if (b.rent !== undefined) rent = int(b.rent, 'rent', { max: 200000 });
    if (b.status !== undefined) {
      status = oneOf(b.status, 'status', ['vacant', 'maintenance']);
      if (room.status === 'occupied') throw new HttpError(409, 'Move the tenant out before changing the room status');
      if (status === 'maintenance') listed = 0;
    }
    if (b.listed !== undefined) {
      if (typeof b.listed !== 'boolean') throw new HttpError(400, 'listed must be true or false');
      if (b.listed && status !== 'vacant') throw new HttpError(409, 'Only a vacant room can be listed');
      listed = b.listed ? 1 : 0;
    }
    db.prepare('UPDATE rooms SET no = ?, type = ?, rent = ?, status = ?, listed = ? WHERE id = ?').run(no, type, rent, status, listed, room.id);
    res.json(L.roomOut(db.prepare('SELECT * FROM rooms WHERE id = ?').get(room.id)));
  });

  r.delete('/rooms/:id', (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    if (room.status === 'occupied') throw new HttpError(409, 'Move the tenant out before deleting this room');
    removeFile(cfg.photoDir, room.photo);
    db.prepare('DELETE FROM rooms WHERE id = ?').run(room.id);
    res.json({ ok: true });
  });

  r.post('/rooms/:id/photo', upload.single('photo'), (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    if (!req.file) throw new HttpError(400, 'Choose a photo to upload');
    const saved = saveFile(cfg.photoDir, req.file.buffer, ['jpg', 'png', 'webp'], 5 * 1024 * 1024);
    removeFile(cfg.photoDir, room.photo);
    db.prepare('UPDATE rooms SET photo = ? WHERE id = ?').run(saved.name, room.id);
    res.json(L.roomOut(db.prepare('SELECT * FROM rooms WHERE id = ?').get(room.id)));
  });

  r.delete('/rooms/:id/photo', (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    removeFile(cfg.photoDir, room.photo);
    db.prepare('UPDATE rooms SET photo = NULL WHERE id = ?').run(room.id);
    res.json(L.roomOut(db.prepare('SELECT * FROM rooms WHERE id = ?').get(room.id)));
  });

  r.put('/rooms/:id/items/:idx', (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    const idx = int(req.params.idx, 'item', { max: C.ROOM_ITEMS.length - 1 });
    const cond = oneOf((req.body || {}).cond, 'condition', C.CONDITIONS);
    db.prepare('INSERT INTO room_items (room_id, idx, cond) VALUES (?,?,?) ON CONFLICT(room_id, idx) DO UPDATE SET cond = excluded.cond').run(room.id, idx, cond);
    res.json({ items: L.itemsFor(db, room.id) });
  });

  /* ---------- tenants and leases ---------- */
  r.post('/rooms/:id/tenant', (req, res) => {
    const room = ownedRoom(req.user.id, req.params.id);
    const b = req.body || {};
    const name = str(b.name, 'name', { max: 100 });
    const funding = oneOf(b.funding, 'funding', C.FUNDING, 'Parent-paid');
    const end = date(b.leaseEnd, 'lease end', { optional: true });
    if (room.status !== 'vacant') throw new HttpError(409, 'That room is not vacant');
    const tx = db.transaction(() => {
      const info = db.prepare('INSERT INTO leases (room_id, student_id, name, funding, start_date, end_date) VALUES (?,?,?,?,?,?)').run(room.id, null, name, funding, L.today(), end);
      db.prepare("UPDATE rooms SET status = 'occupied', listed = 0 WHERE id = ?").run(room.id);
      return Number(info.lastInsertRowid);
    });
    res.status(201).json({ leaseId: tx() });
  });

  r.delete('/leases/:id', (req, res) => {
    const lease = ownedLease(req.user.id, req.params.id);
    if (lease.status !== 'active') throw new HttpError(409, 'That lease has already ended');
    db.transaction(() => {
      db.prepare("UPDATE leases SET status = 'ended', end_date = ? WHERE id = ?").run(L.today(), lease.id);
      db.prepare("UPDATE rooms SET status = 'vacant', listed = 0 WHERE id = ?").run(lease.room_id);
    })();
    res.json({ ok: true });
  });

  /* ---------- applications ---------- */
  r.post('/applications/:id/approve', (req, res) => {
    const app = ownedApplication(req.user.id, req.params.id);
    if (app.status !== 'pending') throw new HttpError(409, 'That application has already been decided');
    const end = date((req.body || {}).leaseEnd, 'lease end', { optional: true }) || L.leaseEndDefault();
    const leaseId = db.transaction(() => {
      const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(app.room_id);
      if (room.status !== 'vacant') throw new HttpError(409, 'That room is no longer vacant');
      const student = db.prepare('SELECT name FROM users WHERE id = ?').get(app.student_id);
      const info = db.prepare('INSERT INTO leases (room_id, student_id, name, funding, start_date, end_date) VALUES (?,?,?,?,?,?)').run(room.id, app.student_id, student.name, app.funding, L.today(), end);
      db.prepare("UPDATE rooms SET status = 'occupied', listed = 0 WHERE id = ?").run(room.id);
      db.prepare("UPDATE applications SET status = 'approved', lease_id = ? WHERE id = ?").run(info.lastInsertRowid, app.id);
      db.prepare("UPDATE applications SET status = 'declined', note = 'This room was let to another applicant.' WHERE room_id = ? AND status = 'pending' AND id <> ?").run(room.id, app.id);
      return Number(info.lastInsertRowid);
    })();
    res.json({ leaseId });
  });

  r.post('/applications/:id/decline', (req, res) => {
    const app = ownedApplication(req.user.id, req.params.id);
    if (app.status !== 'pending') throw new HttpError(409, 'That application has already been decided');
    const note = str((req.body || {}).note, 'note', { optional: true, max: 300 }) || 'The landlord was unable to offer you this room.';
    db.prepare("UPDATE applications SET status = 'declined', note = ? WHERE id = ?").run(note, app.id);
    res.json({ ok: true });
  });

  /* ---------- rent ---------- */
  r.post('/payments/:id/paid', (req, res) => {
    const pay = ownedPayment(req.user.id, req.params.id);
    const amount = int((req.body || {}).amount, 'amount', { optional: true, max: 1000000 });
    const paid = amount === undefined ? pay.amount_due : amount;
    const status = paid >= pay.amount_due ? 'paid' : 'partial';
    db.prepare("UPDATE payments SET amount_paid = ?, status = ?, paid_at = datetime('now') WHERE id = ?").run(Math.min(paid, pay.amount_due), status, pay.id);
    res.json(L.paymentOut(db.prepare('SELECT * FROM payments WHERE id = ?').get(pay.id), pay.funding, false));
  });

  r.post('/payments/:id/remind', (req, res) => {
    const pay = ownedPayment(req.user.id, req.params.id);
    if (pay.status === 'paid') throw new HttpError(409, 'That rent is already paid');
    const phone = pay.student_id ? (db.prepare('SELECT phone FROM users WHERE id = ?').get(pay.student_id) || {}).phone || '' : '';
    const message = 'Hi ' + pay.tenant_name.split(' ')[0] + ', a reminder that rent of R' + (pay.amount_due - pay.amount_paid) + ' for room ' + pay.room_no + ' is due.';
    const delivery = sendReminder({ to: phone, message });
    db.prepare('INSERT INTO reminders (payment_id, channel, to_phone, message, delivery) VALUES (?,?,?,?,?)').run(pay.id, 'whatsapp', phone, message, delivery);
    res.json({ queued: true, delivery });
  });

  /* ---------- maintenance ---------- */
  r.post('/issues', (req, res) => {
    const b = req.body || {};
    const title = str(b.title, 'title', { max: 150 });
    const priority = oneOf(b.priority, 'priority', C.PRIORITIES, 'Medium');
    let propertyId = null; let roomId = null;
    if (b.roomId !== undefined && b.roomId !== null && b.roomId !== '') {
      const room = ownedRoom(req.user.id, b.roomId);
      roomId = room.id; propertyId = room.property_id;
    } else if (b.propertyId !== undefined && b.propertyId !== null && b.propertyId !== '') {
      propertyId = ownedProperty(req.user.id, b.propertyId).id;
    } else {
      throw new HttpError(400, 'Choose a property or a room');
    }
    const details = str(b.details, 'details', { optional: true, max: 1000 });
    const info = db.prepare('INSERT INTO issues (property_id, room_id, reporter_id, title, details, priority) VALUES (?,?,?,?,?,?)').run(propertyId, roomId, req.user.id, title, details, priority);
    res.status(201).json(L.camel(db.prepare('SELECT * FROM issues WHERE id = ?').get(info.lastInsertRowid)));
  });

  r.patch('/issues/:id', (req, res) => {
    const issue = ownedIssue(req.user.id, req.params.id);
    const status = oneOf((req.body || {}).status, 'status', C.ISSUE_STATUS);
    db.prepare('UPDATE issues SET status = ? WHERE id = ?').run(status, issue.id);
    res.json(L.camel(db.prepare('SELECT * FROM issues WHERE id = ?').get(issue.id)));
  });

  /* ---------- inventory ---------- */
  r.post('/assets', (req, res) => {
    const b = req.body || {};
    const prop = ownedProperty(req.user.id, b.propertyId);
    const name = str(b.name, 'name', { max: 100 });
    const category = oneOf(b.category, 'category', C.ASSET_CATEGORIES, 'Other');
    const cond = oneOf(b.cond, 'condition', C.CONDITIONS, 'Good');
    const info = db.prepare('INSERT INTO assets (property_id, name, category, cond, checked_at) VALUES (?,?,?,?,?)').run(prop.id, name, category, cond, L.today());
    res.status(201).json(L.camel(db.prepare('SELECT * FROM assets WHERE id = ?').get(info.lastInsertRowid)));
  });

  r.patch('/assets/:id', (req, res) => {
    const a = ownedAsset(req.user.id, req.params.id);
    const cond = oneOf((req.body || {}).cond, 'condition', C.CONDITIONS);
    db.prepare('UPDATE assets SET cond = ?, checked_at = ? WHERE id = ?').run(cond, L.today(), a.id);
    res.json(L.camel(db.prepare('SELECT * FROM assets WHERE id = ?').get(a.id)));
  });

  r.delete('/assets/:id', (req, res) => {
    const a = ownedAsset(req.user.id, req.params.id);
    db.prepare('DELETE FROM assets WHERE id = ?').run(a.id);
    res.json({ ok: true });
  });

  r.post('/stock', (req, res) => {
    const b = req.body || {};
    const name = str(b.name, 'name', { max: 100 });
    const qty = int(b.qty, 'quantity', { optional: true, max: 100000 }) ?? 0;
    const min = int(b.minQty, 'minimum', { optional: true, max: 100000 }) ?? 0;
    const propertyId = b.propertyId ? ownedProperty(req.user.id, b.propertyId).id : null;
    const info = db.prepare('INSERT INTO stock (landlord_id, property_id, name, qty, min_qty) VALUES (?,?,?,?,?)').run(req.user.id, propertyId, name, qty, min);
    res.status(201).json(L.camel(db.prepare('SELECT * FROM stock WHERE id = ?').get(info.lastInsertRowid)));
  });

  r.patch('/stock/:id', (req, res) => {
    const s = ownedStock(req.user.id, req.params.id);
    const qty = int((req.body || {}).qty, 'quantity', { max: 100000 });
    db.prepare('UPDATE stock SET qty = ? WHERE id = ?').run(qty, s.id);
    res.json(L.camel(db.prepare('SELECT * FROM stock WHERE id = ?').get(s.id)));
  });

  r.delete('/stock/:id', (req, res) => {
    const s = ownedStock(req.user.id, req.params.id);
    db.prepare('DELETE FROM stock WHERE id = ?').run(s.id);
    res.json({ ok: true });
  });

  return r;
};
