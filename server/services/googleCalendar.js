
const { google } = require('googleapis');

function createGoogleOAuthClient() {
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  } = process.env;

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) {
    throw new Error('Google Calendar OAuth configuration is incomplete.');
  }

  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );
}

function createAuthorizationUrl(state) {
  const oauth2Client = createGoogleOAuthClient();

  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events'
    ],
    state
  });
}

async function getGoogleAccountInfo(oauth2Client) {
  const oauth2 = google.oauth2({
    version: 'v2',
    auth: oauth2Client
  });

  const { data } = await oauth2.userinfo.get();

  if (!data || !data.id) {
    throw new Error('Could not retrieve Google account information.');
  }

  return data;
}

module.exports = {
  createGoogleOAuthClient,
  createAuthorizationUrl,
  getGoogleAccountInfo
};
