const express = require('express');
const path = require('path');
const fs = require('fs');
const cfg = require('../config');
const C = require('../constants');
const { HttpError, notFound, id, int, oneOf } = require('../validate');
const { requireRole } = require('../auth');

module.exports = function publicRoutes(db) {
  const r = express.Router();

  // The vacancy board. Anyone can browse it; applying needs a student account.
  r.get('/listings', (req, res) => {
    const q = req.query || {};
    const where = ["r.status = 'vacant'", 'r.listed = 1'];
    const args = [];
    if (q.type) { where.push('r.type = ?'); args.push(oneOf(q.type, 'type', C.ROOM_TYPES)); }
    if (q.propertyId) { where.push('r.property_id = ?'); args.push(id(q.propertyId, 'Property')); }
    if (q.maxRent) { where.push('r.rent <= ?'); args.push(int(q.maxRent, 'maximum rent', { max: 1000000 })); }
    const rows = db.prepare(`
      SELECT r.id, r.no, r.type, r.rent, r.photo, r.property_id, p.name AS property_name, p.area AS property_area
      FROM rooms r JOIN properties p ON p.id = r.property_id
      WHERE ${where.join(' AND ')} ORDER BY r.rent, r.id`).all(...args);
    res.json({
      listings: rows.map((x) => ({
        id: x.id, no: x.no, type: x.type, rent: x.rent, photoUrl: x.photo ? '/uploads/photos/' + x.photo : null,
        property: { id: x.property_id, name: x.property_name, area: x.property_area },
        includes: C.ROOM_ITEMS.slice(0, 4)
      }))
    });
  });

  // Documents are private. Only the student who uploaded one, or the landlord of
  // that room's property, can download it.
  r.get('/documents/:id', requireRole(), (req, res) => {
    const d = db.prepare(`
      SELECT d.*, l.student_id, p.landlord_id FROM documents d
      JOIN leases l ON l.id = d.lease_id JOIN rooms r ON r.id = l.room_id JOIN properties p ON p.id = r.property_id
      WHERE d.id = ?`).get(id(req.params.id, 'Document'));
    if (!d || (d.student_id !== req.user.id && d.landlord_id !== req.user.id)) throw notFound('Document');
    const file = path.join(cfg.documentDir, path.basename(d.stored_name));
    if (!fs.existsSync(file)) throw new HttpError(404, 'The file is missing from storage');
    res.type(d.mime);
    res.download(file, d.original_name);
  });

  return r;
};
