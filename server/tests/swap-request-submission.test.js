const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');
const { WholeSwapRequest } = require('../models/Request');
const { submitWholeSwapRequest, parseDesiredGroups, submissionState, messages } = require('../services/submitWholeSwapRequest');
const { completeWholeSwapRequest } = require('../services/completeWholeSwapRequest');
const { swapDeadlineOpen } = require('../services/swapDeadline');
const { eligibleOpenRequest, scheduleSnapshot } = require('../services/scheduleSwapOpenRequests');
const createApp = require('../app');

// REQ 35 rules that do not need a database. The full submission flow (transactions, one active
// request, concurrency) is covered by whole-swap-workflow.integration.test.js on an isolated MongoDB.

const fails = (fn, status, pattern) => assert.throws(fn, error => error.status === status && pattern.test(error.message));

test('REQ35 desired groups must be one or more distinct whole group numbers', () => {
  assert.deepEqual(parseDesiredGroups([3, '2']), [2, 3]);
  assert.deepEqual(parseDesiredGroups([' 4 ']), [4]);
  for (const value of [undefined, null, [], '2', 2, {}]) fails(() => parseDesiredGroups(value), 400, /at least one/);
  for (const value of [[0], [-1], [1.5], ['two'], [null], [true], ['2a'], [Number.MAX_SAFE_INTEGER + 1]]) {
    fails(() => parseDesiredGroups(value), 400, /valid group numbers/);
  }
  fails(() => parseDesiredGroups([2, 2]), 400, /only once/);
  fails(() => parseDesiredGroups([2, '2']), 400, /only once/);
  fails(() => parseDesiredGroups(Array.from({ length: 51 }, (_, index) => index + 1)), 400, /Too many/);
});

test('REQ35 swap deadline allows actions up to and including the deadline only', () => {
  const deadline = new Date('2030-01-10T00:00:00.000Z');
  assert.equal(swapDeadlineOpen({ swapDeadline: deadline }, new Date(deadline.getTime() - 1)), true);
  assert.equal(swapDeadlineOpen({ swapDeadline: deadline }, new Date(deadline)), true);
  assert.equal(swapDeadlineOpen({ swapDeadline: deadline }, new Date(deadline.getTime() + 1)), false);
  assert.equal(swapDeadlineOpen({ swapDeadline: null }), false, 'a missing deadline blocks swaps');
  assert.equal(swapDeadlineOpen({ swapDeadline: 'not a date' }), false);
  assert.equal(swapDeadlineOpen(null), false);
});

test('REQ35 submission state reports the deadline and an active request', () => {
  const open = { swapDeadline: new Date(Date.now() + 60000) };
  const closed = { swapDeadline: new Date(Date.now() - 60000) };
  assert.deepEqual(submissionState({ term: open, activeRequest: null }), { canSubmit: true, reason: null });
  assert.equal(submissionState({ term: open, activeRequest: { _id: 'r1' } }).reason, messages.activeRequest);
  assert.match(submissionState({ term: closed, activeRequest: null }).reason, /deadline/);
  assert.equal(submissionState({ term: closed, activeRequest: { _id: 'r1' } }).canSubmit, false);
});

function schedule(student, group, lecture = `L${group}`) {
  const offering = { _id: 'off-1', course: 'c-1', term: 't-1', isPublished: true, slots: [
    { slotId: 'L1', type: 'Lecture', groupNumber: 1, meetings: [{ day: 'Sunday', startTime: '09:00', endTime: '10:00', room: 'R1' }] },
    { slotId: 'L2', type: 'Lecture', groupNumber: 2, meetings: [{ day: 'Monday', startTime: '09:00', endTime: '10:00', room: 'R2' }] },
    { slotId: 'L3', type: 'Lecture', groupNumber: 3, meetings: [{ day: 'Tuesday', startTime: '09:00', endTime: '10:00', room: 'R3' }] }
  ] };
  return { _id: `s-${student}`, student, term: 't-1', scheduleType: 'Normal', status: 'Processed', groupNumber: group,
    courses: [{ course: { _id: 'c-1', courseCode: 'CSEN301', title: 'DS' }, offering, lectureSlotId: lecture }] };
}

test('REQ35 snapshot records the complete current schedule', () => {
  assert.deepEqual(scheduleSnapshot(schedule('a', 1)), [{ course: 'c-1', offering: 'off-1', lectureSlotId: 'L1', tutorialSlotId: undefined, labSlotId: undefined }]);
});

