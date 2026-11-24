
const googleOAuth = require('@googleapis/oauth2');
const { encryptToken } = require('./tokenEncryption');
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const CALENDAR_PERMISSION_MESSAGE = 'Google Calendar access was not granted. Choose Change Google account, select your account again, and select the Calendar permission checkbox on Google\'s consent screen before continuing.';

function calendarPermissionError() {
  return Object.assign(new Error(CALENDAR_PERMISSION_MESSAGE), {
    status: 409,
    code: 'GOOGLE_CALENDAR_PERMISSION_REQUIRED'
  });
}

function hasCalendarPermission(scopes) {
  const granted = Array.isArray(scopes) ? scopes : String(scopes || '').split(/\s+/);
  return granted.includes(CALENDAR_SCOPE) || granted.includes('https://www.googleapis.com/auth/calendar');
}

async function requireCalendarPermission(oauth2Client, grantedScopes) {
  if (grantedScopes == null) {
    const { token } = await oauth2Client.getAccessToken();
    const info = await oauth2Client.getTokenInfo(token);
    grantedScopes = info.scopes;
  }
  if (!hasCalendarPermission(grantedScopes)) throw calendarPermissionError();
}

function isGoogleScopeError(error) {
  const details = error?.response?.data?.error;
  return error?.code === 'GOOGLE_CALENDAR_PERMISSION_REQUIRED' ||
    details?.errors?.some(item => item.reason === 'insufficientPermissions') ||
    details?.details?.some(item => item.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT') ||
    /insufficient authentication scopes/i.test(error?.message || '');
}

function createGoogleOAuthClient() {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  } = process.env;

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    throw new Error('Google Calendar OAuth configuration is incomplete.');
  }

  return new googleOAuth.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );
}

function createAuthorizationUrl(state) {
  const oauth2Client = createGoogleOAuthClient();

  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent select_account',
    scope: [
      'openid',
      'email',
      CALENDAR_SCOPE
    ],
    state
  });
}

async function getGoogleAccountInfo(oauth2Client) {
  const oauth2 = googleOAuth.oauth2({
    version: 'v2',
    auth: oauth2Client
  });

  const { data } = await oauth2.userinfo.get();

  if (!data || !data.id) {
    throw new Error('Could not retrieve Google account information.');
  }

  return data;
}

function calendarLink(email, date = new Date().toISOString().slice(0, 10)) {
  const url = new URL(`https://calendar.google.com/calendar/r/week/${date.replaceAll('-', '/')}`);
  if (email) url.searchParams.set('authuser', email);
  return url.toString();
}

function buildConnectionUpdate(tokens, account, existing) {
  const sameAccount = existing?.provider === 'Google' && existing.providerAccountId === account.id;
  const refreshToken = tokens.refresh_token
    ? encryptToken(tokens.refresh_token)
    : sameAccount && existing.refreshToken;
  if (!refreshToken) {
    throw new Error('Google did not provide a refresh token. Reconnect and grant calendar access.');
  }
  return {
    provider: 'Google',
    providerAccountId: account.id,
    providerAccountEmail: account.email,
    calendarId: 'primary',
    accessToken: encryptToken(tokens.access_token),
    refreshToken,
    expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    connectedAt: new Date(),
    ...(!sameAccount ? {
      syncedEvents: [], lastSyncAt: null, lastSyncedSchedule: null,
      lastSyncedScheduleVersion: null, calendarUrl: null
    } : {})
  };
}

module.exports = {
  createGoogleOAuthClient,
  createAuthorizationUrl,
  getGoogleAccountInfo,
  buildConnectionUpdate,
  calendarLink,
  requireCalendarPermission,
  hasCalendarPermission,
  calendarPermissionError,
  isGoogleScopeError
};
