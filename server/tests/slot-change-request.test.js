const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const { slotChangeBlocker, slotChangeMessages, assignedSlots } = require('../services/scheduleView');
const createApp = require('../app');

// REQ 40 rules that do not need a database. Submitting real requests (ownership, Ready for Student
// Review, the deadline, duplicates, unchanged seats) is covered by slot-change-request.integration.test.js.

const advising = { studentType: 'Advising' };
function readySchedule(overrides = {}) {
  const course = { _id: 'c1', courseCode: 'CSEN301', title: 'Data Structures' };
  const offering = { _id: 'o1', course: 'c1', term: 't1', isPublished: true, slots: [
    { slotId: 'L1', type: 'Lecture', groupNumber: 1, meetings: [{ day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'H1' }] },
    { slotId: 'T1', type: 'Tutorial', groupNumber: 1, meetings: [{ day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'C1' }] },
    { slotId: 'B1', type: 'Lab', groupNumber: 1, meetings: [{ day: 'Tuesday', startTime: '08:30', endTime: '10:00', room: 'Lab1' }] }
  ] };
  return { scheduleType: 'Advising', status: 'ReadyForReview', version: 2, term: 't1',
    reviewValidation: { version: 2, validatedAt: new Date(), validatedBy: { role: 'Advisor' }, requiredCourses: ['c1'], blockingIssues: [] },
    courses: [{ course, offering, lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' }], ...overrides };
}
const calendar = { issues: [] };
const now = new Date('2030-01-10T00:00:00.000Z');
const term = deadline => ({ advisingDeadline: deadline });

test('REQ40 a request is allowed only for a validated Ready for Student Review schedule before the advising deadline', () => {
  assert.equal(slotChangeBlocker(advising, readySchedule(), term(new Date(now.getTime() + 1)), calendar, now), null);
  assert.equal(slotChangeBlocker(advising, readySchedule(), term(new Date(now)), calendar, now), null, 'the deadline itself is allowed');
  assert.equal(slotChangeBlocker(advising, readySchedule(), term(new Date(now.getTime() - 1)), calendar, now), slotChangeMessages.deadline);
  assert.equal(slotChangeBlocker(advising, readySchedule(), term(null), calendar, now), slotChangeMessages.deadline);
  for (const status of ['Draft', 'Reopened', 'Processed', 'ChangeRequestPending', 'PendingApproval', 'ReadyToProcess']) {
    assert.equal(slotChangeBlocker(advising, readySchedule({ status }), term('2099-01-01'), calendar, now), slotChangeMessages.notReady, status);
  }
  assert.equal(slotChangeBlocker({ studentType: 'Normal' }, readySchedule(), term('2099-01-01'), calendar, now), slotChangeMessages.notAdvising);
  const stale = readySchedule({ version: 3 });
  assert.equal(slotChangeBlocker(advising, stale, term('2099-01-01'), calendar, now), slotChangeMessages.notVisible, 'validation must match the version');
  assert.equal(slotChangeBlocker(advising, readySchedule(), term('2099-01-01'), { issues: ['clash'] }, now), slotChangeMessages.notVisible);
});

test('REQ40 options list exactly the assigned lecture, tutorial and lab groups with their meetings', () => {
  const options = assignedSlots(readySchedule());
  assert.deepEqual(options.map(option => [option.courseCode, option.courseName, option.type, option.slotId, option.groupNumber]), [
    ['CSEN301', 'Data Structures', 'Lecture', 'L1', 1], ['CSEN301', 'Data Structures', 'Tutorial', 'T1', 1], ['CSEN301', 'Data Structures', 'Lab', 'B1', 1]
  ]);
  assert.deepEqual(options[2].meetings, [{ day: 'Tuesday', startTime: '08:30', endTime: '10:00', room: 'Lab1' }]);
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  const sessions = t.mock.method(mongoose, 'startSession', async () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'slot-change-request-test-secret-32-characters!', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    sessions,
    post: async body => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/me/slot-changes`, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

const valid = { scheduleId: 'bbbbbbbbbbbbbbbbbbbbbbbb', expectedVersion: 2, course: 'cccccccccccccccccccccccc', componentType: 'Lecture',
  offering: 'dddddddddddddddddddddddd', fromSlotId: 'L1', preferenceNote: '' };

test('REQ40 route rejects signed-out users and staff before touching data', async t => {
  assert.equal((await (await app(t, 'Student', false)).post(valid)).status, 401);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const staff = await app(t, role);
    assert.equal((await staff.post(valid)).status, 403, role);
    assert.equal(staff.sessions.mock.callCount(), 0);
  }
});

test('REQ40 route rejects invalid request details before starting a transaction', async t => {
  const student = await app(t, 'Student');
  const cases = [
    [{ ...valid, componentType: 'Seminar' }, /valid component type/],
    [{ ...valid, componentType: 'lecture' }, /valid component type/],
    [{ ...valid, componentType: undefined }, /valid component type/],
    [{ ...valid, course: 'not-an-id' }, /Select one assigned course group/],
    [{ ...valid, offering: undefined }, /Select one assigned course group/],
    [{ ...valid, fromSlotId: '  ' }, /Select one assigned course group/],
    [{ ...valid, expectedVersion: '2' }, /Select one assigned course group/],
    [{ ...valid, scheduleId: 'x' }, /Select one assigned course group/],
    [{ ...valid, preferenceNote: 'x'.repeat(2001) }, /up to 2,000 characters/],
    [{ ...valid, preferenceNote: 42 }, /up to 2,000 characters/],
    // The student is always the signed-in user; naming another student is refused.
    [{ ...valid, student: 'eeeeeeeeeeeeeeeeeeeeeeee' }, /valid slot-change request details/],
    [{ ...valid, toSlotId: 'L2' }, /valid slot-change request details/]
  ];
  for (const [body, pattern] of cases) {
    const result = await student.post(body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.match(result.body.message, pattern);
  }
  assert.equal(student.sessions.mock.callCount(), 0);
});
