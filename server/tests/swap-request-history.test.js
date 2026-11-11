const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { WholeSwapRequest } = require('../models/Request');
const { displayStatus, historyItem } = require('../services/swapRequestHistory');
const createApp = require('../app');

// REQ 38: a normal student views their own submitted or completed whole-schedule swap
// requests with group details and Open / Completed / Withdrawn / Expired statuses.

const ids = {
  viewerUser: 'aaaaaaaaaaaaaaaaaaaaaaa1',
  viewer: 'bbbbbbbbbbbbbbbbbbbbbbb1',
  otherUser: 'aaaaaaaaaaaaaaaaaaaaaaa2',
  other: 'bbbbbbbbbbbbbbbbbbbbbbb2',
  openTerm: 'ccccccccccccccccccccccc1',
  closedTerm: 'ccccccccccccccccccccccc2',
  viewerSchedule: 'ddddddddddddddddddddddd1',
  otherSchedule: 'ddddddddddddddddddddddd2'
};
const HOUR = 60 * 60 * 1000;
const now = Date.now();
const terms = [
  { _id: ids.openTerm, termCode: 'W2030', year: 2030, season: 'Winter', swapDeadline: new Date(now + 24 * HOUR) },
  { _id: ids.closedTerm, termCode: 'S2025', year: 2025, season: 'Spring', swapDeadline: new Date(now - 24 * HOUR) }
];
const subjects = ['CSEN301', 'MATH301'];

function chain(value) {
  const query = {
    select: () => query, sort: () => query, populate: () => query, session: () => query,
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject)
  };
  return query;
}

// A published template for a group: one lecture per subject, on a distinct day per group.
function template(termId, groupNumber, codes = subjects) {
  return {
    _id: `tpl-${termId}-${groupNumber}`, term: termId, groupNumber, status: 'Published', major: 'CS', semester: 3,
    courses: codes.map((code, index) => ({
      course: { _id: `course-${code}`, courseCode: code, title: `Course ${code}` },
      offering: {
        _id: `offering-${code}`, course: `course-${code}`, term: termId, isPublished: true,
        slots: [{ slotId: `${code}-L${groupNumber}`, type: 'Lecture', groupNumber,
          meetings: [{ day: ['Sunday', 'Monday', 'Tuesday', 'Wednesday'][groupNumber % 4], startTime: index ? '11:00' : '09:00',
            endTime: index ? '12:30' : '10:30', room: `C${groupNumber}.10${index}` }] }]
      },
      lectureSlotId: `${code}-L${groupNumber}`
    }))
  };
}

const schedules = [
  // The viewer's schedule after their request r5 was completed: they now hold group 2.
  { _id: ids.viewerSchedule, student: ids.viewer, term: ids.openTerm, groupNumber: 2,
    courses: subjects.map(code => ({ course: { _id: `course-${code}`, courseCode: code } })) },
  // The other requester's schedule after the viewer completed r6: the requester holds group 1.
  { _id: ids.otherSchedule, student: ids.other, term: ids.openTerm, groupNumber: 1,
    courses: subjects.map(code => ({ course: { _id: `course-${code}`, courseCode: code } })) }
];

function swap(id, fields) {
  return { _id: id, requestType: 'WholeSwap', student: ids.viewer, term: ids.openTerm, currentSchedule: ids.viewerSchedule,
    currentGroup: '1', desiredGroups: ['2'], submittedBy: ids.viewerUser, ...fields };
}

