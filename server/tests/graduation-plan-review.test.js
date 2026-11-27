const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Plan = require('../models/GraduationPlan');
const Notification = require('../models/Notification');
const createApp = require('../app');

const ids = Object.fromEntries(['advisor1', 'advisor2', 'coordinator', 'student1', 'student2', 'winter', 'spring', 'p1', 'p2', 'p3', 'draft', 'rejected']
  .map((name, index) => [name, new mongoose.Types.ObjectId((index + 1).toString(16).padStart(24, '0')).toString()]));
const submittedAt = new Date('2026-01-10T10:00:00.000Z');
const simpleChain = value => ({ select() { return this; }, populate() { return this; }, lean: async () => value,
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });

const initialPlans = () => [
  { _id: ids.p1, student: ids.student1, createdBy: ids.advisor1, advisor: ids.advisor1, status: 'Submitted', isPrivateDraft: false,
    submittedAt, __v: 4, terms: [{ term: ids.winter, courses: [{ course: ids.spring, isExitExam: false }] }], decisionHistory: [] },
  { _id: ids.p2, student: ids.student2, createdBy: ids.advisor2, advisor: ids.advisor2, status: 'Submitted', isPrivateDraft: false,
    submittedAt: new Date('2026-02-15T10:00:00.000Z'), __v: 1, terms: [{ term: ids.winter, courses: [] }], decisionHistory: [] },
  { _id: ids.p3, student: ids.student2, createdBy: ids.advisor2, advisor: ids.advisor2, status: 'Accepted', isPrivateDraft: false,
    submittedAt: new Date('2026-03-15T10:00:00.000Z'), __v: 2, terms: [{ term: ids.winter, courses: [] }], decisionHistory: [] },
  { _id: ids.draft, student: ids.student2, createdBy: ids.advisor2, advisor: ids.advisor2, status: 'Draft', isPrivateDraft: true,
    terms: [{ term: ids.winter, courses: [] }], decisionHistory: [] },
  { _id: ids.rejected, student: ids.student2, createdBy: ids.advisor2, advisor: ids.advisor2, status: 'Draft', isPrivateDraft: true,
    submittedAt: new Date('2026-03-01T10:00:00.000Z'), __v: 3, responseNote: 'Please revise the Spring placement.',
    decidedBy: ids.coordinator, decidedAt: new Date('2026-03-02T10:00:00.000Z'),
    decisionHistory: [{ status: 'Rejected', responseNote: 'Please revise the Spring placement.', decidedBy: ids.coordinator,
      decidedAt: new Date('2026-03-02T10:00:00.000Z') }], terms: [{ term: ids.winter, courses: [] }] }
];
const students = [
  { _id: ids.student1, studentId: '64-12345', user: { fullName: 'Student One' } },
  { _id: ids.student2, studentId: '64-67890', user: { fullName: 'Student Two' } }
];
const studentUser = new mongoose.Types.ObjectId().toString();
const users = [
  { _id: ids.advisor1, fullName: 'Mona Advisor', email: 'mona.advisor@guc.edu.eg', role: 'Advisor' },
  { _id: ids.advisor2, fullName: 'Hana Advisor', email: 'hana.advisor@guc.edu.eg', role: 'Advisor' },
  { _id: ids.coordinator, fullName: 'Coordinator One', email: 'coordinator@guc.edu.eg', role: 'Coordinator' }
];

function get(row, path) { return path.split('.').reduce((value, key) => value?.[key], row); }
function matches(row, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return expected.some(branch => matches(row, branch));
    const actual = get(row, key);
    if (expected instanceof RegExp) return expected.test(String(actual || ''));
    if (expected && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
      return Object.entries(expected).every(([operator, value]) => {
        if (operator === '$in') return value.some(item => String(item) === String(actual));
        if (operator === '$ne') return String(actual) !== String(value);
        if (operator === '$exists') return (actual !== undefined) === value;
        if (operator === '$gte') return new Date(actual) >= value;
        if (operator === '$lt') return new Date(actual) < value;
        return false;
      });
    }
    return String(actual) === String(expected);
  });
}

