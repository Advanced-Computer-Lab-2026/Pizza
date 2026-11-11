const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const { parseOptions, reviewItem, listSlotChangeRequestsForStaff } = require('../services/slotChangeReviewList');
const createApp = require('../app');

// REQ 43 rules that do not need a database. Listing real persisted requests (advisor scoping,
// pending-first order, paging) is covered by slot-change-request.integration.test.js.

test('REQ43 accepts only a page option within bounds', () => {
  assert.equal(parseOptions({}).page, 1);
  assert.equal(parseOptions({ page: '3' }).page, 3);
  for (const query of [{ page: '0' }, { page: '-1' }, { page: '1.5' }, { page: 'x' }, { page: '10001' }, { page: ['1', '2'] },
    { student: 'someone' }, { unsupported: 'value' }]) {
    assert.throws(() => parseOptions(query), { status: 400 }, JSON.stringify(query));
  }
});

test('REQ44 search text is trimmed, whitespace-collapsed and bounded', () => {
  assert.equal(parseOptions({ search: '  Yasmine   Amr  ' }).search, 'Yasmine Amr');
  assert.equal(parseOptions({ search: '   ' }).search, '');
  assert.equal(parseOptions({ search: 'x'.repeat(100) }).search.length, 100);
  assert.throws(() => parseOptions({ search: 'x'.repeat(101) }), { status: 400, message: 'Search is limited to 100 characters.' });
  for (const search of [['a', 'b'], { $regex: '.*' }]) assert.throws(() => parseOptions({ search }), { status: 400 });
});

test('REQ45 parses status, advisor, course and inclusive submission-date filters', () => {
  const query = { status: 'Approved', advisor: 'a'.repeat(24), course: 'b'.repeat(24), from: '2026-10-01', to: '2026-10-31' };
  const parsed = parseOptions(query);
  assert.equal(parsed.status, 'Approved');
  assert.equal(parsed.advisor, query.advisor);
  assert.equal(parsed.course, query.course);
  assert.equal(parsed.from.toISOString(), '2026-10-01T00:00:00.000Z');
  assert.equal(parsed.to.toISOString(), '2026-10-31T00:00:00.000Z');
  for (const invalid of [
    { status: 'Completed' }, { advisor: 'not-an-id' }, { course: 'not-an-id' },
    { from: '2026-02-30' }, { to: '2026/10/01' }, { from: '2026-11-01', to: '2026-10-31' }
  ]) assert.throws(() => parseOptions(invalid), { status: 400 }, JSON.stringify(invalid));
  assert.deepEqual(parseOptions({}), { page: 1, search: '', status: '', advisor: '', course: '', from: null, to: null });
});

test('REQ43 a list row shows the student, request, current group and the assigned advisor', () => {
  const offering = { slots: [{ slotId: 'T1', type: 'Tutorial', groupNumber: 1, meetings: [{ day: 'Sunday', startTime: '10:15', endTime: '11:45', room: 'C1' }] }] };
  const item = reviewItem({
    _id: 'r1', status: 'Pending', componentType: 'Tutorial', offering, fromSlotId: 'T1',
    course: { courseCode: 'MATH103', title: 'Maths' }, term: { termCode: 'W2026', season: 'Winter', year: 2026 },
    submittedAt: new Date('2026-11-01'), preferenceNote: ' Monday please ',
    student: { _id: 's1', studentId: '64-10008', major: 'DMET', currentSemester: 2, user: { fullName: 'Yasmine Amr', email: 'hidden@student.guc.edu.eg' },
      assignedAdvisor: { fullName: 'Ali Mahmoud', email: 'ali.mahmoud@guc.edu.eg' } }
  });
  assert.deepEqual(item.student, { id: 's1', studentId: '64-10008', fullName: 'Yasmine Amr', major: 'DMET', currentSemester: 2 });
  assert.deepEqual(item.advisor, { fullName: 'Ali Mahmoud', email: 'ali.mahmoud@guc.edu.eg' });
  assert.deepEqual([item.status, item.componentType, item.currentSlot.groupNumber, item.preferenceNote], ['Pending', 'Tutorial', 1, 'Monday please']);
  assert.ok(!JSON.stringify(item).includes('hidden@student'), 'the student email is not listed');
  assert.equal(reviewItem({ ...item, status: 'Cancelled' }), null, 'other statuses are not slot-change statuses');
  assert.equal(reviewItem({ _id: 'r2', status: 'Pending', componentType: 'Lab', student: { _id: 's2' } }).advisor, null);
});

