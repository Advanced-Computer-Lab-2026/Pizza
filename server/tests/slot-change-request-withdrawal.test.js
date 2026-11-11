const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const { withdrawBlocker, withdrawSlotChangeRequest, messages } = require('../services/withdrawSlotChangeRequest');
const createApp = require('../app');

// REQ 42 rules that do not need a database. Withdrawing real persisted requests (ownership, races,
// no schedule or seat changes) is covered by slot-change-request.integration.test.js.

test('REQ42 only a Pending request may be withdrawn', () => {
  assert.equal(withdrawBlocker({ status: 'Pending' }), null);
  assert.equal(withdrawBlocker({ status: 'Approved' }), messages.approved);
  assert.equal(withdrawBlocker({ status: 'Rejected' }), messages.rejected);
  assert.equal(withdrawBlocker({ status: 'Withdrawn' }), messages.alreadyWithdrawn);
  for (const status of ['Completed', 'Expired', 'Cancelled', undefined]) assert.equal(withdrawBlocker({ status }), messages.notPending, String(status));
});

test('REQ42 rejects an invalid request ID before reading anything', async t => {
  const profiles = t.mock.method(StudentProfile, 'findOne', () => { throw new Error('no database in this test'); });
  for (const requestId of ['not-an-id', '', undefined, { $ne: null }]) {
    await assert.rejects(withdrawSlotChangeRequest({ requestId, userId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }), { status: 400 });
  }
  assert.equal(profiles.mock.callCount(), 0);
});

test('REQ42 a normal student or unknown profile cannot withdraw', async t => {
  t.mock.method(StudentProfile, 'findOne', () => ({ select: () => ({ lean: async () => null }) }));
  await assert.rejects(withdrawSlotChangeRequest({ requestId: 'b'.repeat(24), userId: 'a'.repeat(24) }),
    { status: 403, message: 'Only advising students can withdraw slot-change requests.' });
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  const profiles = t.mock.method(StudentProfile, 'findOne', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'slot-change-withdraw-test-secret-32-characters!', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    profiles,
    withdraw: async (id = 'b'.repeat(24)) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/me/slot-changes/${id}/withdraw`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) },
        body: '{}'
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('REQ42 route rejects signed-out users and staff before reading any request', async t => {
  assert.equal((await (await app(t, 'Student', false)).withdraw()).status, 401);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const staff = await app(t, role);
    assert.equal((await staff.withdraw()).status, 403, role);
    assert.equal(staff.profiles.mock.callCount(), 0);
  }
});

test('REQ42 route rejects a malformed request ID', async t => {
  const student = await app(t, 'Student');
  const result = await student.withdraw('not-an-id');
  assert.equal(result.status, 400);
  assert.equal(result.body.message, 'Invalid slot-change request ID.');
});
