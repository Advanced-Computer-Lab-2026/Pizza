const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const Schedule = require('../models/Schedule');
const { Request, WholeSwapRequest } = require('../models/Request');
const createApp = require('../app');

// REQ 35 -> 36 -> 37 -> 38 end-to-end workflow through the real HTTP routes and services.
// Disabled by default. Requires a dedicated, empty MongoDB replica set (transactions), e.g.:
//   RUN_ISOLATED_DB_TEST=1 SWAP_TEST_MONGO_URI=mongodb://127.0.0.1:27017/?replicaSet=rs0 node --test tests/whole-swap-workflow.integration.test.js
// It never uses MONGO_URI, creates a uniquely named database and drops only that database.

const PASSWORD = 'SwapWorkflow123!';
const DAYS = { 1: 'Sunday', 2: 'Monday', 3: 'Tuesday', 4: 'Wednesday', 5: 'Thursday', 6: 'Saturday' };
const TIMES = {
  CSEN301: { Lecture: ['08:30', '10:00'], Tutorial: ['10:15', '11:45'], Lab: ['12:00', '13:30'] },
  MATH301: { Lecture: ['14:00', '15:30'], Tutorial: ['15:45', '17:15'] },
  ELCT301: { Lecture: ['14:00', '15:30'], Tutorial: ['15:45', '17:15'] }
};
const PREFIX = { Lecture: 'L', Tutorial: 'T', Lab: 'B' };
const FIELD = { Lecture: 'lectureSlotId', Tutorial: 'tutorialSlotId', Lab: 'labSlotId' };
const slotId = (code, type, group) => `${code}-${PREFIX[type]}${group}`;

