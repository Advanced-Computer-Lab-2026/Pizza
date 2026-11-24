const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Plan = require('../models/GraduationPlan');
const { ExitExamRequest } = require('../models/Request');
const History = require('../models/RequestHistory');
const creation = require('../services/graduationPlanCreation');
const { eligibility } = require('../services/exitExamEligibility');
const drafts = require('../services/graduationPlanDrafts');
const notifications = require('../services/notificationService');
const createApp = require('../app');
const { id } = require('../services/advisingRules');

const ids = Object.fromEntries(['user', 'other', 'student', 'plan', 'request', 'winter', 'spring', 'summer', 'a', 'b', 'c', 'load', 'studentUser']
  .map((name, index) => [name, (index + 1).toString(16).repeat(24)]));
const selection = () => ['winter', 'spring', 'summer'].map((key, index) => ({ term: ids[key], courses: [{ course: ids[['a', 'b', 'c'][index]], isExitExam: false }] }));
const samplePlan = () => ({ _id: ids.plan, student: ids.student, createdBy: ids.user, advisor: ids.user, status: 'Draft', isPrivateDraft: true, __v: 0, terms: selection() });
const pending = () => ({ _id: ids.request, student: ids.student, course: ids.c, term: ids.winter, submittedBy: ids.user, advisor: ids.user,
  requestType: 'ExitExam', status: 'Pending', reason: 'No published Summer offering.', __v: 0 });
function context() {
  const day = n => new Date(Date.now() + n * 86400000);
  const terms = ['winter', 'spring', 'summer'].map((key, index) => ({ _id: ids[key], termCode: key, season: ['Winter', 'Spring', 'Summer'][index],
    termStart: day(10 + index * 100), termEnd: day(90 + index * 100) }));
  const catalogue = ['a', 'b', 'c'].map((key, index) => ({ _id: ids[key], courseCode: key.toUpperCase(), title: key, credits: 4,
    major: 'MET', offeringSeason: terms[index].season, prerequisites: index ? [ids[['a', 'b'][index - 1]]] : [] }));
  return creation.buildContext({ student: { _id: ids.student, user: { _id: ids.studentUser, fullName: 'Advising Student' },
    studentId: '64-12345', studentType: 'Advising', major: 'CS', faculty: 'MET', currentSemester: 8 },
    history: { cumulativeGPA: 2, records: [{ course: ids.c, resultStatus: 'Failed' }] }, catalogue, terms, requests: [],
    offerings: catalogue.map((course, index) => ({ course: course._id, term: terms[index]._id, isPublished: true })) });
}

