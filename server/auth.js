const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cfg = require('./config');

const COOKIE = 'sd_token';
const DAY = 24 * 60 * 60 * 1000;

function signIn(res, user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, cfg.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: cfg.isProd, maxAge: 7 * DAY, path: '/' });
}

function signOut(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: cfg.isProd, path: '/' });
}

// Reads the cookie and attaches req.user. The user is re-read from the database on
// every request, so a deleted account stops working straight away.
function authenticate(db) {
  const find = db.prepare('SELECT id, role, name, email, phone FROM users WHERE id = ?');
  return (req, res, next) => {
    const token = req.cookies && req.cookies[COOKIE];
    if (token) {
      try {
        const p = jwt.verify(token, cfg.jwtSecret);
        const u = find.get(p.sub);
        if (u) req.user = u;
      } catch (e) { /* expired or invalid: treat as signed out */ }
    }
    next();
  };
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in' });
    if (role && req.user.role !== role) return res.status(403).json({ error: 'This is not available for your account type' });
    next();
  };
}

const hash = (pw) => bcrypt.hashSync(pw, 10);
const check = (pw, h) => bcrypt.compareSync(pw, h);
// Used when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY = bcrypt.hashSync('not-a-real-password', 10);

module.exports = { signIn, signOut, authenticate, requireRole, hash, check, DUMMY };
