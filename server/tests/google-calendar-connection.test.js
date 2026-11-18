const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildConnectionUpdate, createAuthorizationUrl, calendarLink, hasCalendarPermission, requireCalendarPermission, isGoogleScopeError } = require('../services/googleCalendar');
const { encryptToken, decryptToken } = require('../services/tokenEncryption');

function configure(t) {
  for (const [key, value] of Object.entries({
    GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/calendar/google/callback',
    GOOGLE_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32)
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
  }
}

test('connecting explicitly asks the user to select a Google account and grant offline calendar access', t => {
  configure(t);
  const params = new URL(createAuthorizationUrl('test-state')).searchParams;
  assert.equal(params.get('prompt'), 'consent select_account');
  assert.equal(params.get('state'), 'test-state');
  assert.equal(params.get('access_type'), 'offline');
  assert.ok(params.get('scope').includes('https://www.googleapis.com/auth/calendar.events'));
});

test('reconnecting the same Google account preserves its event mappings and refresh token', t => {
  configure(t);
  const existing = { provider: 'Google', providerAccountId: 'account-a', refreshToken: encryptToken('old-refresh') };
  const update = buildConnectionUpdate({access_token:'new-access'}, {id:'account-a',email:'a@example.com'}, existing);
  assert.equal(decryptToken(update.refreshToken), 'old-refresh');
  assert.equal(decryptToken(update.accessToken), 'new-access');
  assert.equal(update.providerAccountEmail, 'a@example.com');
  assert.equal(Object.hasOwn(update, 'syncedEvents'), false);
});

test('switching Google accounts resets mappings so old-account events cannot be edited in the new account', t => {
  configure(t);
  const existing = {provider:'Google',providerAccountId:'account-a',refreshToken:encryptToken('old-refresh')};
  const update = buildConnectionUpdate({access_token:'new-access',refresh_token:'new-refresh'}, {id:'account-b',email:'b@example.com'}, existing);
  assert.equal(decryptToken(update.refreshToken), 'new-refresh');
  assert.deepEqual(update.syncedEvents, []);
  assert.equal(update.lastSyncAt, null);
  assert.equal(update.lastSyncedSchedule, null);
  assert.equal(update.calendarUrl, null);
});

test('switching accounts cannot reuse a different Google account refresh token', t => {
  configure(t);
  assert.throws(() => buildConnectionUpdate({access_token:'new-access'}, {id:'account-b'},
    {provider:'Google',providerAccountId:'account-a',refreshToken:encryptToken('old-refresh')}), /refresh token/);
});

test('calendar links select the connected account and the teaching week', () => {
  const url = new URL(calendarLink('student+calendar@example.com', '2026-11-18'));
  assert.equal(url.pathname, '/calendar/r/week/2026/11/18');
  assert.equal(url.searchParams.get('authuser'), 'student+calendar@example.com');
});

test('email-only and read-only grants cannot synchronize calendar events', () => {
  assert.equal(hasCalendarPermission('openid email https://www.googleapis.com/auth/userinfo.email'),false);
  assert.equal(hasCalendarPermission(['https://www.googleapis.com/auth/calendar.events.readonly']),false);
  assert.equal(hasCalendarPermission('openid https://www.googleapis.com/auth/calendar.events'),true);
  assert.equal(hasCalendarPermission(['https://www.googleapis.com/auth/calendar']),true);
});

test('a partial consent result is rejected before saving a connected calendar', async () => {
  await assert.rejects(requireCalendarPermission({},'openid email'),error => {
    assert.equal(error.status,409);
    assert.equal(error.code,'GOOGLE_CALENDAR_PERMISSION_REQUIRED');
    assert.match(error.message,/permission checkbox/);
    return true;
  });
});

test('saved tokens are checked against Google when no token response scopes are supplied', async () => {
  let tokenChecked;
  const auth = {getAccessToken:async()=>({token:'test-token'}),getTokenInfo:async token=>{
    tokenChecked = token;return {scopes:['openid','email']};
  }};
  await assert.rejects(requireCalendarPermission(auth),/Calendar access was not granted/);
  assert.equal(tokenChecked,'test-token');
});

test('scope failures are distinguished from other Google 403 errors', () => {
  assert.equal(isGoogleScopeError({response:{data:{error:{details:[{reason:'ACCESS_TOKEN_SCOPE_INSUFFICIENT'}]}}}}),true);
  assert.equal(isGoogleScopeError({message:'Request had insufficient authentication scopes.'}),true);
  assert.equal(Boolean(isGoogleScopeError({code:403,message:'Quota exceeded'})),false);
});
