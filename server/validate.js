class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);
const notFound = (what = 'Item') => new HttpError(404, what + ' not found');

function str(v, name, { min = 1, max = 200, optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return '';
    throw bad(name + ' is required');
  }
  if (typeof v !== 'string') throw bad(name + ' must be text');
  const s = v.trim();
  if (!s) {
    if (optional) return '';
    throw bad(name + ' is required');
  }
  if (s.length < min) throw bad(name + ' must be at least ' + min + ' characters');
  if (s.length > max) throw bad(name + ' must be at most ' + max + ' characters');
  return s;
}

function int(v, name, { min = 0, max = 10000000, optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return undefined;
    throw bad(name + ' is required');
  }
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, ''));
  if (!Number.isInteger(n)) throw bad(name + ' must be a whole number');
  if (n < min || n > max) throw bad(name + ' must be between ' + min + ' and ' + max);
  return n;
}

function oneOf(v, name, list, def) {
  if ((v === undefined || v === null || v === '') && def !== undefined) return def;
  if (!list.includes(v)) throw bad(name + ' must be one of: ' + list.join(', '));
  return v;
}

function date(v, name, { optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw bad(name + ' is required');
  }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v + 'T00:00:00Z').getTime())) {
    throw bad(name + ' must be a date like 2026-12-31');
  }
  return v;
}

function id(v, what) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw notFound(what);
  return n;
}

module.exports = { HttpError, bad, notFound, str, int, oneOf, date, id };