const allRequests = [
  swap('r1', { status: 'Pending', currentGroup: '2', desiredGroups: ['3', '4'], submittedAt: new Date(now - 1 * HOUR) }),
  swap('r2', { status: 'Pending', term: ids.closedTerm, currentSchedule: null, submittedAt: new Date(now - 30 * 24 * HOUR) }),
  swap('r3', { status: 'Withdrawn', submittedAt: new Date(now - 5 * HOUR), resolvedAt: new Date(now - 4 * HOUR) }),
  swap('r4', { status: 'Expired', submittedAt: new Date(now - 6 * HOUR), resolvedAt: new Date(now - 5 * HOUR) }),
  swap('r5', { status: 'Completed', submittedAt: new Date(now - 3 * HOUR), resolvedAt: new Date(now - 2 * HOUR), resolvedBy: ids.otherUser }),
  // Another student's request that the viewer completed (REQ 37).
  swap('r6', { status: 'Completed', student: ids.other, submittedBy: ids.otherUser, currentSchedule: ids.otherSchedule,
    currentGroup: '3', desiredGroups: ['1'], submittedAt: new Date(now - 10 * HOUR), resolvedAt: new Date(now - 90 * 60 * 1000),
    resolvedBy: ids.viewerUser }),
  // Another student's requests that have nothing to do with the viewer.
  swap('r7', { status: 'Pending', student: ids.other, submittedBy: ids.otherUser, currentSchedule: ids.otherSchedule,
    currentGroup: '1', desiredGroups: ['2'], submittedAt: new Date(now - 20 * HOUR) }),
  swap('r8', { status: 'Withdrawn', student: ids.other, submittedBy: ids.otherUser, currentSchedule: ids.otherSchedule,
    submittedAt: new Date(now - 21 * HOUR), resolvedAt: new Date(now - 20 * HOUR), resolvedBy: ids.otherUser })
];

// Applies the route's MongoDB filter to the in-memory requests.
function matches(request, filter) {
  if (!filter.status.$in.includes(request.status)) return false;
  return filter.$or.some(branch => Object.entries(branch).every(([field, condition]) =>
    condition?.$in ? condition.$in.includes(request[field]) : String(request[field]) === String(condition)));
}

