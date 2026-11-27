const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Plan = require('../models/GraduationPlan');
const creation = require('../services/graduationPlanCreation');
const notifications = require('../services/notificationService');
const createApp = require('../app');

const ids = Object.fromEntries(['user', 'other', 'student', 'plan', 'winter', 'spring', 'summer', 'a', 'b', 'c', 'exam']
  .map((name, index) => [name, (index + 1).toString(16).repeat(24)]));
const chain = value => ({ session() { return this; }, select() { return this; }, sort() { return this; },
  lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
const termsInput = () => ['winter', 'spring', 'summer'].map((term, index) => ({ term: ids[term],
  courses: [{ course: ids[['a', 'b', 'c'][index]], isExitExam: false }] }));
const planPath = `/students/${ids.student}/plans/${ids.plan}`;
const draftPath = `/students/${ids.student}/drafts`;

function context() {
  const day = n => new Date(Date.now() + n * 86400000);
  const terms = ['winter', 'spring', 'summer'].map((term, index) => ({ _id: ids[term], termCode: term,
    season: ['Winter', 'Spring', 'Summer'][index], termStart: day(10 + index * 100), termEnd: day(90 + index * 100) }));
  const catalogue = ['a', 'b', 'c'].map((course, index) => ({ _id: ids[course], courseCode: course.toUpperCase(), title: course,
    credits: 4, major: 'MET', offeringSeason: terms[index].season, prerequisites: index ? [ids[['a', 'b'][index - 1]]] : [] }));
  return creation.buildContext({ student: { _id: ids.student, studentId: '64-12345', studentType: 'Advising',
    currentSemester: 8, faculty: 'MET', major: 'CS', user: { fullName: 'Advising Student' } },
    history: { cumulativeGPA: 2, records: [] }, catalogue, terms,
    offerings: catalogue.map((course, index) => ({ course: course._id, term: terms[index]._id, isPublished: true })) });
}
const samplePlan = () => ({ _id: ids.plan, student: ids.student, createdBy: ids.user, advisor: ids.user,
  status: 'Draft', isPrivateDraft: true, __v: 0, terms: termsInput() });
function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => value && typeof value === 'object' && '$exists' in value
    ? (row[key] !== undefined) === value.$exists : String(row[key]) === String(value));
}

