require('dotenv').config({ quiet: true });
const path = require('path');
const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';
let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (isProd) {
    console.error('JWT_SECRET is required when NODE_ENV=production.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  if (process.env.NODE_ENV !== 'test') {
    console.warn('JWT_SECRET is not set. Using a temporary secret, so everyone is signed out whenever the server restarts.');
  }
}

const root = path.join(__dirname, '..');
const storageDir = process.env.STORAGE_DIR || path.join(root, 'storage');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  jwtSecret,
  dbPath: process.env.DB_PATH || path.join(root, 'data', 'staydesk.db'),
  publicDir: path.join(root, 'public'),
  photoDir: path.join(storageDir, 'photos'),     // served publicly (room photos)
  documentDir: path.join(storageDir, 'documents'), // private, only served through an authorised route
  graceDays: Number(process.env.RENT_GRACE_DAYS) || 7
};
