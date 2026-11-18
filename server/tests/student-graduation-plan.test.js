const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const Plan = require('../models/GraduationPlan');
const createApp = require('../app');

const ids = {
  user: new mongoose.Types.ObjectId().toString(),
  otherUser: new mongoose.Types.ObjectId().toString(),
  student: new mongoose.Types.ObjectId().toString(),
  plan: new mongoose.Types.ObjectId().toString(),
  otherPlan: new mongoose.Types.ObjectId().toString()
};
const acceptedPlan = () => ({
  _id: ids.plan, student: ids.student, status: 'Accepted', isPrivateDraft: false,
  advisor: { fullName: 'Plan Advisor', email: 'plan.advisor@guc.edu.eg' },
  submittedAt: new Date('2026-10-01T10:00:00Z'), decidedAt: new Date('2026-10-04T11:00:00Z'),
  decidedBy: ids.otherUser, createdBy: ids.otherUser,
  responseNote: 'Coordinator-only note', decisionHistory: [{ responseNote: 'Coordinator-only note' }],
  terms: [{ term: { termCode: 'S2027', season: 'Spring', year: 2027,
    termStart: new Date('2027-02-01T00:00:00Z'), termEnd: new Date('2027-06-10T00:00:00Z') },
  courses: [{ course: { courseCode: 'CSEN1003', title: 'Compiler', credits: 4, internalField: 'private' }, isExitExam: false }] }]
});

function chain(value, calls = []) {
  return {
    select(...args) { calls.push(['select', ...args]); return this; },
    populate(...args) { calls.push(['populate', ...args]); return this; },
    sort(...args) { calls.push(['sort', ...args]); return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

async function endpoint(t, changes = {}) {
  const state = {
    role: 'Student', loggedIn: true, active: true,
    student: { _id: ids.student, studentId: '64-12345', studentType: 'Advising', major: 'Computer Science', currentSemester: 10,
      user: { fullName: 'Student One', email: 'student.one@student.guc.edu.eg' } },
    plan: acceptedPlan(), ...changes
  };
  const studentQueries = [], planQueries = [], queryCalls = [], writes = [];
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => chain({ _id: ids.user, role: state.role,
    accountStatus: state.active ? 'Active' : 'Inactive',
    email: state.role === 'Student' ? 'student.one@student.guc.edu.eg' : 'staff@guc.edu.eg',
    inAdvisingSystem: true, authVersion: 0 }));
  t.mock.method(Student, 'findOne', filter => {
    studentQueries.push(filter);
    return chain(state.student);
  });
  t.mock.method(Plan, 'findOne', filter => {
    planQueries.push(filter);
    const row = state.plan && state.plan.status === filter.status && state.plan.isPrivateDraft !== true &&
      String(state.plan.student) === String(filter.student) ? state.plan : null;
    return chain(row, queryCalls);
  });
  for (const method of ['create', 'findOneAndUpdate', 'updateOne', 'deleteOne']) t.mock.method(Plan, method, () => {
    writes.push(method); throw new Error('The personal graduation-plan view must never write plans.');
  });

  const server = createApp({ secret: 'student-graduation-plan-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, studentQueries, planQueries, queryCalls, writes, async request(path = '', method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/my-graduation-plan${path}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: response.status === 204 ? null : await response.json(), cacheControl: response.headers.get('Cache-Control') };
  } };
}

test('114: student sees only their own accepted plan with student, term and course details', async t => {
  const api = await endpoint(t); const result = await api.request();
  assert.equal(result.status, 200); assert.equal(result.cacheControl, 'no-store');
  assert.equal(result.body.plan.status, 'Accepted');
  assert.deepEqual(result.body.plan.student, { studentId: '64-12345', fullName: 'Student One', email: 'student.one@student.guc.edu.eg', major: 'Computer Science', currentSemester: 10 });
  assert.deepEqual(result.body.plan.advisor, { fullName: 'Plan Advisor', email: 'plan.advisor@guc.edu.eg' });
  assert.equal(result.body.plan.terms[0].term.termCode, 'S2027');
  assert.deepEqual(result.body.plan.terms[0].courses[0], { course: { courseCode: 'CSEN1003', title: 'Compiler', credits: 4 }, isExitExam: false });
  assert.deepEqual(api.studentQueries[0], { user: ids.user });
  assert.deepEqual(api.planQueries[0], { student: ids.student, status: 'Accepted', isPrivateDraft: { $ne: true } });
  assert(api.queryCalls.some(call => call[0] === 'sort' && call[1].decidedAt === -1));
  assert.equal(JSON.stringify(result.body).includes('Coordinator-only note'), false);
  assert.equal(JSON.stringify(result.body).includes('private'), false);
  assert.deepEqual(api.writes, []);
});

test('114: another student ID cannot be supplied or used to fetch a different plan', async t => {
  const api = await endpoint(t);
  assert.equal((await api.request('?studentId=' + ids.otherUser)).status, 400);
  assert.equal((await api.request('/' + ids.otherPlan)).status, 404);
  assert.equal(api.planQueries.length, 0);
});

test('114: submitted, rejected and private draft plans are not returned', async t => {
  const api = await endpoint(t);
  for (const state of [
    { status: 'Submitted', isPrivateDraft: false },
    { status: 'Draft', isPrivateDraft: true },
    { status: 'Rejected', isPrivateDraft: false }
  ]) {
    api.state.plan = { ...acceptedPlan(), ...state };
    assert.deepEqual((await api.request()).body, { plan: null });
  }
});

test('114: a student without an accepted plan receives an empty response', async t => {
  const api = await endpoint(t, { plan: null });
  assert.deepEqual((await api.request()).body, { plan: null });
});

test('114: only an authenticated Advising Student with a profile may access the personal endpoint', async t => {
  const api = await endpoint(t);
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    api.state.role = role;
    assert.equal((await api.request()).status, 403);
  }
  api.state.role = 'Student'; api.state.student = null;
  assert.equal((await api.request()).status, 409);
  assert.equal(api.planQueries.length, 0);

  api.state.student = { ...acceptedPlan(), studentType: 'Normal' };
  assert.equal((await api.request()).status, 403);
  assert.equal(api.planQueries.length, 0);
});

test('114: endpoint is read-only and unauthenticated users are refused', async t => {
  const api = await endpoint(t);
  assert.equal((await api.request('', 'POST', { status: 'Submitted' })).status, 404);
  assert.equal((await api.request('/' + ids.plan, 'DELETE')).status, 404);
  assert.deepEqual(api.writes, []);
  api.state.loggedIn = false;
  assert.equal((await api.request()).status, 401);
});