async function endpoint(t, { role = 'Student', loggedIn = true, studentType = 'Normal', userId = ids.viewerUser,
  requests = allRequests, templates = [template(ids.openTerm, 1), template(ids.openTerm, 2), template(ids.openTerm, 3),
    template(ids.openTerm, 4, ['CSEN301', 'ELCT301'])] } = {}) {
  const calls = { requestFilters: [], profileFilters: [] };
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: userId, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: userId, email: role === 'Student' ? 'normal@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(StudentProfile, 'findOne', filter => {
    calls.profileFilters.push(filter);
    const profiles = { [ids.viewerUser]: { _id: ids.viewer, user: ids.viewerUser, studentType },
      [ids.otherUser]: { _id: ids.other, user: ids.otherUser, studentType: 'Normal' } };
    return chain(profiles[String(filter.user)] || null);
  });
  t.mock.method(WholeSwapRequest, 'find', filter => {
    calls.requestFilters.push(filter);
    return chain(requests.filter(request => matches(request, filter)));
  });
  t.mock.method(AcademicTerm, 'find', filter => chain(terms.filter(term => filter._id.$in.includes(term._id))));
  t.mock.method(Schedule, 'find', filter => chain(schedules.filter(schedule => filter._id.$in.includes(schedule._id))));
  t.mock.method(ScheduleTemplate, 'find', filter => {
    assert.equal(filter.status, 'Published');
    return chain(templates.filter(item => filter.term.$in.includes(item.term) && filter.groupNumber.$in.includes(item.groupNumber)));
  });

  const app = createApp({ secret: 'swap-request-history-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    calls,
    async get(path = '/api/schedules/me/swap-requests') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        headers: { 'X-Requested-With': 'GUC-Portal', ...(loggedIn ? { Cookie: 'guc_session=' + 'a'.repeat(64) } : {}) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

const byId = body => Object.fromEntries(body.requests.map(item => [item.id, item]));

// ---------- Status derivation ----------

test('REQ38 maps stored statuses to Open, Completed, Withdrawn and Expired', () => {
  const open = { swapDeadline: new Date(now + HOUR) };
  const closed = { swapDeadline: new Date(now - HOUR) };
  assert.equal(displayStatus({ status: 'Pending' }, open), 'Open');
  assert.equal(displayStatus({ status: 'Pending' }, closed), 'Expired');
  assert.equal(displayStatus({ status: 'Pending' }, null), 'Expired');
  assert.equal(displayStatus({ status: 'Completed' }, closed), 'Completed');
  assert.equal(displayStatus({ status: 'Approved' }, open), 'Completed');
  assert.equal(displayStatus({ status: 'Withdrawn' }, open), 'Withdrawn');
  assert.equal(displayStatus({ status: 'Expired' }, open), 'Expired');
  assert.equal(displayStatus({ status: 'Rejected' }, open), null);
});

test('REQ38 an open request stays Open up to and including the deadline instant', () => {
  const deadline = new Date('2030-01-10T00:00:00.000Z');
  assert.equal(displayStatus({ status: 'Pending' }, { swapDeadline: deadline }, new Date(deadline)), 'Open');
  assert.equal(displayStatus({ status: 'Pending' }, { swapDeadline: deadline }, new Date(deadline.getTime() + 1)), 'Expired');
});

test('REQ38 ignores a schedule that does not belong to the request', () => {
  const item = historyItem(swap('x', { status: 'Completed' }), {
    viewerStudentId: ids.viewer, term: terms[0],
    requestSchedule: { ...schedules[1], groupNumber: 2 } // another student's schedule
  });
  assert.deepEqual(item.courseCodes, []);
  assert.deepEqual(item.outcome, { fromGroup: '1', toGroup: null });
});

// ---------- HTTP endpoint ----------

test('REQ38 normal student sees all four statuses for their own requests', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.get();
  assert.equal(status, 200);
  assert.equal(body.message, null);
  const items = byId(body);
  assert.deepEqual(Object.keys(items).sort(), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
  assert.equal(items.r1.status, 'Open');
  assert.equal(items.r2.status, 'Expired', 'a pending request past the swap deadline is Expired');
  assert.equal(items.r3.status, 'Withdrawn');
  assert.equal(items.r4.status, 'Expired');
  assert.equal(items.r5.status, 'Completed');
  assert.equal(items.r6.status, 'Completed');
  assert.deepEqual(new Set(body.requests.map(item => item.status)), new Set(['Open', 'Completed', 'Withdrawn', 'Expired']));
  // Newest activity first: r1 (submitted 1h ago), r6 (completed by viewer 1.5h ago), r5, r3, r4, r2.
  assert.deepEqual(body.requests.map(item => item.id), ['r1', 'r6', 'r5', 'r3', 'r4', 'r2']);
});

test('REQ38 returns request details and group details', async t => {
  const api = await endpoint(t);
  const items = byId((await api.get()).body);
  const open = items.r1;
  assert.equal(open.relation, 'Submitted');
  assert.deepEqual(open.term, { termCode: 'W2030', year: 2030, season: 'Winter', swapDeadline: terms[0].swapDeadline.toISOString() });
  assert.equal(open.currentGroup, '2');
  assert.deepEqual(open.desiredGroups, ['3', '4']);
  assert.deepEqual(open.courseCodes, subjects);
  assert.equal(open.submittedAt, allRequests[0].submittedAt.toISOString());
  assert.equal(open.resolvedAt, null);
  assert.equal(open.outcome, null);
  assert.deepEqual(open.groups.map(group => [group.groupNumber, group.role]), [['2', 'Current'], ['3', 'Desired'], ['4', 'Desired']]);
  const current = open.groups[0].schedule;
  assert.deepEqual(current.courseCodes, subjects);
  assert.equal(current.events.length, 2);
  assert.deepEqual(current.events.map(event => [event.courseCode, event.type, event.day, event.startTime, event.room]),
    [['CSEN301', 'Lecture', 'Tuesday', '09:00', 'C2.100'], ['MATH301', 'Lecture', 'Tuesday', '11:00', 'C2.101']]);
  assert.ok(current.daysOff.includes('Sunday'));
  assert.ok(open.groups[1].schedule, 'group 3 has a matching published template');
  assert.equal(open.groups[2].schedule, null, 'group 4 template has different subjects, so no timetable is shown');

  // Past-term request without a schedule or templates still shows its group numbers.
  assert.deepEqual(items.r2.groups, [{ groupNumber: '1', role: 'Current', schedule: null }, { groupNumber: '2', role: 'Desired', schedule: null }]);
  assert.equal(items.r2.term.termCode, 'S2025');
});

test('REQ38 completed requests show the group the student moved from and into', async t => {
  const api = await endpoint(t);
  const items = byId((await api.get()).body);
  assert.equal(items.r5.relation, 'Submitted');
  assert.deepEqual(items.r5.outcome, { fromGroup: '1', toGroup: '2' });
  assert.equal(items.r5.resolvedAt, allRequests[4].resolvedAt.toISOString());
  assert.equal(items.r6.relation, 'CompletedByYou');
  assert.deepEqual(items.r6.outcome, { fromGroup: '1', toGroup: '3' });
  assert.equal(items.r6.currentGroup, '3');
  assert.deepEqual(items.r6.desiredGroups, ['1']);
});

test('REQ38 never exposes the other student in a swap', async t => {
  const api = await endpoint(t);
  const { body } = await api.get();
  const text = JSON.stringify(body);
  for (const secret of [ids.other, ids.otherUser, ids.viewer, ids.viewerUser, ids.otherSchedule, ids.viewerSchedule]) {
    assert.ok(!text.includes(secret), `response must not contain ${secret}`);
  }
  for (const item of body.requests) {
    for (const key of ['student', 'submittedBy', 'resolvedBy', 'currentSchedule', 'requester']) assert.equal(item[key], undefined);
  }
});

test('REQ38 the student comes from the session, not from the request', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.get(`/api/schedules/me/swap-requests?student=${ids.other}&studentId=61-10001&user=${ids.otherUser}`);
  assert.equal(status, 200);
  assert.deepEqual(body.requests.map(item => item.id).sort(), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
  assert.ok(!body.requests.some(item => ['r7', 'r8'].includes(item.id)), 'another student\'s requests are hidden');
  assert.deepEqual(api.calls.profileFilters.map(filter => String(filter.user)), [ids.viewerUser]);
  const [filter] = api.calls.requestFilters;
  assert.equal(String(filter.$or[0].student), ids.viewer);
  assert.equal(String(filter.$or[1].resolvedBy), ids.viewerUser);
  assert.deepEqual(filter.$or[1].status.$in, ['Completed', 'Approved']);
});

test('REQ38 the other student sees only their own requests', async t => {
  const api = await endpoint(t, { userId: ids.otherUser });
  const { status, body } = await api.get();
  assert.equal(status, 200);
  const items = byId(body);
  assert.deepEqual(Object.keys(items).sort(), ['r5', 'r6', 'r7', 'r8']);
  assert.equal(items.r5.relation, 'CompletedByYou', 'the other student completed the viewer\'s r5');
  assert.equal(items.r6.relation, 'Submitted');
  assert.equal(items.r7.status, 'Open');
  assert.equal(items.r8.status, 'Withdrawn');
});

test('REQ38 returns an empty list with a message when the student has no requests', async t => {
  const api = await endpoint(t, { requests: [] });
  const { status, body } = await api.get();
  assert.equal(status, 200);
  assert.deepEqual(body.requests, []);
  assert.equal(body.message, 'You have not submitted or completed any whole-schedule swap requests yet.');
});

test('REQ38 rejects users who are not logged in', async t => {
  const api = await endpoint(t, { loggedIn: false });
  const { status } = await api.get();
  assert.equal(status, 401);
  assert.equal(api.calls.requestFilters.length, 0);
});

for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
  test(`REQ38 rejects ${role} access`, async t => {
    const api = await endpoint(t, { role });
    const { status, body } = await api.get();
    assert.equal(status, 403);
    assert.equal(body.message, 'Only normal students can view whole-schedule swap requests.');
    assert.equal(api.calls.requestFilters.length, 0);
  });
}

test('REQ38 rejects advising students', async t => {
  const api = await endpoint(t, { studentType: 'Advising' });
  const { status } = await api.get();
  assert.equal(status, 403);
  assert.equal(api.calls.requestFilters.length, 0);
});
