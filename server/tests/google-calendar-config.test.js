const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('dotenv');
const { googleSettings, replaceGoogleSettings, REDIRECT_URI } = require('../scripts/configure-google-calendar');

const credentials = () => ({web:{client_id:'123456789-testclient.apps.googleusercontent.com',client_secret:'test-secret',redirect_uris:[REDIRECT_URI]}});

test('reset clears old OAuth credentials and generates a new encryption key', () => {
  const settings = googleSettings(undefined,{GOOGLE_CLIENT_ID:'old',GOOGLE_CLIENT_SECRET:'old-secret',GOOGLE_TOKEN_ENCRYPTION_KEY:'ab'.repeat(32)});
  assert.equal(settings.GOOGLE_CLIENT_ID,'');
  assert.equal(settings.GOOGLE_CLIENT_SECRET,'');
  assert.match(settings.GOOGLE_TOKEN_ENCRYPTION_KEY,/^[0-9a-f]{64}$/);
  assert.notEqual(settings.GOOGLE_TOKEN_ENCRYPTION_KEY,'ab'.repeat(32));
});

test('imports a web client with the exact callback and preserves an existing valid encryption key', () => {
  const settings = googleSettings(credentials(),{GOOGLE_TOKEN_ENCRYPTION_KEY:'ab'.repeat(32)});
  assert.equal(settings.GOOGLE_CLIENT_ID,credentials().web.client_id);
  assert.equal(settings.GOOGLE_CLIENT_SECRET,'test-secret');
  assert.equal(settings.GOOGLE_TOKEN_ENCRYPTION_KEY,'ab'.repeat(32));
  assert.equal(settings.GOOGLE_REDIRECT_URI,REDIRECT_URI);
});

test('rejects desktop clients, missing secrets, and incorrect redirects before importing', () => {
  assert.throws(()=>googleSettings({installed:{client_id:'desktop'}}),/Web application/);
  assert.throws(()=>googleSettings({web:{...credentials().web,client_secret:''}}),/client secret/);
  assert.throws(()=>googleSettings({web:{...credentials().web,redirect_uris:['http://localhost:5173']}}),/Authorized redirect URIs/);
});

test('replacement removes duplicate old settings while preserving unrelated settings and comments', () => {
  const source = '# Project settings\r\nMONGO_URI="mongo-test"\r\nAUTH_SECRET="keep-me"\r\nGOOGLE_CLIENT_ID=old\r\nGOOGLE_CLIENT_ID=duplicate\r\nSTRIPE_SECRET_KEY=keep-stripe\r\n';
  const result = replaceGoogleSettings(source,googleSettings(credentials()));
  assert.equal(parse(result).MONGO_URI,'mongo-test');
  assert.equal(parse(result).AUTH_SECRET,'keep-me');
  assert.equal(parse(result).STRIPE_SECRET_KEY,'keep-stripe');
  assert.equal(parse(result).GOOGLE_CLIENT_ID,credentials().web.client_id);
  assert.equal(result.match(/^GOOGLE_CLIENT_ID=/gm).length,1);
  assert.ok(result.startsWith('# Project settings\r\n'));
  assert.equal(result.includes('duplicate'),false);
});
