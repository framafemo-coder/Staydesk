const express = require('express');
const { HttpError, str, oneOf } = require('../validate');
const { signIn, signOut, hash, check, DUMMY } = require('../auth');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = function authRoutes(db) {
  const r = express.Router();

  r.post('/register', (req, res) => {
    const b = req.body || {};
    const role = oneOf(b.role, 'role', ['landlord', 'student']);
    const name = str(b.name, 'name', { min: 2, max: 100 });
    const email = str(b.email, 'email', { max: 200 }).toLowerCase();
    if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address');
    const password = str(b.password, 'password', { min: 8, max: 100 });
    const phone = str(b.phone, 'phone', { optional: true, max: 30 });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw new HttpError(409, 'An account with that email already exists');
    }
    const info = db.prepare('INSERT INTO users (role, name, email, phone, password_hash) VALUES (?,?,?,?,?)')
      .run(role, name, email, phone, hash(password));
    const user = { id: Number(info.lastInsertRowid), role, name, email, phone };
    signIn(res, user);
    res.status(201).json({ user });
  });

  r.post('/login', (req, res) => {
    const b = req.body || {};
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const ok = check(password, row ? row.password_hash : DUMMY);
    if (!row || !ok) throw new HttpError(401, 'Email or password is incorrect');
    const user = { id: row.id, role: row.role, name: row.name, email: row.email, phone: row.phone };
    signIn(res, user);
    res.json({ user });
  });

  r.post('/logout', (req, res) => {
    signOut(res);
    res.json({ ok: true });
  });

  r.get('/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  r.patch('/me', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Please sign in');
    const b = req.body || {};
    const name = b.name !== undefined ? str(b.name, 'name', { min: 2, max: 100 }) : req.user.name;
    const phone = b.phone !== undefined ? str(b.phone, 'phone', { optional: true, max: 30 }) : req.user.phone;
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, req.user.id);
    res.json({ user: { ...req.user, name, phone } });
  });

  return r;
};
