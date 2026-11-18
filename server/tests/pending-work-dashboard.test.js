const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const { Request, WholeSwapRequest } = require('../models/Request');
const createApp = require('../app');

const ids = {
  coordinator: '111111111111111111111111', advisor: '222222222222222222222222',
  normal: '333333333333333333333333', advising: '444444444444444444444444',
  pendingSwap: '555555555555555555555555', completedSwap: '666666666666666666666666',
  expiredSwap: '777777777777777777777777', removal: '888888888888888888888888', extra: '999999999999999999999999',
  withdrawnSwap: 'aaaaaaaaaaaaaaaaaaaaaaaa'
};
const oid = value => new mongoose.Types.ObjectId(value);
const term = { _id: oid(ids.coordinator), termCode: 'W2026', season: 'Winter', year: 2026,
  swapDeadline: new Date('2027-01-01T00:00:00Z') };
const chain = (rows, onPopulate = () => {}) => ({ populate(...args) { onPopulate(...args); return this; }, sort() { return this; }, lean: async () => rows });

function sampleRows() {
  return [
    { _id: oid(ids.normal), studentId: '61-10000', studentType: 'Normal', blockingStep: null,
      lastUpdate: new Date('2026-10-01'), workflowStatus: 'SwapRequestOpen', user: { fullName: 'Nour Mohamed', email: 'nour@student.guc.edu.eg' },
      advisor: { _id: oid(ids.advisor), fullName: 'Sarah Smith', email: 'sarah.smith@guc.edu.eg' }, schedule: null, swap: null },
    { _id: oid(ids.advising), studentId: '64-10003', studentType: 'Advising', blockingStep: 'Student review',
      lastUpdate: new Date('2026-10-02'), workflowStatus: 'ReadyForReview', user: { fullName: 'Layla Ahmed', email: 'layla@student.guc.edu.eg' },
      advisor: { _id: oid(ids.advisor), fullName: 'Sarah Smith', email: 'sarah.smith@guc.edu.eg' }, schedule: null, swap: null }
  ];
}

async function endpoint(t, { role = 'Coordinator', loggedIn = true, includeData = true } = {}) {
  const captured = { pipeline: null, wholeSwapFilter: null, wholeSwapPopulatePaths: [], advisingRequestFilter: null };
  const identity = { role, loggedIn };
  t.mock.method(AuthSession, 'findOne', async () => identity.loggedIn ? { user: ids.coordinator, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: oid(ids.coordinator), fullName: 'Coordinator',
    email: identity.role === 'Student' ? 'student@student.guc.edu.eg' : identity.role.toLowerCase() + '@guc.edu.eg', role: identity.role,
    accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0 }) }));
  if (includeData) {
    t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term }));
    t.mock.method(StudentProfile, 'aggregate', async pipeline => { captured.pipeline = pipeline; return sampleRows(); });
    t.mock.method(WholeSwapRequest, 'find', filter => {
      captured.wholeSwapFilter = filter;
      return chain([
        { _id: oid(ids.pendingSwap), student: oid(ids.normal), requestType: 'WholeSwap', status: 'Pending',
          currentGroup: 'Group 1', desiredGroups: ['Group 2'], submittedAt: new Date('2026-10-03'), term },
        { _id: oid(ids.completedSwap), student: oid(ids.normal), requestType: 'WholeSwap', status: 'Completed',
          submittedAt: new Date('2026-09-03'), term },
        { _id: oid(ids.expiredSwap), student: oid(ids.normal), requestType: 'WholeSwap', status: 'Pending',
          submittedAt: new Date('2026-08-03'), term: { ...term, swapDeadline: new Date('2026-08-01') } },
        { _id: oid(ids.withdrawnSwap), student: oid(ids.normal), requestType: 'WholeSwap', status: 'Withdrawn',
          submittedAt: new Date('2026-08-02'), term }
      ], (...args) => captured.wholeSwapPopulatePaths.push(args));
    });
    t.mock.method(Request, 'find', filter => {
      captured.advisingRequestFilter = filter;
      return chain([
        { _id: oid(ids.removal), student: oid(ids.advising), requestType: 'MandatoryRemoval', status: 'Pending',
          course: { courseCode: 'CSEN1003', title: 'Compiler' }, submittedAt: new Date('2026-10-04'), term },
        { _id: oid(ids.extra), student: oid(ids.advising), requestType: 'ExtraHour', status: 'Approved', settlementStatus: 'Pending',
          items: [{ course: { courseCode: 'CSEN502', title: 'Theory of Computation' }, hours: 2 }], submittedAt: new Date('2026-10-05'), term }
      ]);
    });
  }
  const app = createApp({ secret: 'pending-work-dashboard-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { captured, setIdentity(role, isLoggedIn = true) { identity.role = role; identity.loggedIn = isLoggedIn; }, async request() {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/pending-work-dashboard`, {
      headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
    });
    return { status: response.status, body: await response.json() };
  } };
}

test('Coordinator dashboard reports all students, derived workflow details and grouped actionable requests', async t => {
  const api = await endpoint(t);
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.term, { termCode: 'W2026', season: 'Winter', year: 2026 });
  assert.deepEqual(result.body.totals, { students: 2, requests: 4 });
  assert.equal(result.body.totals.students,
    result.body.studentGroups.reduce((total, group) => total + group.students.length, 0));
  assert.equal(result.body.totals.requests,
    result.body.requestGroups.reduce((total, group) => total + group.requests.length, 0));
  assert.deepEqual(result.body.studentGroups.map(group => [group.studentType, group.advisor.fullName]), [
    ['Advising', 'Sarah Smith'], ['Normal', 'Sarah Smith']
  ]);
  const advising = result.body.studentGroups.find(group => group.studentType === 'Advising').students[0];
  assert.equal(advising.workflowStatus, 'ReadyForReview');
  assert.equal(advising.blockingStep, 'Student review');
  assert.ok(api.captured.pipeline.some(stage => stage.$set?.advisingWorkflowStatus));
  assert.equal(api.captured.wholeSwapFilter.student.$in.length, 1);
  assert.deepEqual(api.captured.wholeSwapPopulatePaths.map(([path]) => path), ['term']);
  assert.deepEqual(api.captured.advisingRequestFilter.$or, [
    { status: 'Pending' }, { requestType: 'ExtraHour', status: { $in: ['Approved', 'AwaitingPayment'] } }
  ]);
  const swaps = result.body.requestGroups.find(group => group.requestType === 'WholeSwap').requests;
  assert.deepEqual(swaps.map(entry => entry.request.status), ['Open', 'Completed']);
  assert.deepEqual([swaps[0].request.currentGroup, swaps[0].request.desiredGroups], ['Group 1', ['Group 2']]);
  assert.ok(result.body.requestGroups.some(group => group.requestType === 'MandatoryRemoval'));
  assert.ok(result.body.requestGroups.some(group => group.requestType === 'ExtraHour'));
});

test('only Coordinators can open the pending-work dashboard', async t => {
  const coordinatorApi = await endpoint(t);
  assert.equal((await coordinatorApi.request()).status, 200);
  for (const role of ['Advisor', 'Administrator', 'Student']) {
    coordinatorApi.setIdentity(role);
    assert.equal((await coordinatorApi.request()).status, 403, `${role} must be denied`);
  }
  coordinatorApi.setIdentity('Coordinator', false);
  assert.equal((await coordinatorApi.request()).status, 401);
});
