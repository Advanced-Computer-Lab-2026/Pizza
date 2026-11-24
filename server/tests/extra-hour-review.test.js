const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const AcademicHistory = require('../models/AcademicHistory');
const Schedule = require('../models/Schedule');
const GraduationPlan = require('../models/GraduationPlan');
const Payment = require('../models/PaymentTransaction');
const { Request, ExtraHourRequest, MandatoryRemovalRequest } = require('../models/Request');
const History = require('../models/RequestHistory');
const Notification = require('../models/Notification');
const currentTerm = require('../utils/currentTerm');
const { graduationEvidence } = require('../services/extraHourRequests');
const { calculate, applySelectionRules } = require('../services/advisingRules');
const { parseQuery, pipelineFor, decisionOf, settlementOf } = require('../services/extraHourReview');
const createApp = require('../app');
const ids = Object.fromEntries(['student', 'user', 'term', 'course', 'base', 'request', 'other'].map((key, index) => [key, String(index + 1).repeat(24)]));
const chain = value => ({ session() { return this; }, select() { return this; }, populate() { return this; }, sort() { return this; },
  lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
const input = (hours = 4) => ({ items: [{ course: ids.course, hours }] });
const pendingRequest = () => ({ _id: ids.request, __v: 0, student: ids.student, term: ids.term, submittedBy: ids.user,
  requestType: 'ExtraHour', status: 'Pending', items: [{ course: ids.course, hours: 4, courseCategory: 'New', pricePerHour: 800, subtotal: 3200 }], totalHours: 4, totalCost: 3200 });
const decisionPath = `/extra-hours-requests/${ids.request}/decision`;
const decision = status => ({ status, responseNote: 'Reviewed for testing', expectedVersion: 0, expectedTotalCost: 3200 });

async function endpoint(t, changes = {}) {
  const state = { student: { _id: ids.student, user: ids.other, studentId: '64-10009', studentType: 'Advising', currentSemester: 5, major: 'CS', faculty: 'MET' },
    term: { _id: ids.term, termCode: 'W2026', season: 'Winter', advisingDeadline: new Date('2099-12-31') }, history: { cumulativeGPA: 2, records: [] },
    catalogue: [{ _id: ids.course, courseCode: 'CSEN501', title: 'New course', credits: 4, courseType: 'Core', recommendedSemester: 5, offeringSeason: 'Winter', prerequisites: [] },
      { _id: ids.base, courseCode: 'BASE', title: 'Saved course load', credits: 28, courseType: 'Core' }],
    schedule: { status: 'Draft', courses: [{ course: ids.base }] }, requests: [], plans: [], ...changes };
  const session = { withTransaction: async work => work(session), endSession: async () => {} };
  const saved = [], audit = [], pipelines = [], locks = [], notices = [];
  const pending = () => state.requests.find(row => String(row._id) === ids.request);
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(currentTerm, 'getCurrentTerm', async () => state.term);
  t.mock.method(Term, 'findOne', () => chain(state.term)); t.mock.method(Term, 'findById', () => chain(state.term));
  t.mock.method(Term, 'updateOne', async (_filter, _update, options) => { assert.equal(options.session, session); locks.push(1); return { matchedCount: 1 }; });
  t.mock.method(AuthSession, 'findOne', async () => changes.loggedIn === false ? null : { user: ids.user, authVersion: 0 });
  t.mock.method(User, 'findById', () => chain({ _id: ids.user, role: changes.role || 'Advisor', accountStatus: 'Active', inAdvisingSystem: true,
    email: changes.role === 'Student' ? 's@student.guc.edu.eg' : 'a@guc.edu.eg', authVersion: 0 }));
  t.mock.method(User, 'find', filter => chain(filter.role === 'Coordinator'
    ? [{ _id: ids.user }] : [{ _id: ids.user, fullName: 'Advisor' }]));
  t.mock.method(Notification, 'create', async (rows, options) => {
    assert.equal(options.session, session); notices.push(...rows); return rows;
  });
  t.mock.method(Student, 'findById', () => chain(state.student));
  t.mock.method(Student, 'findOne', () => chain(state.student?.studentType === 'Advising' ? state.student : null));
  t.mock.method(Student, 'find', filter => { state.studentSearch = filter; return chain([{ _id: ids.student }]); });
  t.mock.method(Schedule, 'findOne', () => chain(state.schedule)); t.mock.method(AcademicHistory, 'findOne', () => chain(state.history));
  t.mock.method(Course, 'find', () => chain(state.catalogue)); t.mock.method(Request, 'find', () => chain(state.requests));
  t.mock.method(Request, 'findById', () => chain(pending())); t.mock.method(GraduationPlan, 'find', () => chain(state.plans));
  t.mock.method(Offering, 'find', () => chain(state.offerings || [{ course: ids.course, isPublished: true, eligibleGroups: [{ major: 'CS', semester: 5 }] }]));
  t.mock.method(Payment, 'findOne', () => chain(state.payment || null)); t.mock.method(ExtraHourRequest, 'findById', () => chain(pending()));
  t.mock.method(ExtraHourRequest, 'findOne', filter => { const row = pending(); return chain(row && (!filter.student || String(filter.student) === String(row.student)) &&
    (!filter.submittedBy || String(filter.submittedBy) === String(row.submittedBy)) && (!filter.status || filter.status.$in.includes(row.status)) ? row : null); });
  t.mock.method(ExtraHourRequest, 'populate', async rows => rows);
  t.mock.method(ExtraHourRequest, 'aggregate', async pipeline => { pipelines.push(pipeline); return [{ rows: [], total: [] }]; });
  t.mock.method(ExtraHourRequest, 'create', async (rows, options) => { assert.equal(options.session, session); const docs = rows.map(row => new ExtraHourRequest({ ...row, _id: ids.request })); saved.push(...docs); return docs; });
  t.mock.method(MandatoryRemovalRequest, 'create', async (rows, options) => {
    assert.equal(options.session, session);
    return rows.map(row => new MandatoryRemovalRequest({ ...row, _id: ids.request }));
  });
  t.mock.method(ExtraHourRequest, 'findOneAndUpdate', (filter, update, options) => { assert.equal(options.session, session); const row = pending();
    if (!row || row.status !== filter.status || state.concurrentDecision) return chain(null);
    Object.assign(row, update.$set); row.__v = (row.__v || 0) + 1; return chain(row); });
  t.mock.method(History, 'create', async (rows, options) => { assert.equal(options.session, session); audit.push(...rows); });
  const seatWrites = t.mock.method(Offering.prototype, 'save', async () => { throw new Error('No seat writes allowed'); });
  const scheduleWrites = t.mock.method(Schedule.prototype, 'save', async () => { throw new Error('No schedule writes allowed'); });
  const server = createApp({ secret: 'extra-hours-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const request = async (body, path = `/students/${ids.student}/extra-hours`, method = 'POST') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() }; };
  return { state, saved, audit, pipelines, locks, notices, seatWrites, scheduleWrites, request };
}

test('REQ83 bills a whole course and derives the actual increase, with atomic request/history writes', async t => {
  const api = await endpoint(t); const response = await api.request(input());
  assert.equal(response.status, 201); assert.equal(response.body.totalHours, 4); assert.equal(response.body.additionalHours, 2);
  assert.equal(response.body.totalCost, 3200); assert.equal(response.body.eligibility.projectedTotalHours, 32);
  assert.equal(api.audit[0].action, 'ExtraHourPending'); assert.equal(api.locks.length, 1);
  assert.deepEqual(api.notices.map(row => [row.recipient, row.type]), [[ids.user, 'ExtraHourSubmitted']]);
  assert.equal(api.seatWrites.mock.callCount(), 0); assert.equal(api.scheduleWrites.mock.callCount(), 0);
});
test('REQ60 prices two core companions in one request using the saved season', async t => {
  const api = await endpoint(t, { schedule: { status: 'Draft', courses: [] } });
  api.state.catalogue[0].recommendedSemester = undefined;
  api.state.catalogue[1].recommendedSemester = 4;
  api.state.catalogue.push({ _id: ids.other, courseCode: 'RPW', title: 'Research Paper Writing' });
  const secondCourse = '888888888888888888888888';
  api.state.catalogue.push({ ...api.state.catalogue[0], _id: secondCourse, courseCode: 'CSEN502' });
  api.state.offerings = [ids.course, secondCourse].map(course => ({ course, isPublished: true, eligibleGroups: [{ major: 'CS', semester: 5 }] }));
  api.state.history.records = [ids.base, ids.other].map(course => ({ course, resultStatus: 'Passed' }));
  const body = { items: [...input().items, { course: secondCourse, hours: 4 }], bachelorCompanions: true };
  const missing = await api.request(body);
  assert.equal(missing.status, 409);
  assert.match(missing.body.message, /bachelor project season/i);

  api.state.schedule.bachelorSeason = 'Spring';
  const result = await api.request(body);
  assert.equal(result.status, 201, result.body.message);
  assert.equal(result.body.items.length, 2);
  assert.equal(result.body.totalHours, 8);
  assert.equal(result.body.totalCost, 6400);
  assert.equal(result.body.eligibility.projectedTotalHours, 8);
  assert.equal(result.body.additionalHours, 0);
});
test('REQ120 notifies Coordinators only after an eligible mandatory-course removal is submitted', async t => {
  const api = await endpoint(t);
  const path = `/students/${ids.student}/mandatory-removals`;
  const body = { course: ids.course, reasonCode: 'FirstMakeup', reason: 'First makeup is available' };
  assert.equal((await api.request(body, path)).status, 409);
  assert.deepEqual(api.notices, []);
  api.state.history.records = [{ course: ids.course, resultStatus: 'Failed', attemptType: 'Regular' }];
  assert.equal((await api.request(body, path)).status, 201);
  assert.deepEqual(api.notices.map(notice => [notice.recipient, notice.type]), [[ids.user, 'MandatoryRemovalSubmitted']]);
});
test('REQ83 rejects arbitrary partial credits, tampering and unnecessary overload requests', async t => {
  const api = await endpoint(t);
  for (const body of [input(3), input(0), input(-1), input('4'), input(0.001), { ...input(), totalCost: 1 },
    { items: [{ course: ids.course, hours: 4, pricePerHour: 1 }] }, { items: [{ course: ids.course, hours: 4 }, { course: ids.course, hours: 4 }] }]) assert.equal((await api.request(body)).status, 400);
  api.state.schedule.courses = []; const result = await api.request(input()); assert.equal(result.status, 409); assert.match(result.body.message, /no extra-hours request/);
});
test('REQ83 a six-credit repeated course costs EGP6000; its two-hour allowance increase is separate', async t => {
  const api = await endpoint(t); api.state.catalogue[0].credits = 6; api.state.catalogue[1].credits = 26; api.state.history.records = [{ course: ids.course, resultStatus: 'Failed' }];
  const result = await api.request(input(6)); assert.equal(result.status, 201); assert.equal(result.body.totalHours, 6); assert.equal(result.body.additionalHours, 2); assert.equal(result.body.totalCost, 6000);
});
test('REQ83 validates GPA boundary, full-load maximum, graduation evidence, prerequisites and publication', async t => {
  const api = await endpoint(t); api.state.history.cumulativeGPA = 3.7; assert.equal((await api.request(input())).status, 409);
  api.state.history.cumulativeGPA = 3.69; api.state.catalogue[0].credits = 6; assert.equal((await api.request(input(6))).status, 409);
  const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 6); api.state.plans = [{ _id: ids.other, status: 'Accepted', terms: [{ term: { termEnd: end } }] }];
  assert.equal((await api.request(input(6))).status, 201);
  api.state.catalogue[0].prerequisites = [ids.other]; assert.equal((await api.request(input(6))).status, 409);
  api.state.catalogue[0].prerequisites = []; api.state.offerings = []; assert.equal((await api.request(input(6))).status, 409);
  const now = new Date('2030-01-10T00:00:00Z'); const plan = value => ({ status: 'Accepted', terms: [{ term: { termEnd: value } }] });
  assert(graduationEvidence([plan('2031-01-10T00:00:00Z')], now).withinOneYear);
  assert.equal(graduationEvidence([plan('2031-01-10T00:00:00.001Z')], now).withinOneYear, false);
});
test('REQ84–86 combine literal ID search, Advisor, decision, option/status and stable pagination', async t => {
  const api = await endpoint(t, { role: 'Coordinator' });
  const result = await api.request(null, `/extra-hours-requests?search=64-%5B&advisor=${ids.user}&decision=Approved&settlementOption=Deferred&settlementStatus=Deferred&page=2`, 'GET');
  assert.equal(result.status, 200); assert(api.state.studentSearch.studentId.test('64-[')); assert(!api.state.studentSearch.studentId.test('64-x'));
  const pipeline = api.pipelines[0]; assert.equal(String(pipeline[0].$match.submittedBy), ids.user);
  assert.deepEqual(pipeline.find(stage => stage.$match?.coordinatorDecision).$match, { coordinatorDecision: 'Approved', settlementStage: 'Deferred', settlementOption: 'Deferred' });
  assert.equal(pipeline.at(-1).$facet.rows[0].$skip, 25); assert.equal(pipeline.at(-1).$facet.rows[1].$limit, 25);
  for (const query of [{ advisor: 'bad' }, { page: '0' }, { decision: 'Paid' }, { settlementStatus: 'invalid' }, { search: { $ne: '' } }, { search: 'x'.repeat(101) }, { unknown: '1' }]) assert.throws(() => parseQuery(query));
  assert(pipelineFor({}, parseQuery({ settlementOption: 'None' })).some(stage => stage.$match?.$or));
});
test('REQ84/88 details enforce Coordinator/all, Advisor/own and student/own approved visibility', async t => {
  const coordinator = await endpoint(t, { role: 'Coordinator', requests: [pendingRequest()] });
  const detail = await coordinator.request(null, `/extra-hours-requests/${ids.request}`, 'GET'); assert.equal(detail.status, 200); assert.equal(detail.body.review.canApprove, true);
  const student = await endpoint(t, { role: 'Student', requests: [pendingRequest()] }); assert.equal((await student.request(null, `/extra-hours-requests/${ids.request}`, 'GET')).status, 404);
  student.state.requests[0].status = 'Approved'; const approved = await student.request(null, `/extra-hours-requests/${ids.request}`, 'GET');
  assert.equal(approved.status, 200); assert.equal(approved.body.review, null); assert.equal(approved.body.request.settlementStage, 'AwaitingPaymentChoice');
  student.state.requests[0].student = ids.other; assert.equal((await student.request(null, `/extra-hours-requests/${ids.request}`, 'GET')).status, 404);
  const advisor = await endpoint(t, { role: 'Advisor', requests: [{ ...pendingRequest(), submittedBy: ids.other }] }); assert.equal((await advisor.request(null, `/extra-hours-requests/${ids.request}`, 'GET')).status, 404);
});
test('REQ87 approval records pricing, eligibility and note without activating hours or moving courses/seats', async t => {
  const api = await endpoint(t, { role: 'Coordinator', requests: [pendingRequest()] }); const result = await api.request(decision('Approved'), decisionPath);
  assert.equal(result.status, 200); assert.equal(api.state.requests[0].decision, 'Approved'); assert.equal(api.state.requests[0].additionalHours, 2);
  assert.equal(api.audit[0].action, 'ExtraHourApproved'); assert.equal(api.state.requests[0].settlementStatus, 'Pending'); assert.equal(api.state.requests[0].__v, 1);
  assert.deepEqual(api.notices.map(row => [row.recipient, row.type]), [[ids.other, 'ExtraHourApproved']]);
  const rules = calculate(api.state.student, api.state.history, api.state.catalogue, api.state.requests, api.state.schedule); assert.equal(rules.approvedHours, 0); assert.deepEqual(rules.approvedCourses, []);
  assert.equal(api.seatWrites.mock.callCount(), 0); assert.equal(api.scheduleWrites.mock.callCount(), 0); assert.equal((await api.request(decision('Rejected'), decisionPath)).status, 409);
});
test('REQ87 blocks missing notes, role bypass, stale cost/version and concurrent decisions', async t => {
  const api = await endpoint(t, { role: 'Coordinator', requests: [pendingRequest()] });
  assert.equal((await api.request({ ...decision('Approved'), responseNote: ' ' }, decisionPath)).status, 400);
  assert.equal((await api.request({ ...decision('Approved'), expectedVersion: 7 }, decisionPath)).status, 409);
  assert.equal((await api.request({ ...decision('Approved'), expectedTotalCost: 1 }, decisionPath)).status, 409);
  api.state.concurrentDecision = true; assert.equal((await api.request(decision('Approved'), decisionPath)).status, 409); assert.equal(api.audit.length, 0);
  for (const role of ['Advisor', 'Student', 'Administrator']) assert.equal((await (await endpoint(t, { role })).request(decision('Approved'), decisionPath)).status, 403);
});
test('REQ87 invalid partial legacy requests can be rejected but cannot be approved', async t => {
  const api = await endpoint(t, { role: 'Coordinator', requests: [{ ...pendingRequest(), items: [{ course: ids.course, hours: 2 }] }] });
  assert.equal((await api.request(decision('Approved'), decisionPath)).status, 400); assert.equal((await api.request(decision('Rejected'), decisionPath)).status, 200);
  assert.equal(api.state.requests[0].responseNote, 'Reviewed for testing');
  assert.deepEqual(api.notices.map(row => [row.recipient, row.type]), [[ids.other, 'ExtraHourRejected']]);
});
test('REQ87 rechecks GPA; approved courses and hours become usable only after payment/deferral', async t => {
  const api = await endpoint(t, { role: 'Coordinator', requests: [pendingRequest()] }); api.state.history.cumulativeGPA = 3.7;
  assert.equal((await api.request(decision('Approved'), decisionPath)).status, 409); api.state.history.cumulativeGPA = 2;
  const request = { ...pendingRequest(), status: 'Approved', additionalHours: 2 };
  let rules = { ...calculate(api.state.student, api.state.history, api.state.catalogue, [request]), catalogue: api.state.catalogue, requests: [request] };
  assert.throws(() => applySelectionRules({ rules, entries: [{ course: ids.base }, { course: ids.course }] }), /payment|allowed/);
  for (const status of ['Paid', 'Deferred']) { request.status = status; rules = { ...calculate(api.state.student, api.state.history, api.state.catalogue, [request]), catalogue: api.state.catalogue, requests: [request] };
    assert.equal(rules.approvedHours, 2); assert.equal(applySelectionRules({ rules, entries: [{ course: ids.base }, { course: ids.course }] }).length, 2); }
});
test('REQ86/88 settlement outcomes preserve approval and student-list ownership', async t => {
  for (const status of ['Paid', 'Deferred', 'Refunded', 'Cancelled']) assert.equal(decisionOf({ status }), 'Approved');
  assert.equal(settlementOf({ status: 'AwaitingPayment', settlementStatus: 'Pending' }, { status: 'Failed' }), 'Failed'); assert.equal(settlementOf({ status: 'Deferred' }), 'Deferred');
  const api = await endpoint(t, { role: 'Student' }); assert.equal((await api.request(null, '/extra-hours-requests', 'GET')).status, 200);
  assert.equal(String(api.pipelines[0][0].$match.student), ids.student); assert(api.pipelines[0][0].$match.status.$in.includes('Approved')); assert(!api.pipelines[0][0].$match.status.$in.includes('Pending'));
  assert.equal((await api.request(null, `/extra-hours-requests?advisor=${ids.other}`, 'GET')).status, 403);
});