test('REQ36/37 a request is only eligible for the exact schedule it was submitted with', () => {
  const requester = schedule('a', 1);
  const viewer = schedule('b', 2);
  const request = { _id: 'r1', requestType: 'WholeSwap', status: 'Pending', student: 'a', term: 't-1', currentSchedule: 's-a',
    currentGroup: '1', desiredGroups: ['2'], currentCourses: scheduleSnapshot(requester) };
  assert.equal(eligibleOpenRequest(request, requester, viewer, 'b'), true);
  assert.equal(eligibleOpenRequest(request, schedule('a', 1, 'L3'), viewer, 'b'), false, 'a changed slot makes it ineligible');
  const { currentCourses, ...legacy } = request;
  assert.ok(currentCourses);
  assert.equal(eligibleOpenRequest(legacy, schedule('a', 1, 'L3'), viewer, 'b'), true, 'requests without a snapshot keep the group and subject checks');
});

test('REQ117 opens a swap in the requester inbox and sends completion only to the two participants', async t => {
  const term = { _id: 't-1', termCode: 'W2026', swapDeadline: new Date(Date.now() + 60_000) };
  const first = { _id: 'a', user: 'user-a', studentType: 'Normal' };
  const second = { _id: 'b', user: 'user-b', studentType: 'Normal' };
  const firstSchedule = { ...schedule(first._id, 1), version: 1 };
  const secondSchedule = { ...schedule(second._id, 2), version: 1 };
  const notices = [];
  let request;
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  const query = value => ({ session: () => query(value), sort: () => query(value), populate: () => query(value),
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AcademicTerm, 'findOne', () => query(term));
  t.mock.method(AcademicTerm, 'findById', () => query(term));
  t.mock.method(StudentProfile, 'findOne', filter => query(filter.user === second.user ? second : first));
  t.mock.method(Schedule, 'findOne', filter => query(filter.student === first._id ? firstSchedule : secondSchedule));
  t.mock.method(Schedule, 'updateOne', async () => ({ matchedCount: 1, modifiedCount: 1 }));
  t.mock.method(ScheduleTemplate, 'find', () => query([{ ...secondSchedule, status: 'Published' }]));
  t.mock.method(WholeSwapRequest, 'exists', () => query(false));
  t.mock.method(WholeSwapRequest, 'create', async ([data]) => {
    request = { ...data, _id: 'a'.repeat(24), requestType: 'WholeSwap' };
    return [request];
  });
  t.mock.method(WholeSwapRequest, 'findOne', () => query(request.status === 'Pending' ? request : null));
  t.mock.method(WholeSwapRequest, 'updateOne', async (_filter, update) => {
    Object.assign(request, update.$set); return { modifiedCount: 1 };
  });
  t.mock.method(WholeSwapRequest, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(Notification, 'create', async (rows, options) => {
    assert.equal(options.session, session); notices.push(...rows); return rows;
  });

  await submitWholeSwapRequest({ userId: first.user, desiredGroups: [2] });
  assert.deepEqual(notices.map(notice => [notice.recipient, notice.type]), [[first.user, 'WholeSwapOpened']]);
  await completeWholeSwapRequest({ requestId: request._id, userId: second.user });
  assert.deepEqual(notices.slice(1).map(notice => [notice.recipient, notice.type]), [
    [second.user, 'WholeSwapCompleted'], [first.user, 'WholeSwapCompleted']
  ]);
  assert.match(notices[1].message, /group 1/);
  assert.match(notices[2].message, /group 2/);
  await assert.rejects(completeWholeSwapRequest({ requestId: request._id, userId: second.user }), { status: 409 });
  assert.equal(notices.length, 3);
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  const sessions = t.mock.method(mongoose, 'startSession', async () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'swap-request-submission-test-secret-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    sessions,
    post: async body => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/me/swap-requests`, {
        method: 'POST', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('REQ35 route rejects signed-out users and staff before touching data', async t => {
  const signedOut = await app(t, 'Student', false);
  assert.equal((await signedOut.post({ desiredGroups: [2] })).status, 401);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const staff = await app(t, role);
    const result = await staff.post({ desiredGroups: [2] });
    assert.equal(result.status, 403);
    assert.equal(result.body.message, 'Only normal students can submit whole-schedule swap requests.');
    assert.equal(staff.sessions.mock.callCount(), 0);
  }
});

test('REQ35 route rejects invalid desired groups before starting a transaction', async t => {
  const student = await app(t, 'Student');
  const result = await student.post({ desiredGroups: [] });
  assert.equal(result.status, 400);
  assert.equal(result.body.message, 'Select at least one desired group.');
  assert.equal(student.sessions.mock.callCount(), 0);
});
