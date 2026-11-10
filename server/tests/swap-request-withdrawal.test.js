const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const { withdrawBlocker, messages } = require('../services/withdrawWholeSwapRequest');
const createApp = require('../app');

// REQ 39 rules that do not need a database. Withdrawing real requests (ownership, repeated
// attempts, the deadline and races with REQ 37) is covered by whole-swap-workflow.integration.test.js.

test('REQ39 only a Pending request before the swap deadline can be withdrawn', () => {
  const now = new Date('2030-01-10T00:00:00.000Z');
  const open = { swapDeadline: new Date(now.getTime() + 1) };
  const onDeadline = { swapDeadline: new Date(now) };
  const passed = { swapDeadline: new Date(now.getTime() - 1) };
  assert.equal(withdrawBlocker({ status: 'Pending' }, open, now), null);
  assert.equal(withdrawBlocker({ status: 'Pending' }, onDeadline, now), null, 'the deadline itself is still allowed');
  assert.equal(withdrawBlocker({ status: 'Pending' }, passed, now), messages.expired, 'past the deadline it is Expired');
  assert.equal(withdrawBlocker({ status: 'Pending' }, null, now), messages.expired, 'a term without a deadline blocks it');
  assert.equal(withdrawBlocker({ status: 'Completed' }, open, now), messages.completed);
  assert.equal(withdrawBlocker({ status: 'Approved' }, open, now), messages.completed, 'legacy completed spelling');
  assert.equal(withdrawBlocker({ status: 'Withdrawn' }, open, now), messages.alreadyWithdrawn);
  assert.equal(withdrawBlocker({ status: 'Expired' }, open, now), messages.expired);
  assert.equal(withdrawBlocker({ status: 'Rejected' }, open, now), messages.notOpen);
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  // Any profile lookup would mean the request reached the data layer.
  const profiles = t.mock.method(StudentProfile, 'findOne', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'swap-request-withdrawal-test-secret-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    profiles,
    withdraw: async id => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/me/swap-requests/${id}/withdraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('REQ39 route rejects signed-out users and staff before touching data', async t => {
  const id = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const signedOut = await app(t, 'Student', false);
  assert.equal((await signedOut.withdraw(id)).status, 401);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const staff = await app(t, role);
    const result = await staff.withdraw(id);
    assert.equal(result.status, 403);
    assert.equal(result.body.message, 'Only normal students can withdraw whole-schedule swap requests.');
    assert.equal(staff.profiles.mock.callCount(), 0);
  }
});

test('REQ39 route rejects an invalid request ID before touching data', async t => {
  const student = await app(t, 'Student');
  const result = await student.withdraw('not-an-id');
  assert.equal(result.status, 400);
  assert.equal(result.body.message, 'Invalid swap request ID.');
  assert.equal(student.profiles.mock.callCount(), 0);
});
