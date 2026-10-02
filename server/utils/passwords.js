const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const bcrypt = require('bcryptjs');
const derive = promisify(scrypt);
const isHash = value => typeof value === 'string' && (/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(value) || /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value));
async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  if (typeof stored === 'string' && /^\$2[aby]\$/.test(stored)) return bcrypt.compare(password, stored);
  if (!isHash(stored) || !stored.startsWith('scrypt$')) return false;
  const [, salt, expected] = stored.split('$');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(expected, 'hex'));
}
const validatePassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 128;
module.exports = { hashPassword, verifyPassword, validatePassword, isHash };