test('REQ35-39 whole-schedule swap workflow on an isolated MongoDB', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.SWAP_TEST_MONGO_URI,
  timeout: 300000
}, async t => {
  assert.notEqual(process.env.SWAP_TEST_MONGO_URI, process.env.MONGO_URI, 'The test database must not be the application database.');
  const ownerToken = randomUUID();
  const databaseName = 'pizza_swap_workflow_test_' + ownerToken.replaceAll('-', '').slice(0, 16);
  let owned = false;
  let server;

  try {
    await mongoose.connect(process.env.SWAP_TEST_MONGO_URI, { dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token: ownerToken });
    owned = true;

    const models = [User, AuthSession, StudentProfile, AcademicTerm, Course, CourseOffering, ScheduleTemplate, Schedule, Request];
    for (const model of models) await db.createCollection(model.collection.collectionName);
    // Constraints this workflow relies on, taken from the schemas themselves: one active swap
    // request (REQ 35), one schedule per student and term, one offering per course and term,
    // unique templates. Built with the driver directly to keep setup to plain DDL commands.
    for (const model of [Request, Schedule, CourseOffering, ScheduleTemplate]) {
      for (const [keys, options] of model.schema.indexes()) await db.collection(model.collection.collectionName).createIndex(keys, options);
    }
    assert.ok((await db.collection(Request.collection.collectionName).indexes())
      .some(index => index.name === 'one_active_whole_swap_per_student_term' && index.unique && index.partialFilterExpression));

    // ---------- Fixture ----------
    const term = await AcademicTerm.create({
      year: 2026, season: 'Winter', termCode: 'SWAPWF', termStart: new Date('2000-01-01'), termEnd: new Date('2099-12-31'),
      teachingStart: new Date('2000-01-01'), teachingEnd: new Date('2099-12-31'),
      advisingDeadline: new Date('2099-12-31'), swapDeadline: new Date('2099-12-31')
    });
    const otherTerm = await AcademicTerm.create({
      year: 2091, season: 'Spring', termCode: 'SWAPWF2', termStart: new Date('2091-02-01'), termEnd: new Date('2091-06-30'),
      teachingStart: new Date('2091-02-01'), teachingEnd: new Date('2091-06-30'),
      advisingDeadline: new Date('2091-02-10'), swapDeadline: new Date('2091-02-10')
    });

    const courses = {};
    for (const [code, title] of [['CSEN301', 'Data Structures and Algorithms'], ['MATH301', 'Mathematics III'], ['ELCT301', 'Electric Circuits I']]) {
      courses[code] = await Course.create({ courseCode: code, title, credits: 4, courseType: 'Core', major: 'MET', recommendedSemester: 3, offeringSeason: 'Winter' });
    }
    // Seats taken per group before the swap: g1 = A, g2 = B and D, g3 = C.
    const seats = { 1: 1, 2: 2, 3: 1, 4: 0, 6: 0 };
    const offerings = {};
    for (const code of Object.keys(TIMES)) {
      const groups = code === 'ELCT301' ? [4] : [1, 2, 3, 4, 6];
      offerings[code] = await CourseOffering.create({
        course: courses[code]._id, term: term._id, section: 'A', isPublished: true,
        eligibleGroups: [{ major: 'CS', semester: 3 }],
        slots: groups.flatMap(group => Object.entries(TIMES[code]).map(([type, [startTime, endTime]]) => ({
          slotId: slotId(code, type, group), type, groupNumber: group, maxCapacity: 30, assignedCount: seats[group],
          meetings: [{ day: DAYS[group], startTime, endTime, room: `C${group}.${PREFIX[type]}${code.slice(-3)}` }]
        })))
      });
    }
    const entry = (code, group) => ({
      course: courses[code]._id, offering: offerings[code]._id,
      ...Object.fromEntries(Object.keys(TIMES[code]).map(type => [FIELD[type], slotId(code, type, group)]))
    });
    const standard = group => [entry('CSEN301', group), entry('MATH301', group)];
    const template = (group, extra = {}) => ScheduleTemplate.create({ term: term._id, major: 'CS', semester: 3, groupNumber: group,
      courses: standard(group), status: 'Published', ...extra });
    const templates = {
      1: await template(1), 2: await template(2), 3: await template(3),
      // Group 4 has different subjects, group 6 is unpublished, group 5 belongs to another term.
      4: await template(4, { courses: [entry('CSEN301', 4), entry('ELCT301', 4)] }),
      6: await template(6, { status: 'Draft' }),
      5: await ScheduleTemplate.create({ term: otherTerm._id, major: 'CS', semester: 3, groupNumber: 5, courses: standard(1), status: 'Published' })
    };

    async function person(key, name, role, profile) {
      const email = role === 'Student' ? `${key}.swapwf@student.guc.edu.eg` : `${key}.swapwf@guc.edu.eg`;
      const user = await User.create({ fullName: name, email, password: PASSWORD, role });
      const student = profile ? await StudentProfile.create({ user: user._id, faculty: 'MET', major: 'CS', currentSemester: 3, ...profile }) : null;
      return { key, name, email, user, student };
    }
    const A = await person('amira', 'Amira Requester', 'Student', { studentId: '93-00001', studentType: 'Normal' });
    const B = await person('bassel', 'Bassel Completer', 'Student', { studentId: '93-00002', studentType: 'Normal' });
    const C = await person('celine', 'Celine Group3', 'Student', { studentId: '93-00003', studentType: 'Normal' });
    const D = await person('dina', 'Dina Group2', 'Student', { studentId: '93-00004', studentType: 'Normal' });
    const E = await person('emad', 'Emad NoSchedule', 'Student', { studentId: '93-00005', studentType: 'Normal' });
    const F = await person('farah', 'Farah Advising', 'Student', { studentId: '93-00006', studentType: 'Advising' });
    const advisor = await person('advisor', 'Dr Advisor', 'Advisor');

    const scheduleOf = {};
    for (const [who, group] of [[A, 1], [B, 2], [C, 3], [D, 2]]) {
      scheduleOf[who.key] = await Schedule.create({
        student: who.student._id, term: term._id, scheduleType: 'Normal', status: 'Processed', groupNumber: group,
        scheduleTemplate: templates[group]._id, courses: standard(group).map(item => ({ ...item, category: 'Regular' }))
      });
    }
    const initialSchedules = await Schedule.find().lean();
    const initialSeats = JSON.stringify(await seatCounts());

    async function seatCounts() {
      const rows = await CourseOffering.find().select('slots.slotId slots.assignedCount').lean();
      return rows.flatMap(row => row.slots.map(slot => [slot.slotId, slot.assignedCount])).sort();
    }

    // Restores the fixture before every scenario.
    async function reset() {
      await WholeSwapRequest.deleteMany({});
      await Schedule.bulkWrite(initialSchedules.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc } })));
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { swapDeadline: new Date('2099-12-31') } });
    }
    const expireDeadline = () => AcademicTerm.updateOne({ _id: term._id }, { $set: { swapDeadline: new Date(Date.now() - 60000) } });
    const scheduleFor = who => Schedule.findOne({ student: who.student._id, term: term._id }).lean();

    // ---------- HTTP ----------
    const app = createApp({ secret: 'swap-workflow-integration-secret-at-least-32-chars', rateLimit: false });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function call(who, method, route, body) {
      const response = await fetch(base + route, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', ...(who?.cookie ? { Cookie: who.cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    }
    for (const who of [A, B, C, D, E, F, advisor]) {
      const response = await fetch(base + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
        body: JSON.stringify({ email: who.email, password: PASSWORD })
      });
      assert.equal(response.status, 200, `login ${who.email}`);
      who.cookie = response.headers.get('set-cookie').split(';')[0];
    }
    const submit = (who, desiredGroups, extra = {}) => call(who, 'POST', '/schedules/me/swap-requests', { desiredGroups, ...extra });
    const complete = (who, id) => call(who, 'POST', `/schedules/me/open-swap-requests/${id}/complete`);
    const openFor = who => call(who, 'GET', '/schedules/me/open-swap-requests');
    const historyFor = who => call(who, 'GET', '/schedules/me/swap-requests');
    const withdraw = (who, id) => call(who, 'POST', `/schedules/me/swap-requests/${id}/withdraw`);
    const identityOf = who => [who.name, who.email, who.student?.studentId, String(who.user._id), String(who.student?._id)].filter(Boolean);
    const assertNoIdentity = (body, who) => {
      const text = JSON.stringify(body);
      for (const secret of [...identityOf(who), String(scheduleOf[who.key]?._id)]) assert.ok(!text.includes(secret), `must not reveal ${secret}`);
    };
    const pendingCount = () => WholeSwapRequest.countDocuments({ status: 'Pending' });

    // ================= REQ 35 =================
    await t.test('REQ35 rejects signed-out users, staff and advising students', async () => {
      await reset();
      assert.equal((await submit(null, [2])).status, 401);
      assert.equal((await submit(advisor, [2])).status, 403);
      const advising = await submit(F, [2]);
      assert.equal(advising.status, 403);
      assert.equal(advising.body.message, 'Only normal students can submit whole-schedule swap requests.');
      assert.equal(await WholeSwapRequest.countDocuments(), 0);
    });

    await t.test('REQ35 destination page shows the current group, eligible groups and submission state', async () => {
      await reset();
      const { status, body } = await call(A, 'GET', '/schedules/me/swap-destinations');
      assert.equal(status, 200);
      assert.equal(body.currentGroup, 1);
      assert.deepEqual(body.groups.map(group => group.groupNumber), [2, 3], 'only same-term, same-subject, published groups');
      assert.equal(body.submission.canSubmit, true);
      assert.equal(body.submission.activeRequest, null);
      assert.ok(body.submission.swapDeadline);
    });

    await t.test('REQ35 stores the server-side current group and complete schedule, ignoring client values', async () => {
      await reset();
      const before = await scheduleFor(A);
      const result = await submit(A, [3, '2'], { currentGroup: 9, studentId: B.student.studentId, student: String(B.student._id) });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      assert.equal(result.body.request.status, 'Open');
      assert.equal(result.body.request.currentGroup, '1');
      assert.deepEqual(result.body.request.desiredGroups, ['2', '3']);

      const stored = await WholeSwapRequest.find().lean();
      assert.equal(stored.length, 1);
      const [request] = stored;
      assert.equal(request.requestType, 'WholeSwap');
      assert.equal(request.status, 'Pending');
      assert.equal(String(request.student), String(A.student._id));
      assert.equal(String(request.submittedBy), String(A.user._id));
      assert.equal(String(request.term), String(term._id));
      assert.equal(String(request.currentSchedule), String(before._id));
      assert.equal(request.currentGroup, '1');
      assert.deepEqual(request.desiredGroups, ['2', '3']);
      assert.ok(Date.now() - new Date(request.submittedAt).getTime() < 60000);
      assert.deepEqual(request.currentCourses.map(item => ({ ...item, course: String(item.course), offering: String(item.offering) })),
        before.courses.map(item => ({ course: String(item.course), offering: String(item.offering),
          ...Object.fromEntries(['lectureSlotId', 'tutorialSlotId', 'labSlotId'].filter(field => item[field]).map(field => [field, item[field]])) })));

      const after = await scheduleFor(A);
      assert.equal(after.groupNumber, 1);
      assert.equal(after.status, 'Processed', 'submission does not change the processed schedule');
      assert.equal(after.version, before.version);
      assert.deepEqual(after.courses, before.courses);

      const page = (await call(A, 'GET', '/schedules/me/swap-destinations')).body;
      assert.equal(page.submission.canSubmit, false);
      assert.equal(page.submission.activeRequest.id, String(request._id));
      assert.deepEqual(page.submission.activeRequest.desiredGroups, ['2', '3']);
    });

    await t.test('REQ35 rejects invalid or ineligible desired groups without creating a request', async () => {
      await reset();
      const cases = [
        [undefined, 400], [[], 400], ['2', 400], [[1.5], 400], [[0], 400], [[-2], 400], [['two'], 400], [[null], 400],
        [[2, 2], 400], [[2, '2'], 400],
        [[1], 400], // own group
        [[4], 409], // different subjects
        [[5], 409], // group from another term
        [[6], 409], // unpublished template
        [[99], 409], // no such group
        [[2, 4], 409] // one invalid group rejects the whole request
      ];
      for (const [desiredGroups, expected] of cases) {
        const result = await call(A, 'POST', '/schedules/me/swap-requests', desiredGroups === undefined ? {} : { desiredGroups });
        assert.equal(result.status, expected, `${JSON.stringify(desiredGroups)} -> ${JSON.stringify(result.body)}`);
        assert.ok(result.body.message);
      }
      assert.equal(await WholeSwapRequest.countDocuments(), 0);
    });

    await t.test('REQ35 allows only one active request', async () => {
      await reset();
      assert.equal((await submit(A, [2])).status, 201);
      const second = await submit(A, [3]);
      assert.equal(second.status, 409);
      assert.match(second.body.message, /Only one active request/);
      assert.equal(await WholeSwapRequest.countDocuments({ student: A.student._id }), 1);
    });

    await t.test('REQ35 concurrent submissions create exactly one request', async () => {
      await reset();
      const results = await Promise.all([submit(A, [2]), submit(A, [3]), submit(A, [2, 3]), submit(A, [2])]);
      assert.equal(results.filter(result => result.status === 201).length, 1, JSON.stringify(results.map(result => result.status)));
      assert.ok(results.filter(result => result.status !== 201).every(result => result.status === 409));
      assert.equal(await WholeSwapRequest.countDocuments({ student: A.student._id, status: 'Pending' }), 1);
    });

    await t.test('REQ35 the database rejects a second active request for the same student and term', async () => {
      await reset();
      const doc = { student: A.student._id, term: term._id, submittedBy: A.user._id, currentGroup: '1', desiredGroups: ['2'] };
      await WholeSwapRequest.create({ ...doc, status: 'Withdrawn' });
      await WholeSwapRequest.create({ ...doc, status: 'Pending' });
      await assert.rejects(WholeSwapRequest.create({ ...doc, status: 'Pending' }), error => error.code === 11000);
      await WholeSwapRequest.create({ ...doc, status: 'Pending', term: otherTerm._id }); // another term is independent
    });

    await t.test('REQ35 rejects submission after the swap deadline', async () => {
      await reset();
      await expireDeadline();
      const result = await submit(A, [2]);
      assert.equal(result.status, 409);
      assert.match(result.body.message, /deadline/);
      assert.equal(await WholeSwapRequest.countDocuments(), 0);
      const page = (await call(A, 'GET', '/schedules/me/swap-destinations')).body;
      assert.equal(page.submission.canSubmit, false);
      assert.match(page.submission.reason, /deadline/);
    });

    await t.test('REQ35 requires an eligible processed schedule', async () => {
      await reset();
      const none = await submit(E, [2]);
      assert.equal(none.status, 409);
      assert.equal(none.body.message, 'Your processed standard schedule is not available yet.');

      await Schedule.updateOne({ _id: scheduleOf.amira._id }, { $set: { status: 'SwapCompleted' } });
      const swapped = await submit(A, [2]);
      assert.equal(swapped.status, 409);
      assert.equal(swapped.body.message, 'You have already completed a whole-schedule swap this term.');

      await reset();
      await Schedule.updateOne({ _id: scheduleOf.amira._id }, { $unset: { 'courses.0.labSlotId': '' } });
      const incomplete = await submit(A, [2]);
      assert.equal(incomplete.status, 409);
      assert.match(incomplete.body.message, /incomplete or conflicting/);
      assert.equal(await WholeSwapRequest.countDocuments(), 0);
    });

    // ================= REQ 36 =================
    await t.test('REQ36 shows a real request anonymously to eligible students only', async () => {
      await reset();
      assert.equal((await submit(A, [2])).status, 201);
      const forB = await openFor(B);
      assert.equal(forB.status, 200);
      assert.equal(forB.body.requests.length, 1);
      const [listed] = forB.body.requests;
      assert.equal(listed.currentGroup, 1);
      assert.deepEqual(listed.desiredGroups, ['2']);
      assert.deepEqual(listed.courseCodes, ['CSEN301', 'MATH301']);
      assert.equal(listed.schedule.events.length, 5, 'complete lecture, tutorial and lab schedule');
      assert.ok(listed.schedule.events.every(event => event.day === 'Sunday'));
      assertNoIdentity(forB.body, A);
      assert.equal((await openFor(D)).body.requests.length, 1, 'every student in a desired group sees it');
      assert.equal((await openFor(C)).body.requests.length, 0, 'group 3 is not a desired group');
      assert.equal((await openFor(A)).body.requests.length, 0, 'own request is excluded');
      assert.equal((await openFor(E)).body.requests.length, 0);
      assert.equal((await openFor(F)).status, 403);
    });

    await t.test('REQ36 hides open requests after the deadline', async () => {
      await reset();
      assert.equal((await submit(A, [2])).status, 201);
      await expireDeadline();
      const forB = await openFor(B);
      assert.equal(forB.status, 200);
      assert.deepEqual(forB.body.requests, []);
      assert.match(forB.body.message, /deadline/);
    });

    await t.test('REQ36 hides a request whose schedule changed after submission', async () => {
      await reset();
      assert.equal((await submit(A, [2])).status, 201);
      await Schedule.updateOne({ _id: scheduleOf.amira._id }, { $set: { 'courses.0.lectureSlotId': slotId('CSEN301', 'Lecture', 3) } });
      assert.equal((await openFor(B)).body.requests.length, 0);
    });

    // ================= REQ 37 =================
    await t.test('REQ37 completes a real request and exchanges every slot atomically', async () => {
      await reset();
      const submitted = await submit(A, [2, 3]);
      assert.equal(submitted.status, 201);
      assert.equal((await submit(B, [3])).status, 201, 'B has their own open request');
      const before = { a: await scheduleFor(A), b: await scheduleFor(B), d: await scheduleFor(D) };

      const result = await complete(B, submitted.body.request.id);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.newGroup, 1);

      const after = { a: await scheduleFor(A), b: await scheduleFor(B), d: await scheduleFor(D) };
      for (const [mine, theirs, group, tpl] of [['a', 'b', 2, templates[2]], ['b', 'a', 1, templates[1]]]) {
        assert.equal(after[mine].groupNumber, group);
        assert.equal(String(after[mine].scheduleTemplate), String(tpl._id), 'template link follows the group');
        assert.equal(after[mine].status, 'SwapCompleted');
        assert.equal(after[mine].version, before[mine].version + 1);
        assert.equal(after[mine].courses.length, before[mine].courses.length);
        after[mine].courses.forEach((item, index) => {
          const original = before[mine].courses[index];
          const other = before[theirs].courses.find(candidate => String(candidate.course) === String(item.course));
          assert.equal(String(item.course), String(original.course), 'registered subjects are unchanged');
          assert.equal(String(item.offering), String(original.offering));
          assert.equal(item.category, original.category);
          for (const field of ['lectureSlotId', 'tutorialSlotId', 'labSlotId']) assert.equal(item[field], other[field], field);
        });
      }
      assert.deepEqual(after.d, before.d, 'other students are untouched');
      assert.equal(JSON.stringify(await seatCounts()), initialSeats, 'seat counts are unchanged by a one-for-one exchange');

      const completed = await WholeSwapRequest.findById(submitted.body.request.id).lean();
      assert.equal(completed.status, 'Completed');
      assert.equal(String(completed.resolvedBy), String(B.user._id));
      assert.ok(completed.resolvedAt);
      const bOwn = await WholeSwapRequest.findOne({ student: B.student._id }).lean();
      assert.equal(bOwn.status, 'Withdrawn', 'the completing student\'s outdated open request is closed');
      assert.match(bOwn.responseNote, /Closed automatically/);
      assert.equal(await pendingCount(), 0);
      assert.equal((await openFor(D)).body.requests.length, 0, 'no longer open');
    });

    await t.test('REQ37 route rejects invalid IDs, signed-out users, staff and advising students', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      assert.equal((await complete(B, 'not-an-id')).status, 400);
      assert.equal((await complete(null, body.request.id)).status, 401);
      assert.equal((await complete(advisor, body.request.id)).status, 403);
      assert.equal((await complete(F, body.request.id)).status, 403);
      assert.equal((await WholeSwapRequest.findById(body.request.id)).status, 'Pending');
    });

    await t.test('REQ37 rejects requests that are no longer open or eligible without changing anything', async () => {
      const snapshot = async () => JSON.stringify([await scheduleFor(A), await scheduleFor(B), await scheduleFor(C)]);
      const scenarios = [
        ['already completed', async id => { assert.equal((await complete(B, id)).status, 200); return D; }],
        ['withdrawn', async id => { await WholeSwapRequest.updateOne({ _id: id }, { $set: { status: 'Withdrawn' } }); return B; }],
        ['requester completing own request', async () => A],
        ['viewer group not desired', async () => C],
        ['deadline passed', async () => { await expireDeadline(); return B; }],
        ['requester schedule changed since submission', async () => {
          await Schedule.updateOne({ _id: scheduleOf.amira._id }, { $set: { 'courses.0.lectureSlotId': slotId('CSEN301', 'Lecture', 3) } });
          return B;
        }]
      ];
      for (const [name, prepare] of scenarios) {
        await reset();
        const { body } = await submit(A, [2]);
        const viewer = await prepare(body.request.id);
        const before = await snapshot();
        const result = await complete(viewer, body.request.id);
        assert.equal(result.status, 409, `${name}: ${JSON.stringify(result.body)}`);
        assert.equal(await snapshot(), before, `${name}: no partial change`);
      }
    });

    await t.test('REQ37 concurrent completions by two eligible students have exactly one winner', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      const results = await Promise.all([complete(B, body.request.id), complete(D, body.request.id)]);
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      const [a, b, d] = [await scheduleFor(A), await scheduleFor(B), await scheduleFor(D)];
      assert.equal(a.groupNumber, 2);
      assert.deepEqual([b.groupNumber, d.groupNumber].sort(), [1, 2], 'exactly one of them moved to group 1');
      assert.equal([b, d].filter(schedule => schedule.version === 2).length, 1);
      assert.equal(JSON.stringify(await seatCounts()), initialSeats);
      assert.equal((await WholeSwapRequest.findById(body.request.id)).status, 'Completed');
    });

    await t.test('REQ37 rolls back both schedules when a later step fails', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      const before = JSON.stringify([await scheduleFor(A), await scheduleFor(B)]);
      const original = WholeSwapRequest.updateOne;
      WholeSwapRequest.updateOne = async () => { throw new Error('simulated failure after both schedule updates'); };
      let failed;
      try {
        failed = await complete(B, body.request.id);
      } finally {
        WholeSwapRequest.updateOne = original;
      }
      assert.equal(failed.status, 500);
      assert.equal(JSON.stringify([await scheduleFor(A), await scheduleFor(B)]), before, 'no schedule was changed');
      assert.equal((await WholeSwapRequest.findById(body.request.id)).status, 'Pending');
      assert.equal((await complete(B, body.request.id)).status, 200, 'the request is still completable afterwards');
    });

    // ================= REQ 38 =================
    await t.test('REQ38 shows both sides of a real completed swap without identities', async () => {
      await reset();
      const { body } = await submit(A, [2, 3]);
      assert.equal((await submit(B, [3])).status, 201);
      assert.equal((await complete(B, body.request.id)).status, 200);

      const forA = await historyFor(A);
      assert.equal(forA.status, 200);
      assert.equal(forA.body.requests.length, 1);
      const mine = forA.body.requests[0];
      assert.deepEqual([mine.relation, mine.status, mine.currentGroup, mine.desiredGroups], ['Submitted', 'Completed', '1', ['2', '3']]);
      assert.deepEqual(mine.outcome, { fromGroup: '1', toGroup: '2' });
      assert.equal(mine.term.termCode, 'SWAPWF');
      assert.ok(mine.submittedAt && mine.resolvedAt);
      assert.deepEqual(mine.groups.map(group => [group.groupNumber, group.role, group.schedule?.events.length]),
        [['1', 'Current', 5], ['2', 'Desired', 5], ['3', 'Desired', 5]]);
      assertNoIdentity(forA.body, B);

      const forB = await historyFor(B);
      assert.equal(forB.body.requests.length, 2);
      const byRelation = Object.fromEntries(forB.body.requests.map(item => [item.relation, item]));
      assert.equal(byRelation.CompletedByYou.status, 'Completed');
      assert.deepEqual(byRelation.CompletedByYou.outcome, { fromGroup: '2', toGroup: '1' });
      assert.equal(byRelation.CompletedByYou.note, null);
      assert.equal(byRelation.Submitted.status, 'Withdrawn');
      assert.match(byRelation.Submitted.note, /Closed automatically/);
      assertNoIdentity(forB.body, A);

      assert.deepEqual((await historyFor(D)).body.requests, []);
      const empty = await historyFor(E);
      assert.equal(empty.status, 200);
      assert.deepEqual(empty.body.requests, []);
      assert.ok(empty.body.message);
      assert.equal((await historyFor(advisor)).status, 403);
      assert.equal((await historyFor(F)).status, 403);
      assert.equal((await historyFor(null)).status, 401);
    });

    await t.test('REQ38 shows a real open request, then Expired after the deadline', async () => {
      await reset();
      assert.equal((await submit(A, [2])).status, 201);
      assert.equal((await historyFor(A)).body.requests[0].status, 'Open');
      await expireDeadline();
      assert.equal((await historyFor(A)).body.requests[0].status, 'Expired');
    });

    // ================= REQ 39 =================
    await t.test('REQ39 withdraws the student\'s own open request and leaves the schedule untouched', async () => {
      await reset();
      const { body } = await submit(A, [2, 3]);
      const before = await scheduleFor(A);
      assert.equal((await openFor(B)).body.requests.length, 1);

      const result = await withdraw(A, body.request.id);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.message, 'Your whole-schedule swap request has been withdrawn.');
      assert.equal(result.body.request.status, 'Withdrawn');

      const stored = await WholeSwapRequest.findById(body.request.id).lean();
      assert.equal(stored.status, 'Withdrawn');
      assert.equal(String(stored.resolvedBy), String(A.user._id));
      assert.ok(Date.now() - new Date(stored.resolvedAt).getTime() < 60000);
      assert.equal(stored.responseNote, undefined);
      assert.equal(stored.currentGroup, '1', 'the request record itself is kept');
      assert.deepEqual(stored.desiredGroups, ['2', '3']);
      assert.deepEqual(await scheduleFor(A), before, 'the processed schedule is not changed');

      assert.equal((await openFor(B)).body.requests.length, 0, 'no longer offered to other students');
      const [item] = (await historyFor(A)).body.requests;
      assert.deepEqual([item.status, item.relation, item.note], ['Withdrawn', 'Submitted', null]);
      assert.ok(item.resolvedAt);
      const page = (await call(A, 'GET', '/schedules/me/swap-destinations')).body;
      assert.equal(page.submission.canSubmit, true, 'a new request can be submitted again');
      assert.equal(page.submission.activeRequest, null);
      assert.equal((await submit(A, [3])).status, 201);
      assert.equal(await WholeSwapRequest.countDocuments({ student: A.student._id }), 2);
    });

    await t.test('REQ39 rejects invalid IDs, signed-out users, staff, advising students and other students', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      assert.equal((await withdraw(A, 'not-an-id')).status, 400);
      assert.equal((await withdraw(null, body.request.id)).status, 401);
      assert.equal((await withdraw(advisor, body.request.id)).status, 403);
      assert.equal((await withdraw(F, body.request.id)).status, 403);
      for (const other of [B, C, E]) {
        const result = await withdraw(other, body.request.id);
        assert.equal(result.status, 404, `${other.key}: ${JSON.stringify(result.body)}`);
        assert.equal(result.body.message, 'Swap request not found.', 'same answer as for a missing request');
        assertNoIdentity(result.body, A);
      }
      const missing = await withdraw(A, new mongoose.Types.ObjectId().toString());
      assert.deepEqual([missing.status, missing.body.message], [404, 'Swap request not found.']);
      const stored = await WholeSwapRequest.findById(body.request.id).lean();
      assert.equal(stored.status, 'Pending');
      assert.equal(stored.resolvedAt, undefined);
    });

    await t.test('REQ39 completed, withdrawn and expired requests cannot be withdrawn', async () => {
      const scenarios = [
        ['completed', async id => { assert.equal((await complete(B, id)).status, 200); }, /already been completed/, 'Completed'],
        ['already withdrawn', async id => { assert.equal((await withdraw(A, id)).status, 200); }, /already been withdrawn/, 'Withdrawn'],
        ['expired by the deadline', async () => { await expireDeadline(); }, /expired/, 'Pending'],
        ['stored as Expired', async id => { await WholeSwapRequest.updateOne({ _id: id }, { $set: { status: 'Expired' } }); }, /expired/, 'Expired']
      ];
      for (const [name, prepare, pattern, storedStatus] of scenarios) {
        await reset();
        const { body } = await submit(A, [2]);
        await prepare(body.request.id);
        const before = JSON.stringify([await WholeSwapRequest.findById(body.request.id).lean(), await scheduleFor(A), await scheduleFor(B)]);
        const result = await withdraw(A, body.request.id);
        assert.equal(result.status, 409, `${name}: ${JSON.stringify(result.body)}`);
        assert.match(result.body.message, pattern, name);
        const after = JSON.stringify([await WholeSwapRequest.findById(body.request.id).lean(), await scheduleFor(A), await scheduleFor(B)]);
        assert.equal(after, before, `${name}: nothing changes`);
        assert.equal((await WholeSwapRequest.findById(body.request.id)).status, storedStatus);
      }
    });

    await t.test('REQ39 a request closed automatically by REQ 37 cannot be withdrawn again', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      const own = await submit(B, [3]);
      assert.equal((await complete(B, body.request.id)).status, 200);
      const result = await withdraw(B, own.body.request.id);
      assert.equal(result.status, 409);
      assert.match(result.body.message, /already been withdrawn/);
      assert.match((await WholeSwapRequest.findById(own.body.request.id)).responseNote, /Closed automatically/, 'the original note is kept');
    });

    await t.test('REQ39 a withdrawn request can no longer be completed', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      assert.equal((await withdraw(A, body.request.id)).status, 200);
      const before = JSON.stringify([await scheduleFor(A), await scheduleFor(B)]);
      assert.equal((await complete(B, body.request.id)).status, 409);
      assert.equal(JSON.stringify([await scheduleFor(A), await scheduleFor(B)]), before);
      assert.equal((await WholeSwapRequest.findById(body.request.id)).status, 'Withdrawn');
    });

    await t.test('REQ39 concurrent withdrawals of the same request have exactly one success', async () => {
      await reset();
      const { body } = await submit(A, [2]);
      const results = await Promise.all([1, 2, 3, 4].map(() => withdraw(A, body.request.id)));
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409, 409, 409]);
      assert.ok(results.filter(result => result.status === 409).every(result => /already been withdrawn/.test(result.body.message)));
      assert.equal((await WholeSwapRequest.findById(body.request.id)).status, 'Withdrawn');
    });

    await t.test('REQ39 a withdrawal racing a completion leaves one consistent outcome', async () => {
      for (let round = 0; round < 5; round++) {
        await reset();
        const { body } = await submit(A, [2]);
        const [withdrawal, completion] = await Promise.all([withdraw(A, body.request.id), complete(B, body.request.id)]);
        assert.deepEqual([withdrawal.status, completion.status].sort(), [200, 409],
          `round ${round}: ${JSON.stringify([withdrawal.body, completion.body])}`);
        const stored = await WholeSwapRequest.findById(body.request.id).lean();
        const [a, b] = [await scheduleFor(A), await scheduleFor(B)];
        if (withdrawal.status === 200) {
          assert.equal(stored.status, 'Withdrawn');
          assert.deepEqual([a.groupNumber, a.status, b.groupNumber, b.status], [1, 'Processed', 2, 'Processed'], 'no swap was applied');
        } else {
          assert.equal(stored.status, 'Completed');
          assert.match(withdrawal.body.message, /already been completed/);
          assert.deepEqual([a.groupNumber, a.status, b.groupNumber, b.status], [2, 'SwapCompleted', 1, 'SwapCompleted']);
        }
        assert.equal(JSON.stringify(await seatCounts()), initialSeats);
      }
    });
  } finally {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    try {
      if (owned) {
        assert.equal(mongoose.connection.name, databaseName);
        const db = mongoose.connection.db;
        assert.ok(await db.collection('_test_owner').findOne({ token: ownerToken }), 'Refuse cleanup without the ownership marker.');
        // Remove every test document first (plain writes), then drop the uniquely named
        // database. On a local Windows test mongod the drop can stall, so it is bounded and
        // reported instead of hanging the run; the data is already gone at that point.
        for (const { name } of await db.listCollections().toArray()) {
          if (name !== '_test_owner') await db.collection(name).deleteMany({});
        }
        const dropped = await Promise.race([
          db.dropDatabase().then(() => true),
          new Promise(resolve => setTimeout(() => resolve(false), 10000).unref())
        ]);
        if (!dropped) console.warn(`Test data was deleted, but dropping ${databaseName} did not finish in 10s; drop it manually if it remains.`);
      }
    } finally {
      await mongoose.connection.close(true);
    }
  }
});
