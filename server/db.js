const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const SCHEMA_FILE = path.join(__dirname, '..', 'database', 'schema.sql');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  return db;
}

module.exports = { open, SCHEMA_FILE };