function populated(plan) {
  const student = students.find(row => String(row._id) === String(plan.student));
  const advisor = users.find(row => String(row._id) === String(plan.createdBy));
  return { ...structuredClone(plan), student: student && structuredClone(student), createdBy: advisor && structuredClone(advisor) };
}

function detailPopulated(plan) {
  const result = populated(plan);
  result.terms = (result.terms || []).map(group => ({
    ...group,
    term: String(group.term) === ids.winter
      ? { termCode: 'W2026', season: 'Winter', year: 2026 }
      : group.term,
    courses: (group.courses || []).map(entry => ({
      ...entry,
      course: String(entry.course) === ids.spring
        ? { courseCode: 'CSEN1003', title: 'Software Engineering', credits: 4 }
        : entry.course
    }))
  }));
  return result;
}

async function api(t, { role = 'Coordinator', actor, concurrentDecision = false, loggedIn = true,
  completionTermEnd = new Date('2026-03-01T00:00:00.000Z') } = {}) {
  const state = { role, actor: actor || (role === 'Advisor' ? ids.advisor1 : ids.coordinator), plans: initialPlans(), concurrentDecision, loggedIn };
  const queryLog = [], notices = [];
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? ({ user: state.actor, authVersion: 0 }) : null);
  t.mock.method(User, 'findById', () => simpleChain({ _id: state.actor, role: state.role, accountStatus: 'Active',
    inAdvisingSystem: true, email: state.role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg', authVersion: 0 }));
  t.mock.method(User, 'find', filter => simpleChain(users.filter(row => matches(row, filter))));
  t.mock.method(Student, 'find', filter => simpleChain(students.filter(row => matches(row, filter))));
  t.mock.method(Student, 'findOne', filter => {
    assert.equal(filter.studentType, 'Advising');
    return { ...simpleChain(filter._id === ids.student1 ? { user: studentUser } : null),
      session(value) { assert.equal(value, session); return this; } };
  });
  t.mock.method(Notification, 'create', async (rows, options) => {
    assert.equal(options.session, session); notices.push(...rows); return rows;
  });
  t.mock.method(Plan, 'find', filter => {
    queryLog.push(filter);
    const rows = state.plans.filter(row => matches(row, filter)).sort((a, b) => b.submittedAt - a.submittedAt || String(b._id).localeCompare(String(a._id)));
    let start = 0, count = rows.length;
    const query = { populate() { return this; }, sort() { return this; }, skip(value) { start = value; return this; },
      limit(value) { count = value; return this; }, lean: async () => rows.slice(start, start + count).map(populated) };
    return query;
  });
  t.mock.method(Plan, 'findOne', filter => {
    let includeReadablePlanDetails = false;
    return {
      populate(path) {
        if (path === 'terms.term' || path?.path === 'terms.term' || path === 'terms.courses.course' || path?.path === 'terms.courses.course') {
          includeReadablePlanDetails = true;
        }
        return this;
      },
      lean: async () => {
        const row = state.plans.find(candidate => matches(candidate, filter)) || null;
        return row && includeReadablePlanDetails ? detailPopulated(row) : row && structuredClone(row);
      }
    };
  });
  t.mock.method(Plan, 'findOneAndUpdate', (filter, update) => {
    const row = state.plans.find(candidate => matches(candidate, filter));
    if (!row || state.concurrentDecision) return simpleChain(null);
    Object.assign(row, update.$set);
    row.decisionHistory = [...(row.decisionHistory || []), structuredClone(update.$push.decisionHistory)];
    row.__v = (row.__v || 0) + update.$inc.__v;
    return simpleChain(structuredClone(row));
  });
  t.mock.method(AcademicTerm, 'find', () => simpleChain([{ _id: ids.winter, termEnd: completionTermEnd }]));
  const server = createApp({ secret: 'graduation-review-test-secret-with-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, queryLog, notices, async request(path, method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  } };
}

const endpoint = '/submitted-graduation-plans';
const decisionBody = (status, extra = {}) => ({ status, responseNote: 'Reviewed against the remaining requirements.', expectedVersion: 4, ...extra });

test('110: Advisor sees only submitted plans they created; Coordinator sees submitted records but never private drafts', async t => {
  const service = await api(t);
  service.state.role = 'Advisor'; service.state.actor = ids.advisor1;
  const advisorList = await service.request(endpoint);
  assert.equal(advisorList.status, 200); assert.deepEqual(advisorList.body.plans.map(plan => plan.id), [ids.p1]);
  assert.equal(advisorList.body.plans[0].student.studentId, '64-12345');
  assert.equal(advisorList.body.plans[0].advisor.email, 'mona.advisor@guc.edu.eg');
  assert.equal(advisorList.body.plans[0].status, 'Submitted'); assert.equal(new Date(advisorList.body.plans[0].submittedAt).toISOString(), submittedAt.toISOString());
  assert.equal((await service.request(`${endpoint}/${ids.p2}`)).status, 404);

  service.state.role = 'Coordinator'; service.state.actor = ids.coordinator;
  const list = await service.request(endpoint);
  assert.equal(list.status, 200); assert.deepEqual(new Set(list.body.plans.map(plan => plan.id)), new Set([ids.p1, ids.p2, ids.p3]));
  assert(!list.body.plans.some(plan => [ids.draft, ids.rejected].includes(plan.id)));
  assert.equal((await service.request(`${endpoint}/${ids.draft}`)).status, 404);
  assert.equal((await service.request(`${endpoint}/${ids.rejected}`)).status, 404);

  const detail = await service.request(`${endpoint}/${ids.p1}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.body.plan.terms, [{
    term: { termCode: 'W2026', season: 'Winter', year: 2026 },
    courses: [{ course: { courseCode: 'CSEN1003', title: 'Software Engineering', credits: 4 }, isExitExam: false }]
  }]);
});

test('111/112: Coordinator filters by status, Advisor and inclusive submission date and combines literal search', async t => {
  const service = await api(t);
  const filtered = await service.request(`${endpoint}?status=Submitted&advisor=${ids.advisor2}&from=2026-02-15&through=2026-02-15`);
  assert.equal(filtered.status, 200); assert.deepEqual(filtered.body.plans.map(plan => plan.id), [ids.p2]);
  for (const search of ['64-12345', 'Mona Advisor', 'MONA.ADVISOR@GUC.EDU.EG']) {
    const result = await service.request(`${endpoint}?status=Submitted&from=2026-01-10&through=2026-01-10&search=${encodeURIComponent(search)}`);
    assert.equal(result.status, 200, search); assert.deepEqual(result.body.plans.map(plan => plan.id), [ids.p1], search);
  }
  const noMatch = await service.request(`${endpoint}?status=Accepted&search=Mona`);
  assert.deepEqual(noMatch.body.plans, []);
  for (const query of ['?status=Draft', '?status=Rejected', '?from=2026-02-20&through=2026-02-10', '?from=2026-02-30', '?advisor=nope', `?search=${'x'.repeat(101)}`, '?page=0', '?unused=x']) {
    assert.equal((await service.request(endpoint + query)).status, 400, query);
  }
});

test('113: Coordinator accepts only submitted plans with an in-year schedule and records the decision', async t => {
  const service = await api(t);
  const result = await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Accepted'));
  assert.equal(result.status, 200); assert.equal(result.body.plan.status, 'Accepted');
  assert.equal(result.body.decision.status, 'Accepted'); assert.equal(result.body.decision.responseNote, 'Reviewed against the remaining requirements.');
  assert.equal(result.body.decision.decidedBy, ids.coordinator); assert.equal(result.body.decision.history.length, 1);
  assert.equal(service.state.plans.find(plan => plan._id === ids.p1).isPrivateDraft, false);
  assert.equal((await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Rejected'))).status, 409);
  assert.deepEqual(service.notices.map(notice => notice.recipient), [studentUser]);
  assert.equal(service.notices[0].title, 'Graduation plan accepted');
});

test('113: Coordinator cannot accept a plan scheduled to finish more than one year after submission', async t => {
  const service = await api(t, { completionTermEnd: new Date('2027-01-11T00:00:00.000Z') });
  const result = await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Accepted'));
  assert.equal(result.status, 409);
  assert.match(result.body.message, /within one year of submission/);
  const plan = service.state.plans.find(row => row._id === ids.p1);
  assert.equal(plan.status, 'Submitted');
  assert.equal(plan.isPrivateDraft, false);
  assert.equal(plan.decisionHistory.length, 0);
});

test('113: Coordinator rejection returns a creator-private Draft and retains decision history on resubmission', async t => {
  const service = await api(t);
  const result = await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Rejected'));
  assert.equal(result.status, 200); assert.equal(result.body.plan.status, 'Draft');
  assert.equal(service.state.plans[0].isPrivateDraft, true);
  assert.equal(service.state.plans[0].responseNote, 'Reviewed against the remaining requirements.');
  assert.equal(service.state.plans[0].decidedBy, ids.coordinator); assert(service.state.plans[0].decidedAt);
  assert.equal(service.state.plans[0].decisionHistory[0].status, 'Rejected');
  assert.equal(service.notices[0].title, 'Graduation plan rejected');
  assert.equal((await service.request(endpoint)).body.plans.some(plan => plan.id === ids.p1), false);
  const foreignAdvisor = await api(t, { role: 'Advisor', actor: ids.advisor2 });
  assert.equal((await foreignAdvisor.request(endpoint)).body.plans.some(plan => plan.id === ids.p1), false);
  assert.equal((await service.request(`${endpoint}/${ids.p1}`)).status, 404);
});

test('113: decisions validate role, ID, body, note, state, version, and conflicting writes', async t => {
  const service = await api(t);
  for (const role of ['Advisor', 'Student', 'Administrator']) {
    service.state.role = role;
    assert.equal((await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Accepted'))).status, 403);
  }
  service.state.role = 'Coordinator';
  for (const [path, body, expectedStatus] of [
    [`${endpoint}/bad/decision`, decisionBody('Accepted'), 400],
    [`${endpoint}/${ids.p1}/decision`, decisionBody('Draft'), 400],
    [`${endpoint}/${ids.p1}/decision`, decisionBody('Accepted', { responseNote: '  ' }), 400],
    [`${endpoint}/${ids.p1}/decision`, decisionBody('Accepted', { responseNote: 'x'.repeat(2001) }), 400],
    [`${endpoint}/${ids.p1}/decision`, decisionBody('Accepted', { expectedVersion: 3 }), 409],
    [`${endpoint}/${ids.p1}/decision`, { ...decisionBody('Accepted'), extra: true }, 400]
  ]) assert.equal((await service.request(path, 'POST', body)).status, expectedStatus, path);
  assert.equal((await service.request(`${endpoint}/${ids.draft}/decision`, 'POST', decisionBody('Rejected', { expectedVersion: 0 }))).status, 409);
  service.state.concurrentDecision = true;
  assert.equal((await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Rejected'))).status, 409);
});

test('110–113: administrators and unauthenticated users cannot access submitted-plan APIs', async t => {
  const service = await api(t, { role: 'Administrator' });
  assert.equal((await service.request(endpoint)).status, 403);
  service.state.role = 'Student'; service.state.actor = ids.student1;
  assert.equal((await service.request(endpoint)).status, 403);
  assert.equal((await service.request(`${endpoint}/${ids.p1}`)).status, 403);
  assert.equal((await service.request(`${endpoint}/${ids.p1}/decision`, 'POST', decisionBody('Accepted'))).status, 403);
  assert.equal((await service.request(`/graduation-plans/students/${ids.student1}/plans/${ids.p1}`)).status, 403);
  service.state.role = 'Administrator'; service.state.actor = ids.coordinator;
  service.state.loggedIn = false;
  assert.equal((await service.request(endpoint)).status, 401);
});
