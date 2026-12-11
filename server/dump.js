// Writes the whole database as a plain SQL file (schema plus INSERT statements) so you can
// open it, read it, share it, or load it into another SQL database.
//   npm run db:dump              writes database/dump.sql with password hashes replaced by REDACTED
//   npm run db:dump -- --full    keeps the real password hashes (a backup: keep it private)
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { open, SCHEMA_FILE } = require('./db');

const full = process.argv.includes('--full');
const db = open(cfg.dbPath);
const out = path.join(__dirname, '..', 'database', full ? 'dump-full.sql' : 'dump.sql');

const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (Buffer.isBuffer(v)) return "X'" + v.toString('hex') + "'";
  return "'" + String(v).replace(/'/g, "''") + "'";
};

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all().map((t) => t.name);
let sql = '-- StayDesk data dump, created ' + new Date().toISOString() + '\n';
sql += full ? '-- FULL dump: contains password hashes. Keep it private.\n' : '-- Password hashes are replaced by REDACTED.\n';
sql += '-- Uploaded files (room photos, documents) are not included; they live in storage/.\n\n';
sql += fs.readFileSync(SCHEMA_FILE, 'utf8').replace(/^--.*\n/gm, '').trim() + '\n\nBEGIN TRANSACTION;\n';
let total = 0;
for (const t of tables) {
  const rows = db.prepare('SELECT * FROM "' + t + '"').all();
  if (!rows.length) continue;
  sql += '\n-- ' + t + ' (' + rows.length + ')\n';
  for (const row of rows) {
    if (!full && t === 'users') row.password_hash = 'REDACTED';
    const cols = Object.keys(row);
    sql += 'INSERT INTO "' + t + '" (' + cols.map((c) => '"' + c + '"').join(', ') + ') VALUES (' + cols.map((c) => lit(row[c])).join(', ') + ');\n';
    total++;
  }
}
sql += '\nCOMMIT;\n';
fs.writeFileSync(out, sql);
console.log('Wrote ' + total + ' rows from ' + tables.length + ' tables to ' + path.relative(process.cwd(), out));
