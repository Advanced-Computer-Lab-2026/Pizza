const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Student = require('../models/StudentProfile');
const { ExitExamRequest } = require('../models/Request');
const createApp = require('../app');

const ids = Object.fromEntries(['user', 'student', 'otherUser', 'otherStudent', 'pending', 'approved', 'rejected', 'otherRequest', 'extraHour']
  .map((key, index) => [key, (index + 1).toString(16).repeat(24)]));
const samples = () => [
  { _id: ids.pending, status: 'Pending', responseNote: '', submittedAt: '2026-11-13T10:00:00Z' },
  { _id: ids.approved, status: 'Approved', responseNote: 'Exit exam approved for the unavailable course.', resolvedAt: '2026-11-12T12:00:00Z', submittedAt: '2026-11-12T10:00:00Z' },
  { _id: ids.rejected, status: 'Rejected', responseNote: 'Place the course in the published Winter offering.', resolvedAt: '2026-11-11T12:00:00Z', submittedAt: '2026-11-11T10:00:00Z' }
].map(row => ({ ...row, student: ids.student, requestType: 'ExitExam', reason: 'No valid repeat placement was available.',
  course: { courseCode: 'CSEN999', title: 'Remaining failed course', internalField: 'sensitive' },
  term: { termCode: 'W2027', season: 'Winter', year: 2027 },
  submittedBy: { fullName: 'Requesting Advisor', email: 'advisor@guc.edu.eg', password: 'sensitive' },
  resolvedBy: row.resolvedAt ? { fullName: 'Reviewing Coordinator', role: 'Coordinator', password: 'sensitive' } : null,
  remarks: 'sensitive', graduationPlan: 'sensitive', __v: 7 }));

function chain(value, calls = []) {
  let data = value;
  const query = {
    select(...args) { calls.push(['select', ...args]); return this; },
    populate(...args) { calls.push(['populate', ...args]); return this; },
    sort(...args) { calls.push(['sort', ...args]); return this; },
    skip(n) { if (Array.isArray(data)) data = data.slice(n); return this; },
    limit(n) { if (Array.isArray(data)) data = data.slice(0, n); return this; },
    lean: async () => data,
    then(resolve, reject) { return Promise.resolve(data).then(resolve, reject); }
  };
  return query;
}
async function endpoint(t, changes = {}) {
  const state = { role: 'Student', loggedIn: true, active: true,
    student: { _id: ids.student, user: ids.user, studentType: 'Advising' }, rows: samples(), ...changes };
  const profileQueries = [], requestQueries = [], queryCalls = [], writes = [];
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => chain({ _id: ids.user, role: state.role, accountStatus: state.active ? 'Active' : 'Inactive',
    email: state.role === 'Student' ? 'me@student.guc.edu.eg' : 'staff@guc.edu.eg', inAdvisingSystem: true, authVersion: 0 }));
  t.mock.method(Student, 'findOne', filter => {
    profileQueries.push(filter);
    return chain(state.student && state.student.user === String(filter.user) && state.student.studentType === filter.studentType ? state.student : null);
  });
  const matches = (row, filter) => row.requestType === 'ExitExam' && Object.entries(filter).every(([key, value]) => String(row[key]) === String(value));
  t.mock.method(ExitExamRequest, 'find', filter => {
    requestQueries.push(filter); return chain(state.rows.filter(row => matches(row, filter)), queryCalls);
  });
  t.mock.method(ExitExamRequest, 'findOne', filter => {
    requestQueries.push(filter); return chain(state.rows.find(row => matches(row, filter)) || null, queryCalls);
  });
  for (const method of ['create', 'findOneAndUpdate', 'updateOne', 'deleteOne']) t.mock.method(ExitExamRequest, method, () => {
    writes.push(method); throw new Error('Student views must not write exit-exam records.');
  });
  const server = createApp({ secret: 'student-exit-exam-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, profileQueries, requestQueries, queryCalls, writes, async request(path = '', method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path.startsWith('/exit-exams') ? path : '/my-exit-exams' + path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json(), cacheControl: response.headers.get('Cache-Control') };
  } };
}

