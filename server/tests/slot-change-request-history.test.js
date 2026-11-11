const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const { slotChangeStatuses, slotChangeItem } = require('../services/slotChangeRequestHistory');
const createApp = require('../app');

// REQ 41 rules that do not need a database. Reading real persisted requests (ownership, every status,
// no side effects) is covered by slot-change-request.integration.test.js.

const offering = { _id: 'o1', slots: [
  { slotId: 'L1', type: 'Lecture', groupNumber: 1, meetings: [{ day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H1' }] },
  { slotId: 'L2', type: 'Lecture', groupNumber: 2, meetings: [{ day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'H2' }] },
  { slotId: 'T2', type: 'Tutorial', groupNumber: 2, meetings: [{ day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'C2' }] }
] };
const stored = (status, extra = {}) => ({ _id: 'r1', status, componentType: 'Lecture', offering, fromSlotId: 'L1',
  course: { courseCode: 'MATH103', title: 'Maths' }, term: { termCode: 'W2026', season: 'Winter', year: 2026 },
  submittedAt: new Date('2026-11-01'), preferenceNote: '  Prefer Monday  ', ...extra });
const advisor = { role: 'Advisor', fullName: 'Dr Ali' };

test('REQ41 lists only the four slot-change statuses', () => {
  assert.deepEqual(slotChangeStatuses, ['Pending', 'Approved', 'Rejected', 'Withdrawn']);
  for (const status of ['Completed', 'Expired', 'Paid', 'Cancelled']) assert.equal(slotChangeItem(stored(status)), null, status);
});

test('REQ41 a pending request shows the course, component and current group without a response', () => {
  const item = slotChangeItem(stored('Pending', { resolvedAt: new Date(), approvedSlotId: 'L2' }));
  assert.deepEqual(item.course, { courseCode: 'MATH103', title: 'Maths' });
  assert.equal(item.componentType, 'Lecture');
  assert.deepEqual(item.currentSlot, { slotId: 'L1', groupNumber: 1, available: true,
    meetings: [{ day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H1' }] });
  assert.equal(item.preferenceNote, 'Prefer Monday');
  assert.deepEqual([item.replacementSlot, item.response, item.resolvedAt], [null, null, null]);
  assert.deepEqual(item.term, { termCode: 'W2026', season: 'Winter', year: 2026 });
});

test('REQ41 an approved request identifies the replacement group and the staff response', () => {
  const resolvedAt = new Date('2026-11-05');
  const item = slotChangeItem(stored('Approved', { approvedSlotId: 'L2', responseNote: ' Moved to group 2. ', resolvedAt, resolvedBy: advisor }));
  assert.deepEqual([item.replacementSlot.groupNumber, item.replacementSlot.meetings[0].day], [2, 'Monday']);
  assert.deepEqual(item.response, { note: 'Moved to group 2.', respondedAt: resolvedAt, responderRole: 'Advisor', responderName: 'Dr Ali' });
  // The replacement must be a group of the same component type.
  assert.equal(slotChangeItem(stored('Approved', { approvedSlotId: 'T2' })).replacementSlot.available, false);
  assert.equal(slotChangeItem(stored('Approved')).replacementSlot, null, 'no invented replacement when none was recorded');
});

test('REQ41 a rejected request shows the response, and a missing note or responder stays empty', () => {
  const rejected = slotChangeItem(stored('Rejected', { responseNote: 'Group 2 is full.', resolvedBy: { role: 'Coordinator', fullName: 'Prof C' } }));
  assert.deepEqual([rejected.response.note, rejected.response.responderRole, rejected.replacementSlot], ['Group 2 is full.', 'Coordinator', null]);
  const bare = slotChangeItem(stored('Rejected', { responseNote: '   ' }));
  assert.deepEqual(bare.response, { note: null, respondedAt: null, responderRole: null, responderName: null });
  const byStudent = slotChangeItem(stored('Rejected', { resolvedBy: { role: 'Student', fullName: 'Someone' } }));
  assert.equal(byStudent.response.responderName, null, 'only Advisor or Coordinator responders are shown');
});

test('REQ41 a withdrawn request has no staff response, and a removed group keeps its ID', () => {
  const item = slotChangeItem(stored('Withdrawn', { resolvedAt: new Date(), resolvedBy: { role: 'Student', fullName: 'Me' }, responseNote: 'x' }));
  assert.equal(item.response, null);
  assert.ok(item.resolvedAt);
  const removed = slotChangeItem(stored('Pending', { fromSlotId: 'L9' }));
  assert.deepEqual(removed.currentSlot, { slotId: 'L9', groupNumber: null, meetings: [], available: false });
  assert.equal(slotChangeItem(stored('Pending', { preferenceNote: '' })).preferenceNote, null);
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  const profiles = t.mock.method(StudentProfile, 'findOne', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'slot-change-history-test-secret-32-characters!', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    profiles,
    get: async () => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/me/slot-changes`, {
        headers: { 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('REQ41 route rejects signed-out users and staff before reading any request', async t => {
  assert.equal((await (await app(t, 'Student', false)).get()).status, 401);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const staff = await app(t, role);
    const result = await staff.get();
    assert.equal(result.status, 403, role);
    assert.equal(staff.profiles.mock.callCount(), 0);
  }
});