async function endpoint(t, changes = {}) {
  const state = { role: 'Advisor', actor: ids.user, loggedIn: true, ctx: context(), plans: [samplePlan()], ...changes };
  const writes = [], queries = [], locks = [], notices = [];
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? { user: state.actor, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => chain({ _id: state.actor, role: state.role, accountStatus: 'Active', inAdvisingSystem: true,
    email: state.role === 'Student' ? 's@student.guc.edu.eg' : 'advisor@guc.edu.eg', authVersion: 0 }));
  t.mock.method(Student, 'findOne', filter => chain(state.ctx.student.studentType === filter.studentType ? state.ctx.student : null));
  t.mock.method(creation, 'loadContext', async (studentId, suppliedSession) => {
    if (suppliedSession) assert.equal(suppliedSession, session);
    assert.equal(studentId, ids.student); return state.ctx;
  });
  t.mock.method(Term, 'find', () => chain(state.ctx.terms));
  t.mock.method(Term, 'updateOne', async (filter, _update, options) => { assert.equal(options.session, session); locks.push(filter._id); return { matchedCount: 1 }; });
  t.mock.method(Plan, 'find', filter => { queries.push(filter); return chain(state.plans.filter(row => matches(row, filter))); });
  t.mock.method(Plan, 'findOne', filter => {
    queries.push(filter); const row = state.plans.find(row => matches(row, filter)); return chain(row ? structuredClone(row) : null);
  });
  t.mock.method(Plan, 'findOneAndUpdate', (filter, update, options) => {
    assert.equal(options.session, session);
    const row = state.plans.find(row => matches(row, filter));
    if (!row || state.concurrentWrite) return chain(null);
    writes.push({ filter, update, options }); Object.assign(row, update.$set); row.__v = (row.__v || 0) + update.$inc.__v;
    for (const key of Object.keys(update.$unset || {})) delete row[key];
    return chain(structuredClone(row));
  });
  t.mock.method(Plan, 'deleteOne', async filter => {
    const index = state.plans.findIndex(row => matches(row, filter));
    if (index < 0 || state.concurrentWrite) return { deletedCount: 0 };
    writes.push({ filter }); state.plans.splice(index, 1); return { deletedCount: 1 };
  });
  t.mock.method(Plan, 'create', async input => {
    assert(!Array.isArray(input)); const row = { ...input, _id: ids.other, __v: 0 };
    writes.push({ created: row }); state.plans.push(row); return structuredClone(row);
  });
  t.mock.method(notifications, 'notifyActiveCoordinators', async (notice, notificationSession) => {
    assert.equal(notificationSession, session); notices.push(notice); return [];
  });
  const server = createApp({ secret: 'graduation-drafts-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, writes, queries, locks, notices, async request(path, method = 'GET', body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/graduation-plans${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  } };
}

test('104: the creating Advisor opens and updates a draft with a guarded version increment', async t => {
  const api = await endpoint(t);
  const opened = await api.request(planPath); assert.equal(opened.status, 200); assert.equal(opened.body.plan.version, 0);
  const result = await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 });
  assert.equal(result.status, 200); assert.equal(result.body.plan.version, 1); assert.equal(result.body.plan.isPrivateDraft, true);
  assert.deepEqual(result.body.errors, []); assert.equal(api.writes[0].filter.createdBy, ids.user);
  assert.equal(api.writes[0].filter.status, 'Draft'); assert.equal(api.writes[0].filter.__v, 0);
  assert.equal(api.state.plans[0].createdBy, ids.user); assert.equal(api.state.plans[0].advisor, ids.user);
});
test('104/105: another Advisor cannot open, update or delete someone else’s draft', async t => {
  const api = await endpoint(t, { actor: ids.other });
  assert.deepEqual((await api.request(draftPath)).body.plans, []);
  assert.equal((await api.request(planPath)).status, 404);
  assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 })).status, 404);
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 404);
  assert.equal(api.writes.length, 0);
});
test('104/105: Submitted, Accepted and Rejected plans cannot be edited or deleted', async t => {
  const api = await endpoint(t);
  for (const status of ['Submitted', 'Accepted', 'Rejected']) {
    api.state.plans[0].status = status;
    assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 })).status, 409);
    assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 409);
  }
  assert.equal(api.writes.length, 0);
});
test('104/105: stale or concurrent changes cannot overwrite or delete a newer plan', async t => {
  const api = await endpoint(t); api.state.plans[0].__v = 1;
  assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 })).status, 409);
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 409);
  api.state.concurrentWrite = true;
  assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 1 })).status, 409);
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 1 })).status, 409);
  assert.equal(api.writes.length, 0); assert.equal(api.state.plans.length, 1);
});
test('105: deleting an owned draft removes only that draft and a repeated deletion is rejected', async t => {
  const api = await endpoint(t); api.state.plans.push({ ...samplePlan(), _id: ids.other });
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 200);
  assert.deepEqual(api.state.plans.map(plan => plan._id), [ids.other]);
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 404);
});
test('104/105: role checks, forged ownership/status fields and malformed versions are rejected', async t => {
  const api = await endpoint(t);
  for (const role of ['Student', 'Coordinator', 'Administrator']) {
    api.state.role = role; assert.equal((await api.request(draftPath)).status, 403);
    assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 })).status, 403);
    assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 0 })).status, 403);
  }
  api.state.role = 'Advisor';
  for (const body of [{ terms: termsInput(), expectedVersion: '0' }, { terms: termsInput(), expectedVersion: -1 },
    { terms: termsInput(), expectedVersion: 0, createdBy: ids.other }, { terms: termsInput(), expectedVersion: 0, status: 'Submitted' }]) {
    assert.equal((await api.request(planPath, 'PUT', body)).status, 400);
  }
  api.state.loggedIn = false; assert.equal((await api.request(planPath)).status, 401); assert.equal(api.writes.length, 0);
});
test('the draft list is scoped to both the selected student and creating Advisor', async t => {
  const api = await endpoint(t); api.state.plans.push({ ...samplePlan(), _id: ids.other, student: ids.other });
  const result = await api.request(draftPath); assert.equal(result.status, 200); assert.equal(result.body.plans.length, 1);
  assert.deepEqual(api.queries[0], { student: ids.student, createdBy: ids.user, status: 'Draft' });
});
test('106: an unfinished plan is saved privately with validation issues and no Coordinator notification', async t => {
  const api = await endpoint(t);
  const result = await api.request(draftPath, 'POST', { terms: [] });
  assert.equal(result.status, 201); assert.equal(result.body.plan.status, 'Draft'); assert.equal(result.body.plan.isPrivateDraft, true);
  assert.equal(result.body.errors.length, 3); assert.deepEqual(result.body.plan.terms, []);
  assert.equal(api.state.plans[1].createdBy, ids.user); assert.equal(api.state.plans[1].advisor, ids.user);
  assert.equal(api.state.plans[1].isPrivateDraft, true); assert.equal(api.notices.length, 0);
});
test('106: draft saves still work before future academic terms and offerings are configured', async t => {
  const api = await endpoint(t); api.state.ctx.terms = []; api.state.ctx.offerings = [];
  const created = await api.request(draftPath, 'POST', { terms: [] }); assert.equal(created.status, 201);
  assert.match(created.body.errors.join(' '), /configure the next/);
  const updated = await api.request(planPath, 'PUT', { terms: [], expectedVersion: 0 });
  assert.equal(updated.status, 200); assert.equal(updated.body.plan.version, 1); assert.equal(updated.body.plan.courseCount, 0);
  assert.match(updated.body.errors.join(' '), /configure the next/);
});
test('106: unfinished drafts can be resumed with their saved terms and courses', async t => {
  const api = await endpoint(t); const terms = termsInput(); terms[2].courses = [];
  const updated = await api.request(planPath, 'PUT', { terms, expectedVersion: 0 }); assert.equal(updated.status, 200);
  assert.match(updated.body.errors.join(' '), /C: assign/);
  const reopened = await api.request(planPath);
  assert.deepEqual(reopened.body.plan.terms, terms); assert.equal(reopened.body.plan.version, 1);
  assert.equal(reopened.body.savedTerms.length, 3); assert.equal(reopened.body.savedCourses.length, 2);
});
test('106: private draft creation rejects forged status, ownership and malformed course details', async t => {
  const api = await endpoint(t);
  for (const body of [{ terms: [], status: 'Submitted' }, { terms: [], createdBy: ids.other }, { terms: [], isPrivateDraft: false },
    { terms: [{ term: ids.winter, courses: [{ course: 'bad' }] }] }]) assert.equal((await api.request(draftPath, 'POST', body)).status, 400);
  for (const role of ['Coordinator', 'Student', 'Administrator']) {
    api.state.role = role; assert.equal((await api.request(draftPath, 'POST', { terms: [] })).status, 403);
  }
  assert.equal(api.writes.length, 0);
});
test('107: submission atomically records Submitted status, time and version, then notifies Coordinators', async t => {
  const api = await endpoint(t); const path = planPath + '/submit';
  const result = await api.request(path, 'POST', { expectedVersion: 0 });
  assert.equal(result.status, 200); assert.equal(result.body.plan.status, 'Submitted'); assert.equal(result.body.plan.isPrivateDraft, false);
  assert.equal(result.body.plan.version, 1); assert(result.body.plan.submittedAt); assert.equal(api.locks.length, 3);
  assert.equal(api.writes[0].filter.status, 'Draft'); assert.equal(api.writes[0].filter.__v, 0); assert(api.writes[0].options.session);
  assert.equal(api.notices.length, 1); assert.equal(api.notices[0].type, 'GraduationPlanSubmitted'); assert.equal(api.notices[0].relatedEntityId, ids.plan);
  assert.deepEqual((await api.request(draftPath)).body.plans, []);
  assert.equal((await api.request(planPath)).body.plan.status, 'Submitted');
  assert.equal((await api.request(path, 'POST', { expectedVersion: 1 })).status, 409);
  assert.equal((await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 1 })).status, 409);
  assert.equal((await api.request(planPath, 'DELETE', { expectedVersion: 1 })).status, 409);
  assert.equal(api.notices.length, 1);
});
test('107: missing courses, withdrawn publication and changed credit limits block submission without changing the draft', async t => {
  const api = await endpoint(t); const path = planPath + '/submit';
  api.state.plans[0].terms[2].courses = [];
  const missing = await api.request(path, 'POST', { expectedVersion: 0 }); assert.equal(missing.status, 409);
  assert.match(missing.body.errors.join(' '), /C: assign/);
  api.state.plans[0].terms = termsInput(); api.state.ctx.offerings[0].isPublished = false;
  assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409);
  api.state.ctx.offerings[0].isPublished = true; api.state.ctx.remaining[0].credits = 25;
  assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409);
  assert.equal(api.state.plans[0].status, 'Draft'); assert.equal(api.state.plans[0].__v, 0); assert.equal(api.writes.length, 0); assert.equal(api.notices.length, 0);
});
test('107: the sole unassigned failed course needs its own approved exam; REQ103 remains strict', async t => {
  const api = await endpoint(t); api.state.plans[0].terms[2].courses = []; api.state.ctx.rules.failed = [ids.c];
  api.state.ctx.requests = [{ _id: ids.exam, requestType: 'ExitExam', status: 'Pending', course: ids.c }];
  const path = planPath + '/submit';
  assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409);
  api.state.ctx.requests[0].status = 'Rejected'; assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409);
  api.state.ctx.requests[0].status = 'Approved';
  assert.match(creation.validate(api.state.ctx, api.state.plans[0].terms).errors.join(' '), /C: assign/);
  const result = await api.request(path, 'POST', { expectedVersion: 0 }); assert.equal(result.status, 200);
  assert.equal(api.state.plans[0].exitExamRequest, ids.exam); assert.deepEqual(api.state.plans[0].terms[2].courses, []);
});
test('107: an exam approval cannot hide another missing course or an unmet prerequisite', async t => {
  const api = await endpoint(t); const path = planPath + '/submit';
  api.state.ctx.rules.failed = [ids.a]; api.state.ctx.requests = [{ _id: ids.exam, requestType: 'ExitExam', status: 'Approved', course: ids.a }];
  api.state.plans[0].terms[0].courses = [];
  const dependency = await api.request(path, 'POST', { expectedVersion: 0 }); assert.equal(dependency.status, 409);
  assert.match(dependency.body.errors.join(' '), /B: every prerequisite/);
  api.state.plans[0].terms[2].courses = [];
  assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409); assert.equal(api.writes.length, 0);
});
test('107: wrong-owner, stale-version and concurrent submissions cannot succeed', async t => {
  const api = await endpoint(t); const path = planPath + '/submit';
  api.state.actor = ids.other; assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 404);
  api.state.actor = ids.user; assert.equal((await api.request(path, 'POST', { expectedVersion: 1 })).status, 409);
  api.state.concurrentWrite = true; assert.equal((await api.request(path, 'POST', { expectedVersion: 0 })).status, 409);
  assert.equal(api.writes.length, 0); assert.equal(api.notices.length, 0);
});
test('107: an explicitly placed approved exam is linked and does not require a taught offering', async t => {
  const api = await endpoint(t); api.state.ctx.rules.failed = [ids.c]; api.state.ctx.offerings.pop();
  api.state.ctx.requests = [{ _id: ids.exam, requestType: 'ExitExam', status: 'Approved', course: ids.c }];
  api.state.plans[0].terms[2].courses[0].isExitExam = true;
  const result = await api.request(planPath + '/submit', 'POST', { expectedVersion: 0 });
  assert.equal(result.status, 200); assert.equal(api.state.plans[0].exitExamRequest, ids.exam);
  assert.equal(result.body.totals[2].hours, 0);
});
test('rejected-plan decision history survives Advisor correction and resubmission', async t => {
  const api = await endpoint(t);
  const decidedAt = new Date('2026-03-02T10:00:00.000Z');
  const history = [{ status: 'Rejected', responseNote: 'Place the remaining course in a valid term.', decidedBy: ids.other, decidedAt }];
  Object.assign(api.state.plans[0], { responseNote: history[0].responseNote, decidedBy: ids.other, decidedAt,
    decisionHistory: history, __v: 3 });

  const edited = await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 3 });
  assert.equal(edited.status, 200);
  assert.deepEqual(api.state.plans[0].decisionHistory, history);
  assert.equal(api.state.plans[0].responseNote, history[0].responseNote);
  assert.equal(api.state.plans[0].decidedBy, ids.other);
  assert.equal(api.state.plans[0].decidedAt.toISOString(), decidedAt.toISOString());

  const submitted = await api.request(planPath + '/submit', 'POST', { expectedVersion: 4 });
  assert.equal(submitted.status, 200);
  assert.equal(api.state.plans[0].status, 'Submitted');
  assert.equal(api.state.plans[0].isPrivateDraft, false);
  assert.deepEqual(api.state.plans[0].decisionHistory, history);
  assert.equal(api.state.plans[0].responseNote, history[0].responseNote);
  assert.equal(api.state.plans[0].decidedBy, ids.other);
  assert.equal(api.state.plans[0].decidedAt.toISOString(), decidedAt.toISOString());
  assert.deepEqual(submitted.body.plan.decisionHistory.map(entry => entry.status), ['Rejected']);
});
test('107: a plan using regular placements does not retain an obsolete exit-exam link', async t => {
  const api = await endpoint(t); api.state.plans[0].exitExamRequest = ids.exam;
  assert.equal((await api.request(planPath + '/submit', 'POST', { expectedVersion: 0 })).status, 200);
  assert.equal(api.state.plans[0].exitExamRequest, undefined);
});
test('104: a legacy draft without a version can be saved once without a data migration', async t => {
  const api = await endpoint(t); delete api.state.plans[0].__v;
  const result = await api.request(planPath, 'PUT', { terms: termsInput(), expectedVersion: 0 });
  assert.equal(result.status, 200); assert.equal(result.body.plan.version, 1);
  assert.deepEqual(api.writes[0].filter.__v, { $exists: false });
});