test('REQ43 only Advisors and Coordinators can list requests', async () => {
  for (const role of ['Administrator', 'Student']) {
    await assert.rejects(listSlotChangeRequestsForStaff({ user: { _id: 'u', role }, query: {} }), { status: 403 }, role);
  }
});

async function app(t, role, loggedIn = true) {
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  const profiles = t.mock.method(StudentProfile, 'find', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'slot-change-review-test-secret-32-characters!!', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    profiles,
    call: async (method, path, body) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules${path}`, {
        method,
        headers: { 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      return { status: response.status, body: await response.json() };
    },
    get: async (query = '', path = '/slot-change-requests') => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules${path}${query}`, {
        headers: { 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('REQ43 route rejects signed-out users, students and administrators before reading any request', async t => {
  assert.equal((await (await app(t, 'Advisor', false)).get()).status, 401);
  for (const role of ['Student', 'Administrator']) {
    const other = await app(t, role);
    assert.equal((await other.get()).status, 403, role);
    assert.equal(other.profiles.mock.callCount(), 0);
  }
});

test('REQ47 comparison route restricts access to Advisors and Coordinators and validates IDs', async t => {
  const path = '/slot-change-requests/not-an-id/comparison';
  assert.equal((await (await app(t, 'Advisor', false)).get('', path)).status, 401);
  for (const role of ['Student', 'Administrator']) {
    const other = await app(t, role);
    assert.equal((await other.get('', path)).status, 403, role);
    assert.equal(other.profiles.mock.callCount(), 0);
  }
  const advisor = await app(t, 'Advisor');
  assert.equal((await advisor.get('', path)).status, 400);
  assert.equal(advisor.profiles.mock.callCount(), 0, 'invalid request IDs are rejected before profile lookup');
});

test('REQ48 decision route restricts roles and validates malformed IDs before reading requests', async t => {
  const path = '/slot-change-requests/not-an-id/decision';
  const body = { status: 'Approved', replacementSlotId: 'L2' };
  assert.equal((await (await app(t, 'Advisor', false)).call('POST', path, body)).status, 401);
  for (const role of ['Student', 'Administrator']) {
    const other = await app(t, role);
    assert.equal((await other.call('POST', path, body)).status, 403, role);
    assert.equal(other.profiles.mock.callCount(), 0);
  }
  const advisor = await app(t, 'Advisor');
  assert.equal((await advisor.call('POST', path, body)).status, 400);
  assert.equal((await advisor.call('POST', `/slot-change-requests/${'a'.repeat(24)}/decision`, { status: 'Pending' })).status, 400);
  assert.equal(advisor.profiles.mock.callCount(), 0, 'invalid input is rejected before reading request or profile data');
});

test('REQ43 route rejects invalid list options before reading any request', async t => {
  const advisor = await app(t, 'Advisor');
  const result = await advisor.get('?page=0');
  assert.equal(result.status, 400);
  assert.equal((await advisor.get('?advisor=someone')).status, 400, 'an advisor cannot widen their scope');
  assert.equal((await advisor.get(`?search=${'x'.repeat(101)}`)).status, 400);
  assert.equal((await advisor.get('?search[$regex]=.*')).status, 400, 'operator injection is refused');
  assert.equal(advisor.profiles.mock.callCount(), 0);
});
