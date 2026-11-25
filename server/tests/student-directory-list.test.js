const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const createApp = require('../app');

const ids = { user: '333333333333333333333333', advisor: '444444444444444444444444', term: '222222222222222222222222' };
const oid = value => new mongoose.Types.ObjectId(value);
const currentTerm = { _id: oid(ids.term), termCode: 'W2026', year: 2026, season: 'Winter' };

// Mock lookup results: the advisor, current-term schedule and latest swap request.
function row(index, overrides = {}) {
  return {
    _id: oid(String(index).padStart(24, 'a')),
    studentId: `64-${String(10000 + index)}`, studentType: 'Normal', faculty: 'MET', major: 'Computer Science',
    currentSemester: 3, academicStanding: 'Good', lastUpdate: new Date('2026-10-01T10:00:00.000Z'),
    workflowStatus: 'Stale stored value',
    workflowRequests: [],
    user: { _id: oid(String(index).padStart(24, 'b')), fullName: `Student ${index}`, email: `s${index}@student.guc.edu.eg`,
      role: 'Student', accountStatus: 'Active', password: 'secret-hash' },
    ...overrides
  };
}

// Evaluate the aggregation expressions used by studentWorkflowStages so this mock
// observes intermediate fields such as advisingWorkflowStatus just like MongoDB.
function evaluate(expression, doc, variables = {}) {
  if (typeof expression === 'string' && expression.startsWith('$$')) {
    const [name, ...parts] = expression.slice(2).split('.');
    return parts.reduce((value, part) => value?.[part], variables[name]);
  }
  if (typeof expression === 'string' && expression.startsWith('$')) {
    return expression.slice(1).split('.').reduce((value, part) => {
      if (Array.isArray(value)) return value.map(item => item?.[part]);
      return value?.[part];
    }, doc);
  }
  if (expression === null || typeof expression !== 'object' || Array.isArray(expression) || expression instanceof Date) return expression;
  const [[operator, args]] = Object.entries(expression);
  if (operator === '$switch') {
    const branch = args.branches.find(candidate => evaluate(candidate.case, doc, variables));
    return evaluate(branch ? branch.then : args.default, doc, variables);
  }
  if (operator === '$ifNull') {
    const value = evaluate(args[0], doc, variables);
    return value == null ? evaluate(args[1], doc, variables) : value;
  }
  if (operator === '$filter') {
    const input = evaluate(args.input, doc, variables) || [];
    return input.filter(item => evaluate(args.cond, doc, { ...variables, [args.as]: item }));
  }
  const values = Array.isArray(args) ? args.map(arg => evaluate(arg, doc, variables)) : null;
  if (operator === '$not') return !values[0];
  if (operator === '$eq') return values[0] === values[1];
  if (operator === '$in') return Array.isArray(values[1]) && values[1].includes(values[0]);
  if (operator === '$and') return values.every(Boolean);
  if (operator === '$gt') return values[0] > values[1];
  if (operator === '$size') return evaluate(args, doc, variables).length;
  if (operator === '$arrayElemAt') return values[0]?.[values[1]];
  throw new Error('Unsupported operator ' + operator);
}

function evaluatePipeline(rows, pipeline) {
  return rows.map(row => {
    // MongoDB lookup results are arrays; fixtures keep their single selected
    // values as objects for readability, so restore that shape before $set stages.
    let current = { ...row,
      advisor: row.advisor ? [row.advisor] : [],
      schedule: row.schedule ? [row.schedule] : [],
      swap: row.swap ? [row.swap] : []
    };
    for (const stage of pipeline) {
      if (stage.$set) {
        const values = Object.fromEntries(Object.entries(stage.$set)
          .map(([field, expression]) => [field, evaluate(expression, current)]));
        current = { ...current, ...values };
      }
    }
    return current;
  }).filter(current => {
    const statusMatch = pipeline.find(stage => stage.$match?.workflowStatus)?.$match.workflowStatus;
    return !statusMatch || current.workflowStatus === statusMatch;
  }).slice(0, pipeline.filter(stage => stage.$limit).at(-1)?.$limit ?? Infinity);
}

