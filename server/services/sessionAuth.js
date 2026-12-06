const { createHash } = require('node:crypto');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');

// One session check shared by the REST `authenticated` middleware and the
// Socket.IO handshake (REQ 156), so both trust exactly the same rules.

const SESSION_COOKIE = 'guc_session';

const sessionTokenHash = token => createHash('sha256').update(token).digest('hex');

const validRoleEmail = user => user.email.endsWith(user.role === 'Student' ? '@student.guc.edu.eg' : '@guc.edu.eg');

// Reads the session token from a raw Cookie header.
function readSessionToken(cookieHeader) {
  const cookie = (cookieHeader || '').split(';').map(part => part.trim()).find(part => part.startsWith(SESSION_COOKIE + '='));
  const token = cookie?.slice(SESSION_COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token || '') ? token : null;
}

// Resolves a stored session hash to an active user.
// Returns { user, tokenHash } or { user: null, reason } where reason is 'login' or 'advisor'.
async function resolveSessionHash(tokenHash) {
  const session = tokenHash && await AuthSession.findOne({ tokenHash, expiresAt: { $gt: new Date() } });
  const user = session && await User.findById(session.user).select('+authVersion');
  if (!user || user.accountStatus !== 'Active' || !validRoleEmail(user) || (user.authVersion || 0) !== session.authVersion) {
    return { user: null, reason: 'login' };
  }
  if (user.role === 'Advisor' && !user.inAdvisingSystem) return { user: null, reason: 'advisor' };
  return { user, tokenHash };
}

const resolveSession = token => token ? resolveSessionHash(sessionTokenHash(token)) : Promise.resolve({ user: null, reason: 'login' });

const sessionFailureMessage = reason => reason === 'advisor'
  ? 'Your advisor account is not active in the advising system.'
  : 'Please log in to continue.';

module.exports = {
  SESSION_COOKIE,
  sessionTokenHash,
  validRoleEmail,
  readSessionToken,
  resolveSession,
  resolveSessionHash,
  sessionFailureMessage
};
