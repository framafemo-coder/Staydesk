const express = require('express');
const cfg = require('../config');
const C = require('../constants');
const { HttpError, notFound, str, oneOf, date, id } = require('../validate');
const { upload, saveFile, removeFile, cleanName } = require('../uploads');
const L = require('../lib');

// Routes for signed-in students. A student only ever sees their own applications,
// lease, documents, rent and repair reports.
module.exports = function studentRoutes(db) {
  const r = express.Router();

  const activeLease = (uid) => db.prepare(`
    SELECT l.*, r.no AS room_no, r.type AS room_type, r.rent AS room_rent, r.photo AS room_photo, r.property_id,
           p.name AS property_name, p.area AS property_area
    FROM leases l JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id
    WHERE l.student_id = ? AND l.status = 'active' ORDER BY l.id DESC LIMIT 1`).get(uid);

  /* ---------- applications ---------- */
  r.post('/applications', (req, res) => {
    const b = req.body || {};
    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id(b.roomId, 'Room'));
    if (!room || room.status !== 'vacant' || !room.listed) throw notFound('Room');
    const funding = oneOf(b.funding, 'funding', C.FUNDING, 'Parent-paid');
    const phone = str(b.phone, 'phone', { optional: true, max: 30 });
    const moveIn = date(b.moveIn, 'move-in date', { optional: true });
    const message = str(b.message, 'message', { optional: true, max: 1000 });
    if (db.prepare("SELECT 1 FROM applications WHERE room_id = ? AND student_id = ? AND status = 'pending'").get(room.id, req.user.id)) {
      throw new HttpError(409, 'You have already applied for this room');
    }
    if (phone && phone !== req.user.phone) db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, req.user.id);
    const info = db.prepare('INSERT INTO applications (room_id, student_id, funding, phone, move_in, message) VALUES (?,?,?,?,?,?)').run(room.id, req.user.id, funding, phone, moveIn, message);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  r.get('/applications', (req, res) => {
    const rows = db.prepare(`
      SELECT a.id, a.room_id, a.funding, a.move_in, a.message, a.status, a.note, a.lease_id, a.created_at,
             r.no AS room_no, r.type AS room_type, r.rent AS room_rent, p.name AS property_name
      FROM applications a JOIN rooms r ON r.id = a.room_id JOIN properties p ON p.id = r.property_id
      WHERE a.student_id = ? ORDER BY a.id DESC`).all(req.user.id);
    res.json({ applications: rows.map(L.camel) });
  });

  r.delete('/applications/:id', (req, res) => {
    const a = db.prepare('SELECT * FROM applications WHERE id = ? AND student_id = ?').get(id(req.params.id, 'Application'), req.user.id);
    if (!a) throw notFound('Application');
    if (a.status !== 'pending') throw new HttpError(409, 'Only a waiting application can be withdrawn');
    db.prepare('DELETE FROM applications WHERE id = ?').run(a.id);
    res.json({ ok: true });
  });

  /* ---------- my room, rent and documents ---------- */
  r.get('/home', (req, res) => {
    const lease = activeLease(req.user.id);
    if (!lease) return res.json({ lease: null });
    const period = L.currentPeriod();
    L.ensurePeriod(db, period);
    const pay = db.prepare('SELECT * FROM payments WHERE lease_id = ? AND period = ?').get(lease.id, period);
    const docs = db.prepare('SELECT id, kind, original_name, uploaded_at FROM documents WHERE lease_id = ?').all(lease.id);
    const byKind = {};
    docs.forEach((d) => { byKind[d.kind] = d; });
    const last = (req.user.name.split(' ').pop() || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const issues = db.prepare('SELECT * FROM issues WHERE reporter_id = ? AND room_id = ? ORDER BY id DESC').all(req.user.id, lease.room_id).map(L.camel);
    res.json({
      lease: {
        id: lease.id, startDate: lease.start_date, endDate: lease.end_date, funding: lease.funding,
        room: {
          id: lease.room_id, no: lease.room_no, type: lease.room_type, rent: lease.room_rent,
          photoUrl: lease.room_photo ? '/uploads/photos/' + lease.room_photo : null,
          items: L.itemsFor(db, lease.room_id)
        },
        property: { id: lease.property_id, name: lease.property_name, area: lease.property_area }
      },
      documents: C.DOC_KINDS.map((kind) => ({
        kind, uploaded: !!byKind[kind], id: byKind[kind] ? byKind[kind].id : null,
        fileName: byKind[kind] ? byKind[kind].original_name : null, uploadedAt: byKind[kind] ? byKind[kind].uploaded_at : null
      })),
      payment: pay ? { ...L.paymentOut(pay, lease.funding, false), reference: (lease.room_no + '-' + last).toUpperCase() } : null,
      issues
    });
  });

  r.put('/documents/:kind', upload.single('file'), (req, res) => {
    const kind = oneOf(req.params.kind, 'document type', C.DOC_KINDS);
    const lease = activeLease(req.user.id);
    if (!lease) throw new HttpError(409, 'You need a room before you can upload documents');
    if (!req.file) throw new HttpError(400, 'Choose a file to upload');
    const saved = saveFile(cfg.documentDir, req.file.buffer, ['pdf', 'jpg', 'png'], 10 * 1024 * 1024);
    const old = db.prepare('SELECT stored_name FROM documents WHERE lease_id = ? AND kind = ?').get(lease.id, kind);
    db.prepare(`INSERT INTO documents (lease_id, kind, original_name, stored_name, mime, size) VALUES (?,?,?,?,?,?)
                ON CONFLICT(lease_id, kind) DO UPDATE SET original_name = excluded.original_name, stored_name = excluded.stored_name,
                mime = excluded.mime, size = excluded.size, uploaded_at = datetime('now')`)
      .run(lease.id, kind, cleanName(req.file.originalname), saved.name, saved.mime, saved.size);
    if (old) removeFile(cfg.documentDir, old.stored_name);
    const row = db.prepare('SELECT id, original_name, uploaded_at FROM documents WHERE lease_id = ? AND kind = ?').get(lease.id, kind);
    res.json({ kind, uploaded: true, id: row.id, fileName: row.original_name, uploadedAt: row.uploaded_at });
  });

  r.post('/rent/report-paid', (req, res) => {
    const lease = activeLease(req.user.id);
    if (!lease) throw new HttpError(409, 'You do not have a room yet');
    const period = L.currentPeriod();
    L.ensurePeriod(db, period);
    const pay = db.prepare('SELECT * FROM payments WHERE lease_id = ? AND period = ?').get(lease.id, period);
    if (!pay) throw new HttpError(409, 'No rent is due yet');
    if (pay.status === 'paid') throw new HttpError(409, 'This month is already marked as paid');
    db.prepare("UPDATE payments SET status = 'reported', reported_at = datetime('now') WHERE id = ?").run(pay.id);
    res.json(L.paymentOut(db.prepare('SELECT * FROM payments WHERE id = ?').get(pay.id), lease.funding, false));
  });

  /* ---------- faults ---------- */
  r.post('/issues', (req, res) => {
    const lease = activeLease(req.user.id);
    if (!lease) throw new HttpError(409, 'You need a room before you can report a fault');
    const b = req.body || {};
    const title = str(b.title, 'title', { max: 150 });
    const priority = oneOf(b.priority, 'priority', C.PRIORITIES, 'Medium');
    const details = str(b.details, 'details', { optional: true, max: 1000 });
    const info = db.prepare('INSERT INTO issues (property_id, room_id, reporter_id, title, details, priority) VALUES (?,?,?,?,?,?)').run(lease.property_id, lease.room_id, req.user.id, title, details, priority);
    res.status(201).json(L.camel(db.prepare('SELECT * FROM issues WHERE id = ?').get(info.lastInsertRowid)));
  });

  return r;
};