async function endpoint(t, { role = 'Coordinator', loggedIn = true, term = currentTerm, rows = [] } = {}) {
  const pipelines = [];
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: oid(ids.user), fullName: 'Staff Member',
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(StudentProfile, 'distinct', async field => {
    if (field === 'major') return ['Computer Science', 'DMET'];
    if (field === 'academicStanding') return ['Good', 'Probation'];
    if (field === 'currentSemester') return [1, 2, 3];
    if (field === 'blockingStep') return ['Student review'];
    return [];
  });
  t.mock.method(User, 'find', () => ({
    select: () => ({ sort: async () => [{ _id: oid(ids.advisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' }] })
  }));
  t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term }));
  t.mock.method(StudentProfile, 'aggregate', async pipeline => {
    pipelines.push(pipeline);
    const matches = evaluatePipeline(rows, pipeline);
    return pipeline.at(-1).$count === 'total' && matches.length ? [{ total: matches.length }] : matches;
  });

  const app = createApp({ secret: 'student-directory-list-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    pipelines,
    async request(query = '') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/students${query}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

const schedule = (status, updatedAt = '2026-10-05T09:30:00.000Z') => ({ status, updatedAt: new Date(updatedAt) });
const swap = (status, updatedAt = '2026-10-06T08:00:00.000Z') => ({ status, updatedAt: new Date(updatedAt) });

test('REQ 6 lists every required field for normal and advising students', async t => {
  const advisor = { _id: oid(ids.advisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' };
  const api = await endpoint(t, { rows: [
    row(1, { schedule: schedule('Processed') }),
    row(2, { studentType: 'Advising', major: 'DMET', currentSemester: 5, advisor, blockingStep: 'Student review',
      schedule: schedule('ReadyForReview', '2026-10-07T12:00:00.000Z') })
  ] });
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.term, { termCode: 'W2026', year: 2026, season: 'Winter' });
  assert.equal(result.body.nextCursor, null);
  const [normal, advising] = result.body.students;
  assert.deepEqual(normal, {
    _id: String(row(1)._id), studentId: '64-10001', studentType: 'Normal', faculty: 'MET', major: 'Computer Science',
    currentSemester: 3, academicStanding: 'Good', assignedAdvisor: null, workflowStatus: 'ScheduleAssigned',
    blockingStep: null, lastUpdatedAt: '2026-10-05T09:30:00.000Z',
    user: { id: String(row(1).user._id), fullName: 'Student 1', email: 's1@student.guc.edu.eg', role: 'Student', accountStatus: 'Active' }
  });
  assert.equal(advising.studentType, 'Advising');
  assert.equal(advising.major, 'DMET');
  assert.equal(advising.currentSemester, 5);
  assert.deepEqual(advising.assignedAdvisor, { id: ids.advisor, fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' });
  assert.equal(advising.workflowStatus, 'ReadyForReview');
  assert.equal(advising.blockingStep, 'Student review');
  assert.equal(advising.lastUpdatedAt, '2026-10-07T12:00:00.000Z');
  assert.ok(result.body.students.every(student => !('password' in student.user)));
});

test('REQ 6 calculates the status from workflow actions, not the stored profile field', async t => {
  const api = await endpoint(t, { rows: [
    row(1, { schedule: schedule('Processed') }),
    row(2, { schedule: schedule('Processed'), swap: swap('Pending') }),
    row(3, { schedule: schedule('Processed'), swap: swap('Completed') }),
    row(4, { schedule: schedule('Processed'), swap: swap('Withdrawn') }),
    row(5, { schedule: schedule('Processed'), swap: swap('Expired') }),
    row(6, { schedule: schedule('Processed'), swap: swap('Rejected') }),
    row(7, {}),
    row(8, { studentType: 'Advising' }),
    ...['Draft', 'ReadyForReview', 'ChangeRequestPending', 'PendingApproval', 'AwaitingPaymentChoice', 'Deferred',
      'ReadyToProcess', 'Processed', 'Reopened'].map((status, index) => row(9 + index, { studentType: 'Advising', schedule: schedule(status) }))
  ] });
  const result = await api.request();
  assert.deepEqual(result.body.students.map(student => student.workflowStatus), [
    'ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired', 'ScheduleAssigned',
    'Not Started', 'Not Started', 'Draft', 'ReadyForReview', 'ChangeRequestPending', 'PendingApproval',
    'AwaitingPaymentChoice', 'Deferred', 'ReadyToProcess', 'Processed', 'Reopened'
  ]);
  // A swap request update is the latest workflow action for that student.
  assert.equal(result.body.students[1].lastUpdatedAt, '2026-10-06T08:00:00.000Z');
  assert.equal(result.body.students[6].lastUpdatedAt, '2026-10-01T10:00:00.000Z');
});

test('REQ 6 looks up the current-term schedule and swap request for one page only', async t => {
  const api = await endpoint(t, { rows: [row(1)] });
  await api.request();
  const [pipeline] = api.pipelines;
  assert.equal('workflowStatus' in pipeline[0].$match, false);
  const lookups = Object.fromEntries(pipeline.filter(stage => stage.$lookup).map(stage => [stage.$lookup.as, stage.$lookup]));
  for (const name of ['schedule', 'swap']) {
    assert.ok(lookups[name].pipeline[0].$match.$expr.$and.some(condition => String(condition.$eq?.[1]) === ids.term));
  }
  assert.ok(lookups.swap.pipeline[0].$match.$expr.$and.some(condition => condition.$eq?.[1] === 'WholeSwap'));
  const limitAt = pipeline.findIndex(stage => stage.$limit === 21);
  assert.ok(limitAt >= 0 && limitAt < pipeline.findIndex(stage => stage.$lookup?.as === 'schedule'));
});

test('REQ 6 workflow status filter matches the calculated status', async t => {
  const api = await endpoint(t, { rows: [
    row(1, { schedule: schedule('Processed') }), row(2, { schedule: schedule('Processed'), swap: swap('Pending') }), row(3, {})
  ] });
  const result = await api.request('?workflowStatus=SwapRequestOpen');
  assert.deepEqual(result.body.students.map(student => student.studentId), ['64-10002']);
  const [pipeline] = api.pipelines;
  const filterAt = pipeline.findIndex(stage => stage.$match?.workflowStatus);
  assert.ok(filterAt > pipeline.findIndex(stage => stage.$set?.workflowStatus));
});

test('REQ 6 pages through all students without an empty extra page', async t => {
  const twenty = Array.from({ length: 20 }, (_, index) => row(index + 1));
  let result = await (await endpoint(t, { rows: twenty })).request();
  assert.equal(result.body.students.length, 20);
  assert.equal(result.body.nextCursor, null);

  t.mock.restoreAll();
  result = await (await endpoint(t, { rows: [...twenty, row(21)] })).request();
  assert.equal(result.body.students.length, 20);
  assert.equal(result.body.nextCursor, String(row(20)._id));
});

test('directory count applies a derived status before counting all matching pages', async t => {
  const rows = Array.from({ length: 23 }, (_, index) =>
    row(index + 1, { schedule: schedule('Processed'), swap: swap('Pending') }));
  const api = await endpoint(t, { rows: [...rows, row(24)] });
  const result = await api.request(`?countOnly=true&workflowStatus=SwapRequestOpen&search=Student&accountStatus=Active&cursor=${rows[0]._id}`);
  assert.deepEqual(result, { status: 200, body: { total: 23 } });
  const [pipeline] = api.pipelines;
  assert.equal(pipeline[0].$match._id, undefined);
  const userMatch = pipeline.find(stage => stage.$match?.$and).$match.$and;
  assert.deepEqual(userMatch[0], { 'user.accountStatus': 'Active' });
  assert.equal(userMatch[1].$or[0]['user.fullName'].source, 'Student');
  assert.equal(pipeline.some(stage => stage.$limit || stage.$sort), false);
  assert.deepEqual(pipeline.slice(-2), [{ $match: { workflowStatus: 'SwapRequestOpen' } }, { $count: 'total' }]);
  assert.deepEqual((await api.request('?countOnly=true&workflowStatus=Reopened')).body, { total: 0 });
});

test('REQ 6 shows Not Started for everyone when no academic term exists', async t => {
  const api = await endpoint(t, { term: null, rows: [row(1), row(2, { studentType: 'Advising' })] });
  const result = await api.request();
  assert.equal(result.body.term, null);
  assert.deepEqual(result.body.students.map(student => student.workflowStatus), ['Not Started', 'Not Started']);
});

test('REQ 6 list is available to Coordinators and Administrators only', async t => {
  assert.equal((await (await endpoint(t, { role: 'Administrator', rows: [row(1)] })).request()).status, 200);
  for (const role of ['Advisor', 'Student']) {
    t.mock.restoreAll();
    assert.equal((await (await endpoint(t, { role })).request()).status, 403);
  }
  t.mock.restoreAll();
  assert.equal((await (await endpoint(t, { loggedIn: false })).request()).status, 401);
});

test('REQ 8 filters students by all criteria and provides comprehensive filter choices', async t => {
  const advisor = { _id: oid(ids.advisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' };
  const api = await endpoint(t, { rows: [
    row(1, { studentType: 'Normal', major: 'Computer Science', currentSemester: 3, academicStanding: 'Good', schedule: schedule('Processed') }),
    row(2, { studentType: 'Advising', major: 'DMET', currentSemester: 5, academicStanding: 'Probation', advisor, blockingStep: 'Student review', schedule: schedule('ReadyForReview') })
  ] });

  // Test filter-options endpoint
  const optionsRes = await api.request('/filter-options');
  assert.equal(optionsRes.status, 200);
  assert.ok(Array.isArray(optionsRes.body.studentTypes));
  assert.ok(Array.isArray(optionsRes.body.majors));
  assert.ok(Array.isArray(optionsRes.body.semesters));
  assert.ok(Array.isArray(optionsRes.body.standings));
  assert.ok(Array.isArray(optionsRes.body.blockingSteps));
  assert.ok(Array.isArray(optionsRes.body.accountStatuses));
  assert.ok(Array.isArray(optionsRes.body.workflowStatuses));

  // Test filtering with assignedAdvisor, semester, major, standing, blockingStep
  const filterRes = await api.request(`?studentType=Advising&assignedAdvisor=${ids.advisor}&major=DMET&semester=5&standing=Probation&blockingStep=Student+review&workflowStatus=ReadyForReview&accountStatus=Active`);
  assert.equal(filterRes.status, 200);
  const [pipeline] = api.pipelines;
  assert.equal(pipeline[0].$match.studentType, 'Advising');
  assert.equal(String(pipeline[0].$match.assignedAdvisor), ids.advisor);
  assert.equal(pipeline[0].$match.major, 'DMET');
  assert.equal(pipeline[0].$match.currentSemester, 5);
});

