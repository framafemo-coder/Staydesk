const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { bad } = require('./validate');

// Files are held in memory, checked, then written under a random name.
// The name the user uploaded is never used as a path.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

// Check the first bytes instead of trusting the browser's content type.
function detect(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 4 && buf.slice(0, 4).toString('latin1') === '%PDF') return { ext: 'pdf', mime: 'application/pdf' };
  if (buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

function saveFile(dir, buf, allowedExt, maxBytes) {
  if (!buf || !buf.length) throw bad('No file was uploaded');
  if (buf.length > maxBytes) throw bad('That file is too large (limit ' + Math.round(maxBytes / 1048576) + ' MB)');
  const type = detect(buf);
  if (!type || !allowedExt.includes(type.ext)) throw bad('Unsupported file type. Allowed: ' + allowedExt.join(', '));
  fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(16).toString('hex') + '.' + type.ext;
  fs.writeFileSync(path.join(dir, name), buf);
  return { name, mime: type.mime, size: buf.length };
}

function removeFile(dir, name) {
  if (!name || name !== path.basename(name)) return;
  try { fs.unlinkSync(path.join(dir, name)); } catch (e) { /* already gone */ }
}

function cleanName(n) {
  return path.basename(String(n || 'file')).replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'file';
}

module.exports = { upload, saveFile, removeFile, cleanName, detect };