test('108: a valid repeat blocks an exit exam; a missing or unpublished offering establishes no placement', () => {
  const ctx = context(); assert.equal(eligibility(ctx).eligible, false);
  ctx.offerings[2].isPublished = false; assert.equal(eligibility(ctx).eligible, true);
  ctx.offerings.pop(); assert.equal(eligibility(ctx).course.id, ids.c);
});
test('108: exactly one remaining failed course is required; zero, multiple or unattended-only courses do not qualify', () => {
  const ctx = context(); ctx.offerings.pop();
  for (const failed of [[], [ids.a, ids.c], [ids.other]]) { ctx.rules.failed = failed; assert.equal(eligibility(ctx).eligible, false); }
});
test('108: missing planning terms and invalid catalogue metadata do not authorize an exception', () => {
  const ctx = context(); ctx.terms.pop(); assert.equal(eligibility(ctx).eligible, false);
  const invalid = context(); invalid.catalogue[2].credits = null; assert.equal(eligibility(invalid).eligible, false);
  invalid.catalogue[2].credits = 4; invalid.catalogue[0].prerequisites = [ids.c]; assert.equal(eligibility(invalid).eligible, false);
  invalid.catalogue[0].prerequisites = [ids.other]; assert.equal(eligibility(invalid).eligible, false);
});
test('108: unmet prerequisite order or a jointly excessive prerequisite load makes repeating infeasible', () => {
  const ctx = context(); ctx.terms[0].termEnd = ctx.terms[2].termEnd;
  assert.equal(eligibility(ctx).eligible, true);
  const loaded = context(); loaded.catalogue[1].credits = 20;
  const second = { ...loaded.catalogue[0], _id: ids.load, courseCode: 'LOAD', credits: 20, offeringSeason: 'Spring', prerequisites: [] };
  loaded.catalogue.push(second); loaded.remaining.push(second); loaded.offerings.push({ course: ids.load, term: ids.spring, isPublished: true });
  loaded.catalogue[2].prerequisites = [ids.b, ids.load];
  const check = eligibility(loaded); assert.equal(check.eligible, true); assert.match(check.checks.join(' '), /40 hours/);
});
test('108: separately approved hours, their term/course conditions and probation affect repeat feasibility', () => {
  const ctx = context(); ctx.catalogue[2].credits = 26;
  assert.equal(eligibility(ctx).eligible, true);
  ctx.requests = [{ requestType: 'ExtraHour', term: ids.summer, status: 'Approved', additionalHours: 2, items: [{ course: ids.c }] }];
  assert.equal(eligibility(ctx).eligible, false);
  ctx.rules.probation = true; ctx.rules.allowed = 18; assert.equal(eligibility(ctx).eligible, true);
});
test('108: a valid saved draft may fill the available term; invalid fabricated placements cannot do so', () => {
  const ctx = context(); const load = { _id: ids.load, courseCode: 'LOAD', title: 'Load', credits: 24, major: 'MET', offeringSeason: 'Summer', prerequisites: [] };
  ctx.catalogue.push(load); ctx.remaining.push(load); ctx.offerings.push({ course: ids.load, term: ids.summer, isPublished: true });
  const plan = samplePlan(); plan.terms[2].courses = [{ course: ids.load }];
  assert.equal(eligibility(ctx, plan).eligible, true);
  plan.terms[2].courses[0].course = ids.other; assert.equal(eligibility(ctx, plan).eligible, false);
});

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => value && typeof value === 'object' && '$exists' in value
    ? (row[key] !== undefined) === value.$exists : id(row[key]) === id(value));
}
function chain(value, transform = value => value) {
  let data = value;
  return { session() { return this; }, select() { return this; }, sort() { return this; }, populate() { return this; },
    skip(n) { if (Array.isArray(data)) data = data.slice(n); return this; },
    limit(n) { if (Array.isArray(data)) data = data.slice(0, n); return this; },
    lean: async () => transform(data), then(resolve, reject) { return Promise.resolve(data).then(resolve, reject); } };
}
async function endpoint(t, changes = {}) {
  const state = { ctx: context(), plans: [], role: 'Advisor', actor: ids.user, loggedIn: true, ...changes };
  const writes = [], audits = [], notices = [], queries = [], planWrites = [], locks = [];
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? { user: state.actor, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => chain({ _id: state.actor, role: state.role, accountStatus: 'Active', inAdvisingSystem: true,
    email: state.role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg', authVersion: 0 }));
  t.mock.method(creation, 'loadContext', async studentId => {
    if (studentId !== ids.student || state.ctx.student.studentType !== 'Advising') throw Object.assign(new Error('Advising student not found.'), { status: 404 });
    return state.ctx;
  });
  t.mock.method(Term, 'updateOne', async (filter, _update, options) => { assert.equal(options.session, session); locks.push(filter._id); return { matchedCount: 1 }; });
  t.mock.method(Student, 'findById', () => chain({ user: ids.studentUser, studentType: 'Advising' }));
  t.mock.method(Plan, 'find', filter => chain(state.plans.filter(row => matches(row, filter))));
  t.mock.method(Plan, 'findOne', filter => { queries.push(['plan', filter]); return chain(state.plans.find(row => matches(row, filter)) || null); });
  t.mock.method(Plan, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session); const row = state.plans.find(row => matches(row, filter));
    if (!row || state.concurrentPlanWrite) return { matchedCount: 0 };
    planWrites.push({ filter, update }); Object.assign(row, update.$set); row.__v = (row.__v || 0) + update.$inc.__v; return { matchedCount: 1 };
  });
  const populate = row => row ? { ...row, student: { _id: row.student, studentId: '64-12345', user: { fullName: 'Advising Student' } },
    course: state.ctx.catalogue.find(course => id(course) === id(row.course)), submittedBy: { _id: row.submittedBy, fullName: 'Advisor', email: 'advisor@guc.edu.eg' },
    resolvedBy: row.resolvedBy ? { fullName: 'Coordinator', role: 'Coordinator' } : null } : null;
  t.mock.method(ExitExamRequest, 'find', filter => {
    queries.push(['request', filter]); return chain(state.ctx.requests.filter(row => row.requestType === 'ExitExam' && matches(row, filter)), rows => rows.map(populate));
  });
  t.mock.method(ExitExamRequest, 'findOne', filter => {
    queries.push(['request', filter]); return chain(state.ctx.requests.find(row => row.requestType === 'ExitExam' && matches(row, filter)) || null, populate);
  });
  t.mock.method(ExitExamRequest, 'findById', key => chain(state.ctx.requests.find(row => row.requestType === 'ExitExam' && id(row) === key) || null));
  t.mock.method(ExitExamRequest, 'create', async (rows, options) => {
    assert.equal(options.session, session); const saved = rows.map(row => ({ ...row, _id: ids.request, __v: 0, requestType: 'ExitExam' }));
    state.ctx.requests.push(...saved); writes.push(...saved); return saved;
  });
  t.mock.method(ExitExamRequest, 'findOneAndUpdate', (filter, update, options) => {
    assert.equal(options.session, session); const row = state.ctx.requests.find(row => matches(row, filter));
    if (!row || state.concurrentDecision) return chain(null);
    Object.assign(row, update.$set); row.__v = (row.__v || 0) + update.$inc.__v; writes.push({ filter, update }); return chain(row);
  });
  t.mock.method(History, 'create', async (rows, options) => { assert.equal(options.session, session); audits.push(...rows); });
  t.mock.method(notifications, 'notifyActiveCoordinators', async (notice, notificationSession) => {
    assert.equal(notificationSession, session); notices.push({ audience: 'Coordinator', ...notice }); return [];
  });
  t.mock.method(notifications, 'createInAppNotification', async (notice, notificationSession) => {
    assert.equal(notificationSession, session); notices.push({ audience: 'Student', ...notice }); return notice;
  });
  const server = createApp({ secret: 'exit-exam-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, writes, audits, notices, queries, planWrites, locks, async request(path, method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/exit-exams${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  } };
}
const optionsPath = `/students/${ids.student}/options`;
const submitPath = `/students/${ids.student}/requests`;
const decisionPath = `/${ids.request}/decision`;
const input = () => ({ course: ids.c, reason: '  No published Summer offering.  ' });
const decision = status => ({ status, responseNote: '  Eligibility reviewed.  ', expectedVersion: 0 });

test('108 HTTP: eligibility loads, a Pending request and audit are stored, then Coordinators are notified', async t => {
  const api = await endpoint(t); api.state.ctx.offerings.pop();
  const options = await api.request(optionsPath); assert.equal(options.status, 200); assert.equal(options.body.canRequest, true);
  const response = await api.request(submitPath, 'POST', input()); assert.equal(response.status, 201);
  assert.equal(api.writes[0].reason, 'No published Summer offering.'); assert.equal(api.writes[0].submittedBy, ids.user);
  assert.equal(api.writes[0].student, ids.student); assert.equal(api.writes[0].status, 'Pending');
  assert.equal(api.audits[0].action, 'ExitExamPending'); assert.equal(api.audits[0].performedBy, ids.user);
  assert.equal(api.notices[0].audience, 'Coordinator'); assert.equal(api.locks.length, 3);
  assert.equal((await api.request(optionsPath)).body.existingRequest.status, 'Pending');
});
test('108 HTTP: no valid eligibility, missing configuration, wrong course and malformed details are rejected', async t => {
  const api = await endpoint(t);
  assert.equal((await api.request(submitPath, 'POST', input())).status, 409);
  api.state.ctx.offerings.pop();
  assert.equal((await api.request(submitPath, 'POST', { ...input(), course: ids.a })).status, 409);
  for (const body of [{ ...input(), reason: '' }, { ...input(), reason: 'x'.repeat(2001) }, { ...input(), status: 'Approved' },
    { ...input(), submittedBy: ids.other }, { ...input(), term: ids.winter }, { ...input(), course: 'bad' }, []]) {
    assert.equal((await api.request(submitPath, 'POST', body)).status, 400);
  }
  api.state.ctx.terms = []; assert.equal((await api.request(submitPath, 'POST', input())).status, 409); assert.equal(api.writes.length, 0);
});
test('108 HTTP: duplicate Pending and Approved requests are blocked, but a rejected request may be submitted again', async t => {
  const api = await endpoint(t); api.state.ctx.offerings.pop(); api.state.ctx.requests.push(pending());
  assert.equal((await api.request(submitPath, 'POST', input())).status, 409);
  api.state.ctx.requests[0].status = 'Approved'; assert.equal((await api.request(submitPath, 'POST', input())).status, 409);
  api.state.ctx.requests[0].status = 'Rejected'; assert.equal((await api.request(submitPath, 'POST', input())).status, 201);
});
test('108 HTTP: only an Advisor may request an exam, and only advising students are eligible', async t => {
  const api = await endpoint(t); api.state.ctx.offerings.pop();
  for (const role of ['Coordinator', 'Student', 'Administrator']) {
    api.state.role = role; assert.equal((await api.request(submitPath, 'POST', input())).status, 403);
    assert.equal((await api.request(optionsPath)).status, 403);
  }
  api.state.role = 'Advisor'; api.state.ctx.student.studentType = 'Normal'; assert.equal((await api.request(optionsPath)).status, 404);
  api.state.loggedIn = false; assert.equal((await api.request(optionsPath)).status, 401); assert.equal(api.writes.length, 0);
});
test('108 HTTP: a selected private draft must belong to the requesting Advisor and have its current version', async t => {
  const api = await endpoint(t); api.state.ctx.offerings.pop(); api.state.plans.push(samplePlan());
  const request = { ...input(), planId: ids.plan, expectedPlanVersion: 0 };
  api.state.actor = ids.other; assert.equal((await api.request(optionsPath + '?planId=' + ids.plan)).status, 404);
  assert.equal((await api.request(submitPath, 'POST', request)).status, 404);
  api.state.actor = ids.user; api.state.plans[0].__v = 1;
  assert.equal((await api.request(submitPath, 'POST', request)).status, 409); assert.equal(api.writes.length, 0);
});
test('108 HTTP: linking an owned draft preserves its courses, privacy, owner and status', async t => {
  const api = await endpoint(t); api.state.ctx.offerings.pop(); api.state.plans.push(samplePlan());
  const before = structuredClone(api.state.plans[0].terms);
  const result = await api.request(submitPath, 'POST', { ...input(), planId: ids.plan, expectedPlanVersion: 0 });
  assert.equal(result.status, 201); assert.equal(api.state.plans[0].exitExamRequest, ids.request); assert.equal(api.state.plans[0].__v, 1);
  assert.deepEqual(api.state.plans[0].terms, before); assert.equal(api.state.plans[0].isPrivateDraft, true);
  assert.equal(api.state.plans[0].status, 'Draft'); assert.equal(api.state.plans[0].createdBy, ids.user);
});
test('109 HTTP: only a Coordinator can decide a Pending request, and a response note is mandatory', async t => {
  const api = await endpoint(t); api.state.ctx.requests.push(pending());
  assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 403);
  api.state.role = 'Coordinator';
  for (const body of [{ ...decision('Approved'), responseNote: '' }, { ...decision('Approved'), expectedVersion: '0' },
    { ...decision('Approved'), status: 'Paid' }, { ...decision('Approved'), course: ids.a }]) {
    assert.equal((await api.request(decisionPath, 'POST', body)).status, 400);
  }
  assert.equal(api.writes.length, 0); assert.equal(api.audits.length, 0);
});
test('109 HTTP: approval rechecks eligibility, commits the decision/audit, and notifies only the student', async t => {
  const api = await endpoint(t, { role: 'Coordinator' }); api.state.ctx.offerings.pop(); api.state.ctx.requests.push(pending());
  const result = await api.request(decisionPath, 'POST', decision('Approved')); assert.equal(result.status, 200);
  assert.equal(result.body.request.status, 'Approved'); assert.equal(result.body.request.responseNote, 'Eligibility reviewed.');
  assert.equal(result.body.request.version, 1); assert.equal(api.state.ctx.requests[0].resolvedBy, ids.user);
  assert(api.state.ctx.requests[0].resolvedAt); assert.equal(api.audits[0].oldStatus, 'Pending'); assert.equal(api.audits[0].newStatus, 'Approved');
  assert.equal(api.notices.length, 1); assert.equal(api.notices[0].recipient, ids.studentUser);
  const terms = selection(); terms[2].courses[0].isExitExam = true;
  assert.deepEqual(creation.validate(api.state.ctx, terms).errors, []);
  terms[2].courses = []; assert.deepEqual(drafts.submissionValidation(api.state.ctx, terms).errors, []);
});
test('109 HTTP: rejection remains possible after eligibility changes and never authorizes the plan exception', async t => {
  const api = await endpoint(t, { role: 'Coordinator' }); api.state.ctx.requests.push(pending());
  assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 409);
  api.state.ctx.terms = []; // Rejecting does not require new future terms to be configured.
  assert.equal((await api.request(decisionPath, 'POST', decision('Rejected'))).status, 200);
  assert.equal(api.state.ctx.requests[0].status, 'Rejected'); assert.equal(api.audits[0].newStatus, 'Rejected');
  const ctx = context(); ctx.requests = api.state.ctx.requests; const terms = selection(); terms[2].courses = [];
  assert.match(drafts.submissionValidation(ctx, terms).errors.join(' '), /C: assign/);
});
test('109 HTTP: repeated, stale and concurrent decisions cannot be applied twice', async t => {
  const api = await endpoint(t, { role: 'Coordinator' }); api.state.ctx.offerings.pop(); api.state.ctx.requests.push(pending());
  assert.equal((await api.request(decisionPath, 'POST', { ...decision('Approved'), expectedVersion: 1 })).status, 409);
  api.state.concurrentDecision = true; assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 409);
  api.state.concurrentDecision = false;
  assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 200);
  assert.equal((await api.request(decisionPath, 'POST', { ...decision('Rejected'), expectedVersion: 1 })).status, 409);
  assert.equal(api.audits.length, 1); assert.equal(api.notices.length, 1);
});
test('109 HTTP: a supporting draft is rechecked and version-guarded without exposing it to the Coordinator', async t => {
  const api = await endpoint(t, { role: 'Coordinator' }); api.state.ctx.offerings.pop(); api.state.ctx.requests.push(pending());
  const plan = samplePlan(); plan.exitExamRequest = ids.request; api.state.plans.push(plan);
  const details = await api.request('/' + ids.request); assert.equal(details.status, 200);
  assert.equal('terms' in details.body.request, false); assert.equal('plan' in details.body, false);
  api.state.concurrentPlanWrite = true; assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 409);
  api.state.concurrentPlanWrite = false; assert.equal((await api.request(decisionPath, 'POST', decision('Approved'))).status, 200);
  assert.equal(api.state.plans[0].__v, 1); assert.equal(api.state.plans[0].status, 'Draft'); assert.equal(api.state.plans[0].isPrivateDraft, true);
});
test('108/109 HTTP: Advisor lists/details are scoped to own submissions; Coordinators can read all requests', async t => {
  const api = await endpoint(t); api.state.ctx.requests.push(pending(), { ...pending(), _id: ids.other, submittedBy: ids.other });
  assert.equal((await api.request('/')).body.requests.length, 1);
  assert.equal((await api.request('/' + ids.other)).status, 404);
  assert.equal((await api.request(submitPath)).body.requests.length, 1);
  api.state.role = 'Coordinator'; assert.equal((await api.request('/')).body.requests.length, 2);
  assert.equal((await api.request('/' + ids.other)).status, 200);
  api.state.role = 'Student'; assert.equal((await api.request('/')).status, 403); // REQ115 remains a later step.
});
test('108/109 HTTP: request pagination and input validation are bounded', async t => {
  const api = await endpoint(t); api.state.ctx.requests.push(...Array.from({ length: 26 }, (_, index) => ({ ...pending(), _id: String(index + 100) })));
  const first = await api.request('/?page=1'); assert.equal(first.body.requests.length, 25); assert.equal(first.body.hasMore, true);
  const second = await api.request('/?page=2'); assert.equal(second.body.requests.length, 1); assert.equal(second.body.hasMore, false);
  for (const path of ['/?page=0', '/?page[]=1', '/?unknown=1', '/invalid', optionsPath + '?planId=invalid']) assert.equal((await api.request(path)).status, 400);
});
