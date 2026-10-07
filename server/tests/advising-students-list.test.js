const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const createApp = require('../app');

const ids = {
  user: '333333333333333333333333',
  otherAdvisor: '444444444444444444444444',
  term: '222222222222222222222222'
};
const oid = value => new mongoose.Types.ObjectId(value);

function row(index, overrides = {}) {
  return {
    _id: oid(String(index).padStart(24, 'a')),
    studentId: `64-${String(10000 + index)}`,
    user: { _id: oid(String(index).padStart(24, 'b')), fullName: `Student ${index}`, email: `s${index}@student.guc.edu.eg` },
    lastUpdate: new Date('2026-10-01T10:00:00.000Z'),
    ...overrides
  };
}

async function endpoint(t, { role = 'Advisor', loggedIn = true, term = { _id: oid(ids.term), termCode: 'W2026', year: 2026, season: 'Winter' }, rows = [] } = {}) {
  const pipelines = [];
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: oid(ids.user), fullName: 'Dr. Sarah Smith',
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term }));
  t.mock.method(StudentProfile, 'aggregate', async pipeline => { pipelines.push(pipeline); return rows; });

  const app = createApp({ secret: 'advising-students-list-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    pipelines,
    async request(query = '') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/advising-students${query}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('advisor sees every advising student, including those assigned to other advisors', async t => {
  const rows = [
    row(1, { advisor: { _id: oid(ids.user), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' },
      schedule: { status: 'ReadyForReview', updatedAt: new Date('2026-10-05T09:30:00.000Z') }, blockingStep: 'Student review' }),
    row(2, { advisor: { _id: oid(ids.otherAdvisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' } }),
    row(3)
  ];
  const api = await endpoint(t, { rows });
  const result = await api.request();

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.term, { termCode: 'W2026', year: 2026, season: 'Winter' });
  assert.equal(result.body.students.length, 3);
  assert.equal(result.body.nextCursor, null);

  const match = api.pipelines[0][0].$match;
  assert.deepEqual(match, { studentType: 'Advising' }, 'list must not be restricted to the logged-in advisor');

  const [own, other, unassigned] = result.body.students;
  assert.deepEqual(own, {
    id: String(rows[0]._id), studentId: '64-10001', fullName: 'Student 1', email: 's1@student.guc.edu.eg',
    assignedAdvisor: { id: ids.user, fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' },
    workflowStatus: 'ReadyForReview', blockingStep: 'Student review', lastUpdatedAt: '2026-10-05T09:30:00.000Z'
  });
  assert.equal(other.assignedAdvisor.fullName, 'Hassan Ali');
  assert.equal(other.workflowStatus, 'Not Started');
  assert.equal(other.blockingStep, null);
  assert.equal(other.lastUpdatedAt, '2026-10-01T10:00:00.000Z');
  assert.equal(unassigned.assignedAdvisor, null);
});

test('workflow status is read from the current-term schedule', async t => {
  const api = await endpoint(t);
  await api.request();
  const scheduleLookup = api.pipelines[0].find(stage => stage.$lookup?.from === 'schedules').$lookup;
  assert.deepEqual(scheduleLookup.pipeline[0].$match.$expr.$and[1], { $eq: ['$term', oid(ids.term)] });
});

test('the list is paginated by student ID', async t => {
  const rows = Array.from({ length: 26 }, (_, index) => row(index + 1));
  const api = await endpoint(t, { rows });
  const first = await api.request();
  assert.equal(first.status, 200);
  assert.equal(first.body.students.length, 25);
  assert.equal(first.body.nextCursor, '64-10025');

  await api.request('?cursor=64-10025');
  assert.deepEqual(api.pipelines[1][0].$match, { studentType: 'Advising', studentId: { $gt: '64-10025' } });
});

test('an empty list is returned when there are no advising students', async t => {
  const api = await endpoint(t);
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.students, []);
  assert.equal(result.body.nextCursor, null);
});

test('without a current term every workflow is not started', async t => {
  const api = await endpoint(t, { term: null, rows: [row(1, { lastUpdate: undefined })] });
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.equal(result.body.term, null);
  assert.equal(result.body.students[0].workflowStatus, 'Not Started');
  assert.equal(result.body.students[0].lastUpdatedAt, null);
});

for (const query of ['?cursor=abc', '?cursor=64-1234', '?search=x', '?cursor=64-10001&cursor=64-10002']) {
  test(`invalid list query is rejected: ${query}`, async t => {
    const api = await endpoint(t);
    const result = await api.request(query);
    assert.equal(result.status, 400);
    assert.equal(api.pipelines.length, 0);
  });
}

for (const role of ['Coordinator', 'Administrator', 'Student']) {
  test(`${role.toLowerCase()} cannot view the advisor advising-student list`, async t => {
    const api = await endpoint(t, { role });
    const result = await api.request();
    assert.equal(result.status, 403);
  });
}

test('anonymous users cannot view advising students', async t => {
  const api = await endpoint(t, { loggedIn: false });
  const result = await api.request();
  assert.equal(result.status, 401);
});
