import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googleCalendarError } from '../src/googleCalendarFeedback.js';

test('partial calendar consent explains how to grant the missing permission', () => {
  const message = googleCalendarError('missing_permissions');
  assert.match(message,/Calendar access was not granted/);
  assert.match(message,/permission checkbox/);
});

test('successful connections and unknown query values do not become error messages', () => {
  assert.equal(googleCalendarError('connected'),'');
  assert.equal(googleCalendarError(null),'');
  assert.equal(googleCalendarError('<untrusted query>'),'');
  assert.match(googleCalendarError('error'),/connection could not be completed/);
});
