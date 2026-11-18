// Imports Google's downloaded Web application OAuth JSON without printing secrets.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const dotenv = require('dotenv');

const REDIRECT_URI = 'http://localhost:5000/api/calendar/google/callback';

function googleSettings(credentials, existing = {}) {
  if (credentials && (!credentials.web || credentials.installed)) {
    throw new Error('Create a Web application OAuth client and download its JSON. Desktop app credentials cannot be used here.');
  }
  const web = credentials?.web;
  if (web && (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(web.client_id || '') ||
      typeof web.client_secret !== 'string' || !web.client_secret.trim())) {
    throw new Error('The downloaded Web application JSON is missing a valid client ID or client secret.');
  }
  if (web && !web.redirect_uris?.includes(REDIRECT_URI)) {
    throw new Error(`Add ${REDIRECT_URI} to the OAuth client's Authorized redirect URIs, then download its JSON again.`);
  }
  return {
    GOOGLE_CLIENT_ID: web?.client_id || '',
    GOOGLE_CLIENT_SECRET: web?.client_secret || '',
    GOOGLE_REDIRECT_URI: REDIRECT_URI,
    GOOGLE_TOKEN_ENCRYPTION_KEY: web && /^[0-9a-f]{64}$/i.test(existing.GOOGLE_TOKEN_ENCRYPTION_KEY || '')
      ? existing.GOOGLE_TOKEN_ENCRYPTION_KEY : randomBytes(32).toString('hex'),
    GOOGLE_TIME_ZONE: 'Africa/Cairo'
  };
}

function replaceGoogleSettings(content, settings) {
  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  const pending = new Set(Object.keys(settings));
  const lines = content.split(/\r?\n/).flatMap(line => {
    const key = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=/.exec(line)?.[1];
    if (!Object.hasOwn(settings, key)) return [line];
    if (!pending.delete(key)) return []; // Remove duplicate old assignments too.
    return [`${key}=${JSON.stringify(settings[key])}`];
  });
  while (lines.at(-1) === '') lines.pop();
  for (const key of pending) lines.push(`${key}=${JSON.stringify(settings[key])}`);
  return lines.join(newline) + newline;
}

async function removeSavedConnections(uri) {
  if (!uri) throw new Error('MONGO_URI is missing. Configure the project database before resetting saved Google connections.');
  const mongoose = require('mongoose');
  const CalendarIntegration = require('../models/CalendarIntegration');
  const GoogleOAuthState = require('../models/GoogleOAuthState');
  try {
    await mongoose.connect(uri, {serverSelectionTimeoutMS:8000});
    const integrations = await CalendarIntegration.deleteMany({provider:'Google'});
    const states = await GoogleOAuthState.deleteMany({});
    return {connections:integrations.deletedCount, pendingAuthorizations:states.deletedCount};
  } catch {
    throw new Error('Could not clear saved Google connections in the project database. Check database access, then retry.');
  } finally { await mongoose.disconnect(); }
}

async function main(args = process.argv.slice(2)) {
  const envPath = path.resolve(__dirname, '../.env');
  const content = fs.readFileSync(envPath, 'utf8');
  const existing = dotenv.parse(content);
  if (args.length === 1 && args[0] === '--check') {
    console.log(JSON.stringify({clientIdConfigured:!!existing.GOOGLE_CLIENT_ID,clientSecretConfigured:!!existing.GOOGLE_CLIENT_SECRET,
      redirectUri:existing.GOOGLE_REDIRECT_URI,encryptionKeyValid:/^[0-9a-f]{64}$/i.test(existing.GOOGLE_TOKEN_ENCRYPTION_KEY || ''),
      timeZone:existing.GOOGLE_TIME_ZONE},null,2));
    return;
  }
  const reset = args.length === 1 && args[0] === '--reset';
  if (!reset && !(args.length === 2 && args[0] === '--credentials')) {
    throw new Error('Usage: node scripts/configure-google-calendar.js --reset | --credentials "C:\\path\\client.json" | --check');
  }
  let credentials;
  if (!reset) {
    let json;
    try { json = fs.readFileSync(path.resolve(args[1]), 'utf8'); }
    catch { throw new Error('Could not read the downloaded Google OAuth JSON file. Check its path.'); }
    try { credentials = JSON.parse(json); }
    catch { throw new Error('The selected file is not valid Google OAuth JSON. Download the client JSON from Google Cloud.'); }
  }
  const settings = googleSettings(credentials, existing); // Validate before modifying any saved state.
  let removed;
  if (reset || existing.GOOGLE_CLIENT_ID !== settings.GOOGLE_CLIENT_ID) {
    removed = await removeSavedConnections(existing.MONGO_URI);
  }
  fs.writeFileSync(envPath, replaceGoogleSettings(content, settings), {mode:0o600});
  console.log(reset ? 'Removed the old local Google OAuth credentials and generated a fresh token encryption key.'
    : 'Imported your Google Web application OAuth configuration into server/.env.');
  if (removed) console.log(`Removed ${removed.connections} saved Google connection(s) and ${removed.pendingAuthorizations} pending authorization(s).`);
  console.log('Restart the backend before connecting Google Calendar.');
}

if (require.main === module) main().catch(error => {console.error(error.message);process.exitCode = 1;});
module.exports = {googleSettings,replaceGoogleSettings,REDIRECT_URI};