test('115: an advising student sees their Pending, Approved and Rejected requests and exact Coordinator responses', async t => {
  const api = await endpoint(t); const result = await api.request();
  assert.equal(result.status, 200); assert.equal(result.cacheControl, 'no-store');
  assert.deepEqual(result.body.requests.map(row => row.status), ['Pending', 'Approved', 'Rejected']);
  assert.equal(result.body.requests[0].responseNote, '');
  assert.equal(result.body.requests[1].responseNote, 'Exit exam approved for the unavailable course.');
  assert.equal(result.body.requests[2].responseNote, 'Place the course in the published Winter offering.');
  assert.deepEqual(api.profileQueries[0], { user: ids.user, studentType: 'Advising' });
  assert.deepEqual(api.requestQueries[0], { student: ids.student });
  assert(api.queryCalls.some(call => call[0] === 'sort' && call[1].submittedAt === -1 && call[1]._id === -1));
  assert.equal(api.writes.length, 0);
});
test('115: lists exclude other students and other request types; private/internal fields are never returned', async t => {
  const api = await endpoint(t); api.state.rows.push({ ...samples()[0], _id: ids.otherRequest, student: ids.otherStudent },
    { ...samples()[0], _id: ids.extraHour, requestType: 'ExtraHour' });
  const result = await api.request(); assert.equal(result.body.requests.length, 3);
  assert.equal(JSON.stringify(result.body).includes('sensitive'), false);
  for (const row of result.body.requests) {
    for (const field of ['student', 'graduationPlan', 'remarks', '__v', 'version', 'terms']) assert.equal(field in row, false);
  }
});
test('115: own details include course, Advisor, Coordinator, response and decision date', async t => {
  const api = await endpoint(t); const result = await api.request('/' + ids.approved);
  assert.equal(result.status, 200); assert.equal(result.body.request.id, ids.approved);
  assert.equal(result.body.request.course.courseCode, 'CSEN999');
  assert.equal(result.body.request.advisor.email, 'advisor@guc.edu.eg');
  assert.equal(result.body.request.coordinator.fullName, 'Reviewing Coordinator');
  assert.equal(result.body.request.resolvedAt, '2026-11-12T12:00:00Z');
  assert.deepEqual(api.requestQueries[0], { _id: ids.approved, student: ids.student });
  assert.equal(JSON.stringify(result.body).includes('sensitive'), false);
});
test('115: another student’s request, a nonexistent request and a non-exam request all return 404', async t => {
  const api = await endpoint(t); api.state.rows.push({ ...samples()[0], _id: ids.otherRequest, student: ids.otherStudent },
    { ...samples()[0], _id: ids.extraHour, requestType: 'ExtraHour' });
  const other = await api.request('/' + ids.otherRequest);
  const missing = await api.request('/' + ids.otherUser);
  assert.equal(other.status, 404); assert.deepEqual(other.body, missing.body);
  assert.equal((await api.request('/' + ids.extraHour)).status, 404);
  assert.equal((await api.request('/invalid')).status, 400);
});
test('115: normal students, missing profiles, staff, inactive accounts and signed-out users are refused', async t => {
  const api = await endpoint(t); api.state.student.studentType = 'Normal'; assert.equal((await api.request()).status, 403);
  api.state.student = null; assert.equal((await api.request()).status, 403);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) { api.state.role = role; assert.equal((await api.request()).status, 403); }
  api.state.role = 'Student'; api.state.active = false; assert.equal((await api.request()).status, 401);
  api.state.active = true; api.state.loggedIn = false; assert.equal((await api.request()).status, 401);
  assert.equal(api.requestQueries.length, 0);
});
test('115: pagination is bounded and users cannot choose a different student through query parameters', async t => {
  const api = await endpoint(t); api.state.rows = Array.from({ length: 26 }, (_, index) => ({ ...samples()[0], _id: String(index + 100).padStart(24, '0') }));
  const first = await api.request('?page=1'); assert.equal(first.body.requests.length, 25); assert.equal(first.body.hasMore, true);
  const second = await api.request('?page=2'); assert.equal(second.body.requests.length, 1); assert.equal(second.body.hasMore, false);
  for (const query of ['?student=' + ids.otherStudent, '?studentId=' + ids.otherStudent, '?user=' + ids.otherUser,
    '?page=0', '?page=-1', '?page[]=1', '?page=100001', '?status=Approved']) assert.equal((await api.request(query)).status, 400);
  assert.equal((await api.request('/' + ids.pending + '?student=' + ids.otherStudent)).status, 400);
});
test('115: deleted related records and an empty request history remain readable', async t => {
  const api = await endpoint(t); Object.assign(api.state.rows[1], { course: null, term: null, submittedBy: null, resolvedBy: null });
  const details = await api.request('/' + ids.approved); assert.equal(details.status, 200);
  assert.equal(details.body.request.status, 'Approved'); assert.equal(details.body.request.course.courseCode, null);
  assert.equal(details.body.request.responseNote, 'Exit exam approved for the unavailable course.');
  api.state.rows = []; const empty = await api.request(); assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { requests: [], page: 1, hasMore: false });
});
test('115: the student page has no write endpoints and existing staff write permissions remain enforced', async t => {
  const api = await endpoint(t);
  for (const [path, method] of [['', 'POST'], ['/' + ids.pending, 'PUT'], ['/' + ids.pending, 'DELETE'], ['/' + ids.pending + '/decision', 'POST']]) {
    assert.equal((await api.request(path, method, { status: 'Approved', responseNote: 'Forged' })).status, 404);
  }
  assert.equal((await api.request('/exit-exams/' + ids.pending + '/decision', 'POST', { status: 'Approved', expectedVersion: 0, responseNote: 'Forged' })).status, 403);
  assert.equal((await api.request('/exit-exams/students/' + ids.student + '/requests', 'POST', { course: ids.pending, reason: 'Forged' })).status, 403);
  assert.equal(api.writes.length, 0);
});
