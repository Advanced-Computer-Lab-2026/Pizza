const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const mongoose = require('mongoose');
const creation = require('../services/graduationPlanCreation');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Student = require('../models/StudentProfile');
const AcademicHistory = require('../models/AcademicHistory');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const Plan = require('../models/GraduationPlan');
const { Request } = require('../models/Request');
const currentTerm = require('../utils/currentTerm');
const createApp = require('../app');

const ids = Object.fromEntries(['student', 'user', 'other', 'a', 'b', 'c', 'winter', 'spring', 'summer', 'plan', 'request', 'current']
  .map((key, i) => [key, (i + 1).toString(16).repeat(24)]));
const chain = value => ({ session() { return this; }, select() { return this; }, populate() { return this; }, sort() { return this; },
  lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
const day = n => new Date(Date.now() + n * 86400000);
function fixture(changes = {}) {
  const terms = ['winter', 'spring', 'summer'].map((key, i) => ({ _id: ids[key], termCode: key, season: ['Winter', 'Spring', 'Summer'][i],
    termStart: day(10 + i * 100), termEnd: day(90 + i * 100) }));
  const catalogue = ['a', 'b', 'c'].map((key, i) => ({ _id: ids[key], courseCode: key.toUpperCase(), title: key, credits: 4,
    major: i ? 'Computer Science' : 'MET', prerequisites: i ? [ids[['a', 'b'][i - 1]]] : [], offeringSeason: terms[i].season }));
  return { student: { _id: ids.student, studentType: 'Advising', studentId: '64-12345', major: 'CS', faculty: 'Media Engineering & Technology',
    currentSemester: 8, user: { _id: ids.user, fullName: 'Advising Student' } },
    history: { cumulativeGPA: 2, records: [] }, catalogue, terms, requests: [],
    offerings: catalogue.map((course, i) => ({ course: course._id, term: terms[i]._id, isPublished: true })), ...changes };
}
const selection = () => ['winter', 'spring', 'summer'].map((key, i) => ({ term: ids[key], courses: [{ course: ids[['a', 'b', 'c'][i]], isExitExam: false }] }));
const validate = (state, terms = selection()) => creation.validate(creation.buildContext(state), terms);

test('103: next occurrences are chronological, future, one per season and within the coming year', () => {
  const state = fixture(); const past = { ...state.terms[0], _id: 'past', termStart: day(-100) };
  const distant = { ...state.terms[0], _id: 'distant', termStart: day(500) };
  assert.deepEqual(creation.nextTerms([distant, ...state.terms, past].reverse()).map(term => term._id), state.terms.map(term => term._id));
});
test('103: all remaining courses can be placed with their seasons and prerequisite sequence', () => {
  const result = validate(fixture()); assert.deepEqual(result.errors, []);
  assert.deepEqual(result.totals.map(t => [t.hours, t.limit]), [[4, 24], [4, 24], [4, 24]]);
});
test('103: missing courses, duplicate courses/terms, foreign courses and wrong terms are rejected', () => {
  const state = fixture(); const missing = selection(); missing[2].courses = [];
  assert.match(validate(state, missing).errors.join(' '), /C: assign/);
  const duplicate = selection(); duplicate[0].courses.push({ course: ids.a });
  assert.match(validate(state, duplicate).errors.join(' '), /exactly once/);
  assert.match(validate(state, [...selection(), selection()[0]]).errors.join(' '), /term can appear only once/);
  const foreign = selection(); foreign[0].courses.push({ course: ids.other });
  assert.match(validate(state, foreign).errors.join(' '), /remaining curriculum/);
  foreign[0].term = ids.other; assert.match(validate(state, foreign).errors.join(' '), /Use only the next/);
});
test('103: another major, completed courses and current registrations follow existing academic history behavior', () => {
  const state = fixture();
  state.catalogue.push({ ...state.catalogue[0], _id: ids.other, major: 'DMET' });
  state.history.records = [{ course: ids.a, resultStatus: 'Failed' }, { course: ids.a, resultStatus: 'Passed' }];
  state.schedule = { status: 'Processed', courses: [{ course: ids.b }] };
  state.term = { _id: ids.current, termEnd: day(0) };
  const ctx = creation.buildContext(state);
  assert.deepEqual(ctx.remaining.map(c => c._id), [ids.c]);
  assert.deepEqual(creation.validate(ctx, [{ term: ids.summer, courses: [{ course: ids.c }] }]).errors, []);
  state.schedule.status = 'Draft'; assert.deepEqual(creation.buildContext(state).remaining.map(c => c._id), [ids.b, ids.c]);
});
test('103: missing/unpublished offerings and wrong offering seasons are rejected', () => {
  const state = fixture(); state.offerings[0].isPublished = false;
  assert.match(validate(state).errors.join(' '), /published offering/);
  state.offerings[0].isPublished = true; state.catalogue[0].offeringSeason = 'Spring';
  assert.match(validate(state).errors.join(' '), /offering season/);
  state.terms.pop(); assert.match(validate(state).errors.join(' '), /configure the next/);
});
test('103: concurrent or later prerequisite placements are blocked; recorded passes satisfy them', () => {
  const state = fixture(); const terms = selection(); terms[0].courses.push(terms[1].courses.pop());
  assert.match(validate(state, terms).errors.join(' '), /earlier term/);
  state.history.records = [{ course: ids.a, resultStatus: 'Passed' }];
  assert(!validate(state).errors.some(error => /B: every prerequisite/.test(error)));
});
test('103: a current prerequisite must finish before the dependent planned course starts', () => {
  const state = fixture({ schedule: { status: 'Processed', courses: [{ course: ids.a }] }, term: { termEnd: day(180) } });
  const terms = selection(); terms[0].courses = [];
  assert.match(validate(state, terms).errors.join(' '), /B: every prerequisite/);
});
test('103: standard, separately approved, term-specific and probation credit limits are enforced', () => {
  const state = fixture(); state.catalogue[0].credits = 26;
  assert.match(validate(state).errors.join(' '), /26 hours exceed the permitted 24/);
  const approval = { requestType: 'ExtraHour', term: ids.winter, status: 'Approved', items: [{ course: ids.a }], additionalHours: 2 };
  for (const status of ['Approved', 'AwaitingPayment', 'Paid', 'Deferred']) {
    state.requests = [{ ...approval, status }]; assert.deepEqual(validate(state).errors, []);
  }
  for (const change of [{ term: ids.spring }, { status: 'Pending' }, { status: 'Rejected' }, { status: 'Refunded' }, { items: [{ course: ids.c }] }]) {
    state.requests = [{ ...approval, ...change }]; assert.match(validate(state).errors.join(' '), /exceed/);
  }
  state.history.cumulativeGPA = 3.7; state.requests = [approval];
  assert.match(validate(state).errors.join(' '), /permitted 18/);
  state.history.cumulativeGPA = 2; state.catalogue[0].credits = 35; state.requests[0].additionalHours = 50;
  assert.match(validate(state).errors.join(' '), /permitted 34/);
});
test('103: only the sole remaining failed course with an approved exit exam may use the exception', () => {
  const state = fixture(); state.history.records = [{ course: ids.c, resultStatus: 'Failed' }]; state.offerings.pop();
  const terms = selection(); terms[2].courses[0].isExitExam = true;
  assert.match(validate(state, terms).errors.join(' '), /approved exit exam/);
  const approval = { _id: ids.request, requestType: 'ExitExam', status: 'Approved', course: ids.c };
  state.requests = [approval]; assert.deepEqual(validate(state, terms).errors, []); assert.equal(validate(state, terms).totals[2].hours, 0);
  approval.status = 'Rejected'; assert.match(validate(state, terms).errors.join(' '), /approved exit exam/);
  approval.status = 'Approved'; state.history.records.push({ course: ids.a, resultStatus: 'Failed' });
  assert.match(validate(state, terms).errors.join(' '), /single remaining failed course/);
});
test('103: malformed IDs, protected fields and nonboolean exam flags are rejected', () => {
  for (const body of [null, [], { terms: [], status: 'Accepted' }, { terms: [{ term: 'bad', courses: [] }] },
    { terms: [{ term: ids.winter, courses: [{ course: ids.a, isExitExam: 'true' }] }] }]) assert.throws(() => creation.parseTerms(body));
});

async function endpoint(t, changes = {}) {
  const state = { ...fixture(), role: 'Advisor', loggedIn: true, ...changes };
  const saved = [], locks = [];
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => state.loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => chain({ _id: ids.user, role: state.role, accountStatus: 'Active', inAdvisingSystem: true,
    email: state.role === 'Student' ? 's@student.guc.edu.eg' : 'advisor@guc.edu.eg', authVersion: 0 }));
  t.mock.method(Student, 'findById', key => chain(String(key) === ids.student ? state.student : null));
  t.mock.method(AcademicHistory, 'findOne', () => chain(state.history));
  t.mock.method(Course, 'find', () => chain(state.catalogue));
  t.mock.method(Term, 'find', () => chain(state.terms));
  t.mock.method(Term, 'updateOne', async (filter, _update, options) => { assert.equal(options.session, session); locks.push(filter._id); return { matchedCount: 1 }; });
  t.mock.method(currentTerm, 'getCurrentTerm', async () => null);
  t.mock.method(Offering, 'find', () => chain(state.offerings));
  t.mock.method(Request, 'find', () => chain(state.requests));
  t.mock.method(Plan, 'create', async (rows, options) => {
    assert.equal(options.session, session); saved.push(...rows); return rows.map(row => ({ ...row, _id: ids.plan }));
  });
  const server = createApp({ secret: 'graduation-create-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, saved, locks, async request(method = 'GET', body, suffix = '/options') {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/graduation-plans/students/${ids.student}${suffix}`, {
      method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  } };
}
test('103 HTTP: an Advisor can load planning options and create a fully validated private plan', async t => {
  const api = await endpoint(t);
  const options = await api.request(); assert.equal(options.status, 200); assert.equal(options.body.courses.length, 3);
  const created = await api.request('POST', { terms: selection() }, '');
  assert.equal(created.status, 201); assert.equal(created.body.plan.id, ids.plan); assert.equal(api.saved.length, 1);
  assert.equal(api.saved[0].createdBy, ids.user); assert.equal(api.saved[0].advisor, ids.user);
  assert.equal(api.saved[0].status, 'Draft'); assert.equal(api.saved[0].isPrivateDraft, true); assert.equal(api.locks.length, 3);
});
test('103 HTTP: missing setup returns empty choices; configured terms and published offerings restore valid choices', async t => {
  const api = await endpoint(t); const configuredTerms = api.state.terms;
  api.state.terms = [];
  const missing = await api.request();
  assert.equal(missing.status, 200);
  assert.deepEqual(missing.body.terms, []);
  assert(missing.body.courses.every(course => course.availableTerms.length === 0));

  api.state.terms = configuredTerms;
  const configured = await api.request();
  assert.deepEqual(configured.body.terms.map(term => term.id), [ids.winter, ids.spring, ids.summer]);
  assert.deepEqual(configured.body.courses.map(course => course.availableTerms), [[ids.winter], [ids.spring], [ids.summer]]);

  api.state.offerings[0].isPublished = false;
  const draft = await api.request();
  assert.equal(draft.body.terms.length, 3);
  assert.deepEqual(draft.body.courses[0].availableTerms, []);
  assert.deepEqual(draft.body.courses[1].availableTerms, [ids.spring]);
  assert.equal(api.saved.length, 0);
});
test('103 HTTP: server rechecks changed offerings; incomplete plans are not saved', async t => {
  const api = await endpoint(t); await api.request(); api.state.offerings[0].isPublished = false;
  const changed = await api.request('POST', { terms: selection() }, '');
  assert.equal(changed.status, 409); assert.match(changed.body.errors.join(' '), /published offering/);
  assert.equal((await api.request('POST', { terms: [] }, '')).status, 409); assert.equal(api.saved.length, 0);
});
test('103 HTTP: only an active authenticated Advisor can create or access options', async t => {
  const api = await endpoint(t);
  for (const role of ['Student', 'Coordinator', 'Administrator']) {
    api.state.role = role; assert.equal((await api.request()).status, 403);
    assert.equal((await api.request('POST', { terms: selection() }, '')).status, 403);
  }
  api.state.loggedIn = false; assert.equal((await api.request()).status, 401); assert.equal(api.saved.length, 0);
});
test('103 HTTP: nonadvising students and forged status/owner fields are rejected', async t => {
  const api = await endpoint(t); api.state.student.studentType = 'Normal'; assert.equal((await api.request()).status, 404);
  api.state.student.studentType = 'Advising';
  assert.equal((await api.request('POST', { terms: selection(), createdBy: ids.other, status: 'Submitted' }, '')).status, 400);
  assert.equal(api.saved.length, 0);
});
test('103 HTTP: existing exit-exam approval is linked without creating or deciding any requests', async t => {
  const api = await endpoint(t); api.state.history.records = [{ course: ids.c, resultStatus: 'Failed' }]; api.state.offerings.pop();
  api.state.requests = [{ _id: ids.request, requestType: 'ExitExam', status: 'Approved', course: ids.c }];
  const terms = selection(); terms[2].courses[0].isExitExam = true;
  assert.equal((await api.request('POST', { terms }, '')).status, 201); assert.equal(api.saved[0].exitExamRequest, ids.request);
});
test('103 HTTP: later requirement actions have not been added', async t => {
  const api = await endpoint(t);
  for (const [method, suffix] of [['PUT', `/${ids.plan}`], ['DELETE', `/${ids.plan}`], ['POST', `/${ids.plan}/submit`]]) {
    assert.equal((await api.request(method, {}, suffix)).status, 404);
  }
});
