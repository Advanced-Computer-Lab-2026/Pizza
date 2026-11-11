const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const RequestHistory = require('../models/RequestHistory');
const { Request, SlotChangeRequest } = require('../models/Request');
const createApp = require('../app');

// REQ 40 end to end through the real routes on a dedicated, throwaway MongoDB replica set.
// Opt-in only: RUN_ISOLATED_DB_TEST=1 and SLOT_CHANGE_TEST_MONGO_URI (never the application database).

const PASSWORD = 'SlotChangeTest123!';
const FUTURE = new Date('2099-12-31');

test('REQ40-48 slot-change requests on an isolated MongoDB', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.SLOT_CHANGE_TEST_MONGO_URI,
  timeout: 300000
}, async t => {
  assert.notEqual(process.env.SLOT_CHANGE_TEST_MONGO_URI, process.env.MONGO_URI, 'The test database must not be the application database.');
  const ownerToken = randomUUID();
  const databaseName = 'pizza_slot_change_test_' + ownerToken.replaceAll('-', '').slice(0, 16);
  let owned = false;
  let server;

  try {
    await mongoose.connect(process.env.SLOT_CHANGE_TEST_MONGO_URI, { dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token: ownerToken });
    owned = true;
    for (const model of [User, AuthSession, StudentProfile, AcademicTerm, Course, CourseOffering, Schedule, Request, RequestHistory]) {
      await db.createCollection(model.collection.collectionName);
    }
    for (const model of [Request, Schedule, CourseOffering]) {
      for (const [keys, options] of model.schema.indexes()) await db.collection(model.collection.collectionName).createIndex(keys, options);
    }

    // ---------- Fixture ----------
    const term = await AcademicTerm.create({
      year: 2026, season: 'Winter', termCode: 'SLOTCR', termStart: new Date('2000-01-01'), termEnd: FUTURE,
      teachingStart: new Date('2000-01-01'), teachingEnd: FUTURE, advisingDeadline: FUTURE, swapDeadline: FUTURE
    });
    const course = (code, title) => Course.create({ courseCode: code, title, credits: 4, courseType: 'Core', major: 'MET', recommendedSemester: 3, offeringSeason: 'Winter' });
    const csen = await course('CSEN301', 'Data Structures and Algorithms');
    const math = await course('MATH301', 'Mathematics III');
    const math103 = await Course.create({ courseCode: 'MATH103', title: 'Maths', credits: 8, courseType: 'Core', major: 'MET', recommendedSemester: 1, offeringSeason: 'Winter' });
    const slot = (slotId, type, groupNumber, day, startTime, endTime, assignedCount) => ({ slotId, type, groupNumber, maxCapacity: 30, assignedCount,
      meetings: [{ day, startTime, endTime, room: `R-${slotId}` }] });
    const csenOffering = await CourseOffering.create({ course: csen._id, term: term._id, section: 'A', isPublished: true, eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [
      slot('L1', 'Lecture', 1, 'Sunday', '08:30', '10:00', 1), slot('L2', 'Lecture', 2, 'Monday', '08:30', '10:00', 0),
      slot('T1', 'Tutorial', 1, 'Sunday', '10:15', '11:45', 1), slot('T2', 'Tutorial', 2, 'Monday', '10:15', '11:45', 0),
      slot('B1', 'Lab', 1, 'Sunday', '12:00', '13:30', 1), slot('B2', 'Lab', 2, 'Monday', '12:00', '13:30', 0)
    ] });
    const mathOffering = await CourseOffering.create({ course: math._id, term: term._id, section: 'A', isPublished: true, eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [
      slot('M-L1', 'Lecture', 1, 'Tuesday', '08:30', '10:00', 1), slot('M-T1', 'Tutorial', 1, 'Tuesday', '10:15', '11:45', 1)
    ] });
    const math103Offering = await CourseOffering.create({ course: math103._id, term: term._id, section: 'A', isPublished: true, eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [
      slot('M103-L1', 'Lecture', 1, 'Tuesday', '08:30', '10:00', 3), slot('M103-L2', 'Lecture', 2, 'Wednesday', '08:30', '10:00', 0),
      slot('M103-T1', 'Tutorial', 1, 'Tuesday', '10:15', '11:45', 3), slot('M103-T2', 'Tutorial', 2, 'Wednesday', '10:15', '11:45', 0)
    ] });

    async function person(key, name, role, profile) {
      const email = role === 'Student' ? `${key}.slotcr@student.guc.edu.eg` : `${key}.slotcr@guc.edu.eg`;
      const user = await User.create({ fullName: name, email, password: PASSWORD, role });
      const student = profile ? await StudentProfile.create({ user: user._id, faculty: 'MET', major: 'CS', currentSemester: 3, ...profile }) : null;
      return { key, name, email, user, student };
    }
    const advisor = await person('advisor', 'Dr Slot Advisor', 'Advisor');
    const coordinator = await person('coord', 'Prof Slot Coordinator', 'Coordinator');
    const A = await person('aya', 'Aya Advising', 'Student', { studentId: '94-00001', studentType: 'Advising', assignedAdvisor: advisor.user._id });
    const B = await person('bilal', 'Bilal Advising', 'Student', { studentId: '94-00002', studentType: 'Advising', assignedAdvisor: advisor.user._id });
    const N = await person('nada', 'Nada Normal', 'Student', { studentId: '94-00003', studentType: 'Normal' });

    // Completed schedules marked Ready for Student Review (REQ 80) for this exact version.
    const readySchedule = (who, courses) => Schedule.create({
      student: who.student._id, term: term._id, scheduleType: 'Advising', status: 'ReadyForReview', version: 2,
      reviewValidation: { version: 2, validatedAt: new Date(), validatedBy: advisor.user._id, requiredCourses: courses.map(item => item.course), blockingIssues: [] },
      courses: courses.map(item => ({ ...item, category: 'Regular' })), lastUpdatedBy: advisor.user._id
    });
    const scheduleOf = {
      aya: await readySchedule(A, [{ course: csen._id, offering: csenOffering._id, lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' }]),
      bilal: await readySchedule(B, [{ course: math._id, offering: mathOffering._id, lectureSlotId: 'M-L1', tutorialSlotId: 'M-T1' }])
    };
    const initialSchedules = await Schedule.find().lean();
    const initialOfferings = await CourseOffering.find().lean();
    const seatCounts = async () => JSON.stringify((await CourseOffering.find().sort({ _id: 1 }).lean()).map(offering => offering.slots.map(s => [s.slotId, s.assignedCount, s.maxCapacity])));
    const initialSeats = await seatCounts();
    const scheduleFor = who => Schedule.findOne({ student: who.student._id }).lean();

    async function reset() {
      await Request.deleteMany({});
      await RequestHistory.deleteMany({});
      await Schedule.bulkWrite(initialSchedules.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc } })));
      await CourseOffering.bulkWrite(initialOfferings.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc } })));
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: FUTURE } });
    }

    // ---------- HTTP ----------
    server = createApp({ secret: 'slot-change-integration-secret-at-least-32-chars', rateLimit: false }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function call(who, method, route, body) {
      const response = await fetch(base + route, {
        method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', ...(who?.cookie ? { Cookie: who.cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    }
    for (const who of [A, B, N, advisor, coordinator]) {
      const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
        body: JSON.stringify({ email: who.email, password: PASSWORD }) });
      assert.equal(response.status, 200, `login ${who.email}`);
      who.cookie = response.headers.get('set-cookie').split(';')[0];
    }
    const view = who => call(who, 'GET', '/schedules/me');
    // Builds the body exactly as the form does, from the student's own schedule view.
    async function bodyFor(who, type, note) {
      const { body } = await view(who);
      const option = body.schedule.slotChange.options.find(item => item.type === type);
      return { scheduleId: String(body.schedule.slotChange.scheduleId), expectedVersion: body.schedule.version, course: option.course,
        componentType: option.type, offering: option.offering, fromSlotId: option.slotId, ...(note === undefined ? {} : { preferenceNote: note }) };
    }
    const submit = (who, body) => call(who, 'POST', '/schedules/me/slot-changes', body);

    await t.test('REQ40 the student sees exactly their assigned groups, the deadline and no pending flags', async () => {
      await reset();
      const { status, body } = await view(A);
      assert.equal(status, 200);
      const { slotChange } = body.schedule;
      assert.equal(String(slotChange.scheduleId), String(scheduleOf.aya._id));
      assert.equal(new Date(slotChange.deadline).getTime(), FUTURE.getTime());
      assert.deepEqual(slotChange.options.map(o => [o.courseCode, o.type, o.slotId, o.groupNumber, o.pendingRequest]),
        [['CSEN301', 'Lecture', 'L1', 1, false], ['CSEN301', 'Tutorial', 'T1', 1, false], ['CSEN301', 'Lab', 'B1', 1, false]]);
      assert.deepEqual(slotChange.options[0].meetings, [{ day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'R-L1' }]);
      assert.ok(!JSON.stringify(body).includes('MATH301'), 'another student\'s courses are not listed');
    });

    for (const [type, slotId, note, storedNote] of [
      ['Lecture', 'L1', '  Prefer group 2 on Monday  ', 'Prefer group 2 on Monday'],
      ['Tutorial', 'T1', '', undefined],
      ['Lab', 'B1', undefined, undefined]
    ]) {
      await t.test(`REQ40 submits a ${type.toLowerCase()} change request without changing the schedule or seats`, async () => {
        await reset();
        const before = await scheduleFor(A);
        const result = await submit(A, await bodyFor(A, type, note));
        assert.equal(result.status, 201, JSON.stringify(result.body));
        assert.match(result.body.message, /stays in place/);
        assert.deepEqual([result.body.request.componentType, result.body.request.fromSlotId, result.body.request.status, result.body.request.courseCode],
          [type, slotId, 'Pending', 'CSEN301']);
        assert.equal(result.body.request.preferenceNote, storedNote || '');

        const stored = await SlotChangeRequest.find().lean();
        assert.equal(stored.length, 1);
        const [request] = stored;
        assert.equal(request.requestType, 'SlotChange');
        assert.equal(String(request.student), String(A.student._id));
        assert.equal(String(request.submittedBy), String(A.user._id));
        assert.equal(String(request.term), String(term._id));
        assert.equal(String(request.course), String(csen._id));
        assert.equal(String(request.offering), String(csenOffering._id));
        assert.deepEqual([request.componentType, request.fromSlotId, request.status, request.preferenceNote], [type, slotId, 'Pending', storedNote]);
        assert.equal(request.toSlotId, undefined, 'the student cannot choose the replacement');
        assert.equal(await RequestHistory.countDocuments({ request: request._id, action: 'SlotChangePending', performedBy: A.user._id }), 1);

        assert.deepEqual(await scheduleFor(A), before, 'the assigned slot, status and version are unchanged');
        assert.equal(await seatCounts(), initialSeats, 'no seat count changes');
        const options = (await view(A)).body.schedule.slotChange.options;
        assert.deepEqual(options.filter(o => o.pendingRequest).map(o => o.type), [type]);
      });
    }

    await t.test('REQ40 one pending request per component; other components and later requests are allowed', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture', 'first'))).status, 201);
      const duplicate = await submit(A, await bodyFor(A, 'Lecture', 'second'));
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.message, 'You already have a pending change request for the CSEN301 lecture.');
      assert.equal((await submit(A, await bodyFor(A, 'Tutorial'))).status, 201, 'a different component can be requested');
      assert.equal(await SlotChangeRequest.countDocuments({ componentType: 'Lecture' }), 1);
      await SlotChangeRequest.updateOne({ componentType: 'Lecture' }, { $set: { status: 'Rejected' } });
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201, 'a resolved request does not block a new one');
      assert.equal(await SlotChangeRequest.countDocuments({ status: 'Pending' }), 2);
    });

    await t.test('REQ40 concurrent duplicate submissions create exactly one request', async () => {
      await reset();
      const body = await bodyFor(A, 'Lab', 'race');
      const results = await Promise.all([1, 2, 3, 4].map(() => submit(A, body)));
      assert.deepEqual(results.map(r => r.status).sort(), [201, 409, 409, 409], JSON.stringify(results.map(r => r.body)));
      assert.equal(await SlotChangeRequest.countDocuments(), 1);
      assert.equal(await seatCounts(), initialSeats);
    });

    await t.test('REQ40 is blocked unless the schedule is Ready for Student Review', async () => {
      for (const status of ['Draft', 'Reopened', 'Processed', 'PendingApproval', 'ReadyToProcess']) {
        await reset();
        const body = await bodyFor(A, 'Lecture');
        await Schedule.updateOne({ _id: scheduleOf.aya._id }, { $set: { status } });
        const result = await submit(A, body);
        assert.equal(result.status, 409, status);
        assert.equal(result.body.message, 'Slot changes can only be requested while your schedule is ready for student review.', status);
        assert.equal((await view(A)).body.schedule?.slotChange, undefined, `${status}: no form is offered`);
      }
      await reset();
      const body = await bodyFor(A, 'Lecture');
      await Schedule.updateOne({ _id: scheduleOf.aya._id }, { $set: { 'reviewValidation.version': 1 } });
      const unvalidated = await submit(A, body);
      assert.equal(unvalidated.status, 409);
      assert.equal(unvalidated.body.message, 'Your completed schedule is not available for review.');
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await t.test('REQ40 is blocked after the advising deadline', async () => {
      await reset();
      const body = await bodyFor(A, 'Lecture');
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60000) } });
      const result = await submit(A, body);
      assert.equal(result.status, 409);
      assert.equal(result.body.message, 'The advising deadline has passed. Slot-change requests are closed.');
      assert.equal((await view(A)).body.schedule.slotChange, undefined, 'the form is no longer offered');
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await t.test('REQ40 a student cannot submit a request for another student', async () => {
      await reset();
      const bilalBody = await bodyFor(B, 'Lecture');
      const before = JSON.stringify([await scheduleFor(A), await scheduleFor(B)]);
      // Another student's schedule ID is reported as not found.
      const foreign = await submit(A, { ...bilalBody, expectedVersion: 2 });
      assert.equal(foreign.status, 404);
      assert.equal(foreign.body.message, 'Your schedule was not found. Refresh it and try again.');
      assert.ok(!JSON.stringify(foreign.body).includes('MATH301'));
      // Another student's course and group on the student's own schedule are not theirs.
      const own = await bodyFor(A, 'Lecture');
      const mixed = await submit(A, { ...own, course: bilalBody.course, offering: bilalBody.offering, fromSlotId: bilalBody.fromSlotId });
      assert.equal(mixed.status, 409);
      // Naming another student in the body is refused outright.
      assert.equal((await submit(A, { ...own, student: String(B.student._id) })).status, 400);
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
      assert.equal(JSON.stringify([await scheduleFor(A), await scheduleFor(B)]), before);
    });

    await t.test('REQ40 rejects a course, component or group that is not assigned in the schedule', async () => {
      await reset();
      const own = await bodyFor(A, 'Lecture');
      const cases = [
        ['unassigned group of an assigned course', { fromSlotId: 'L2' }],
        ['group that does not exist', { fromSlotId: 'L9' }],
        ['component type that does not match the group', { componentType: 'Tutorial' }],
        ['course not in the schedule', { course: String(math._id) }],
        ['offering of another course', { offering: String(mathOffering._id) }]
      ];
      for (const [name, change] of cases) {
        const result = await submit(A, { ...own, ...change });
        assert.equal(result.status, 409, `${name}: ${JSON.stringify(result.body)}`);
        assert.equal(result.body.message, 'The selected course group is not assigned in your current schedule.', name);
      }
      for (const componentType of ['Seminar', 'LECTURE', '', null]) {
        const result = await submit(A, { ...own, componentType });
        assert.equal(result.status, 400, String(componentType));
        assert.equal(result.body.message, 'Select a valid component type: Lecture, Tutorial or Lab.');
      }
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
    });

    await t.test('REQ40 rejects stale schedule versions, other roles and signed-out users', async () => {
      await reset();
      const own = await bodyFor(A, 'Lecture');
      const stale = await submit(A, { ...own, expectedVersion: 1 });
      assert.equal(stale.status, 409);
      assert.match(stale.body.message, /Your schedule changed/);
      assert.equal((await submit(N, own)).status, 403, 'normal students cannot request slot changes');
      assert.equal((await submit(advisor, own)).status, 403);
      assert.equal((await submit(null, own)).status, 401);
      assert.equal(await SlotChangeRequest.countDocuments(), 0);
      assert.equal(await seatCounts(), initialSeats);
      assert.deepEqual(await scheduleFor(A), initialSchedules.find(doc => String(doc._id) === String(scheduleOf.aya._id)));
    });

    // ================= REQ 41 =================
    const listFor = (who, query = '') => call(who, 'GET', `/schedules/me/slot-changes${query}`);
    // Existing request records used by workflow and history checks.
    const decided = (who, fields) => SlotChangeRequest.create({
      student: who.student._id, term: term._id, submittedBy: who.user._id, course: csen._id, offering: csenOffering._id, ...fields
    });
    const storedState = async () => JSON.stringify([await Request.find().sort({ _id: 1 }).lean(), await RequestHistory.find().sort({ _id: 1 }).lean(),
      await Schedule.find().sort({ _id: 1 }).lean(), await seatCounts()]);

    await t.test('REQ41 a student with no requests sees an empty list with a message', async () => {
      await reset();
      const result = await listFor(A);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.requests, []);
      assert.equal(result.body.message, 'You have not submitted any slot-change requests yet.');
    });

    await t.test('REQ41 shows the student\'s own pending request exactly as stored', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture', '  Prefer group 2 on Monday '))).status, 201);
      const stored = await SlotChangeRequest.findOne().lean();
      const { body } = await listFor(A);
      assert.equal(body.requests.length, 1);
      const [item] = body.requests;
      assert.equal(item.id, String(stored._id));
      assert.deepEqual([item.status, item.componentType, item.course.courseCode, item.course.title], ['Pending', 'Lecture', 'CSEN301', 'Data Structures and Algorithms']);
      assert.deepEqual(item.currentSlot, { slotId: 'L1', groupNumber: 1, available: true, meetings: [{ day: 'Sunday', startTime: '08:30', endTime: '10:00', room: 'R-L1' }] });
      assert.equal(item.preferenceNote, 'Prefer group 2 on Monday');
      assert.equal(new Date(item.submittedAt).getTime(), new Date(stored.submittedAt).getTime());
      assert.deepEqual([item.replacementSlot, item.response, item.resolvedAt], [null, null, null]);
      assert.deepEqual(item.term, { termCode: 'SLOTCR', season: 'Winter', year: 2026 });
      assert.equal(body.message, null);
    });

    await t.test('REQ41 shows approved, rejected and withdrawn requests with the replacement and staff response', async () => {
      await reset();
      const day = n => new Date(Date.UTC(2026, 10, n));
      const approved = await decided(A, { componentType: 'Tutorial', fromSlotId: 'T1', status: 'Approved', approvedSlotId: 'T2',
        responseNote: 'Moved you to tutorial group 2.', resolvedBy: advisor.user._id, resolvedAt: day(4), submittedAt: day(3), preferenceNote: 'Monday please' });
      const rejected = await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: 'Rejected', responseNote: 'Lab group 2 is full.',
        resolvedBy: coordinator.user._id, resolvedAt: day(6), submittedAt: day(5) });
      const silent = await decided(A, { componentType: 'Lecture', fromSlotId: 'L1', status: 'Rejected', resolvedBy: advisor.user._id, resolvedAt: day(2), submittedAt: day(1) });
      const withdrawn = await decided(A, { componentType: 'Lecture', fromSlotId: 'L1', status: 'Withdrawn', resolvedBy: A.user._id, resolvedAt: day(8), submittedAt: day(7) });
      const missingReplacement = await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: 'Approved', resolvedBy: advisor.user._id, resolvedAt: day(10), submittedAt: day(9) });
      await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: 'Cancelled', submittedAt: day(11) }); // not a slot-change status

      const { status, body } = await listFor(A);
      assert.equal(status, 200);
      const ids = [missingReplacement, withdrawn, rejected, approved, silent].map(request => String(request._id));
      assert.deepEqual(body.requests.map(item => item.id), ids, 'newest first; other statuses are not listed');
      const byId = Object.fromEntries(body.requests.map(item => [item.id, item]));

      const a = byId[approved._id];
      assert.deepEqual([a.status, a.componentType, a.currentSlot.groupNumber, a.preferenceNote], ['Approved', 'Tutorial', 1, 'Monday please']);
      assert.deepEqual(a.replacementSlot, { slotId: 'T2', groupNumber: 2, available: true, meetings: [{ day: 'Monday', startTime: '10:15', endTime: '11:45', room: 'R-T2' }] });
      assert.deepEqual(a.response, { note: 'Moved you to tutorial group 2.', respondedAt: day(4).toISOString(), responderRole: 'Advisor', responderName: 'Dr Slot Advisor' });

      const r = byId[rejected._id];
      assert.deepEqual([r.status, r.replacementSlot, r.response.note, r.response.responderRole, r.response.responderName],
        ['Rejected', null, 'Lab group 2 is full.', 'Coordinator', 'Prof Slot Coordinator']);
      assert.equal(byId[silent._id].response.note, null, 'a missing response note stays empty');

      const w = byId[withdrawn._id];
      assert.deepEqual([w.status, w.response, w.replacementSlot], ['Withdrawn', null, null]);
      assert.equal(w.resolvedAt, day(8).toISOString());
      assert.equal(byId[missingReplacement._id].replacementSlot, null, 'no replacement is invented when none was recorded');
      assert.ok(!JSON.stringify(body).includes(A.email), 'no account details are returned');
    });

    await t.test('REQ41 a student sees only their own requests', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture', 'note from Aya'))).status, 201);
      assert.equal((await submit(B, await bodyFor(B, 'Tutorial', 'note from Bilal'))).status, 201);
      for (const [who, other, code, note] of [[A, B, 'CSEN301', 'note from Aya'], [B, A, 'MATH301', 'note from Bilal']]) {
        const forged = await listFor(who, `?student=${other.student._id}&studentId=${other.student.studentId}`);
        assert.equal(forged.status, 200);
        assert.equal(forged.body.requests.length, 1, 'a supplied student is ignored');
        assert.deepEqual([forged.body.requests[0].course.courseCode, forged.body.requests[0].preferenceNote], [code, note]);
        const text = JSON.stringify(forged.body);
        for (const secret of [other.name, other.email, other.student.studentId, String(other.student._id)]) assert.ok(!text.includes(secret), secret);
      }
    });

    await t.test('REQ41 rejects signed-out users, staff roles and normal students', async () => {
      await reset();
      assert.equal((await listFor(null)).status, 401);
      for (const who of [advisor, coordinator]) assert.equal((await listFor(who)).status, 403, who.key);
      const normal = await listFor(N);
      assert.equal(normal.status, 403);
      assert.equal(normal.body.message, 'Only advising students can view slot-change requests.');
    });

    await t.test('REQ41 viewing never changes requests, schedules or seats, whatever the schedule state', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lab', 'x'))).status, 201);
      await decided(A, { componentType: 'Lecture', fromSlotId: 'L1', status: 'Approved', approvedSlotId: 'L2', resolvedBy: advisor.user._id, resolvedAt: new Date() });
      const before = await storedState();
      for (let i = 0; i < 3; i++) assert.equal((await listFor(A)).status, 200);
      assert.equal(await storedState(), before, 'nothing was written');
      // The list stays available after the schedule leaves review or the deadline passes.
      await Schedule.updateOne({ _id: scheduleOf.aya._id }, { $set: { status: 'Processed' } });
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60000) } });
      assert.equal((await listFor(A)).body.requests.length, 2);
    });

    // ================= REQ 42 =================
    const withdraw = (who, requestId) => call(who, 'POST', `/schedules/me/slot-changes/${requestId}/withdraw`, {});

    await t.test("REQ42 withdraws the student's own pending request without changing the schedule or seats", async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture', 'Prefer Monday'))).status, 201);
      const request = await SlotChangeRequest.findOne().lean();
      const before = await scheduleFor(A);
      const result = await withdraw(A, request._id);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.message, 'Your slot-change request has been withdrawn. Your assigned group is unchanged.');
      assert.equal(result.body.request.status, 'Withdrawn');
      const stored = await SlotChangeRequest.findById(request._id).lean();
      assert.equal(stored.status, 'Withdrawn');
      assert.equal(String(stored.resolvedBy), String(A.user._id));
      assert.ok(stored.resolvedAt);
      assert.equal(await RequestHistory.countDocuments({ request: request._id, action: 'SlotChangeWithdrawn', oldStatus: 'Pending', newStatus: 'Withdrawn' }), 1);
      assert.deepEqual(await scheduleFor(A), before, 'the assigned slot, status and version are unchanged');
      assert.equal(await seatCounts(), initialSeats);
      // REQ 41 shows it as Withdrawn and REQ 40 lets the student request that component again.
      assert.equal((await listFor(A)).body.requests[0].status, 'Withdrawn');
      assert.equal((await view(A)).body.schedule.slotChange.options.find(o => o.type === 'Lecture').pendingRequest, false);
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
    });

    await t.test('REQ42 approved, rejected and withdrawn requests cannot be withdrawn', async () => {
      await reset();
      for (const [status, message] of [
        ['Approved', 'This slot-change request has already been approved and cannot be withdrawn.'],
        ['Rejected', 'This slot-change request has already been rejected and cannot be withdrawn.'],
        ['Withdrawn', 'This slot-change request has already been withdrawn.']
      ]) {
        const request = await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status, resolvedBy: advisor.user._id, resolvedAt: new Date() });
        const before = await storedState();
        const result = await withdraw(A, request._id);
        assert.equal(result.status, 409, status);
        assert.equal(result.body.message, message);
        assert.equal(await storedState(), before, `${status}: nothing was written`);
      }
    });

    await t.test('REQ42 concurrent withdrawals succeed exactly once', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Tutorial'))).status, 201);
      const request = await SlotChangeRequest.findOne().lean();
      const results = await Promise.all([1, 2, 3, 4].map(() => withdraw(A, request._id)));
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409, 409, 409], JSON.stringify(results.map(r => r.body)));
      assert.equal(await RequestHistory.countDocuments({ request: request._id, action: 'SlotChangeWithdrawn' }), 1);
    });

    await t.test("REQ42 a student cannot withdraw another student's request; other roles are refused", async () => {
      await reset();
      assert.equal((await submit(B, await bodyFor(B, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne().lean();
      const foreign = await withdraw(A, request._id);
      assert.equal(foreign.status, 404);
      assert.equal(foreign.body.message, 'Slot-change request not found.');
      assert.equal((await withdraw(A, new mongoose.Types.ObjectId())).status, 404);
      assert.equal((await withdraw(N, request._id)).status, 403);
      for (const who of [advisor, coordinator]) assert.equal((await withdraw(who, request._id)).status, 403, who.key);
      assert.equal((await withdraw(null, request._id)).status, 401);
      assert.equal((await withdraw(A, 'not-an-id')).status, 400);
      assert.equal((await SlotChangeRequest.findById(request._id).lean()).status, 'Pending');
    });

    await t.test('REQ42 a pending request can still be withdrawn after the deadline', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lab'))).status, 201);
      const request = await SlotChangeRequest.findOne().lean();
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 60000) } });
      assert.equal((await withdraw(A, request._id)).status, 200);
    });

    // ================= REQ 43 =================
    const staffList = (who, query = '') => call(who, 'GET', `/schedules/slot-change-requests${query}`);
    const decide = (who, requestId, body) => call(who, 'POST', `/schedules/slot-change-requests/${requestId}/decision`, body);
    async function login(who) {
      const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
        body: JSON.stringify({ email: who.email, password: PASSWORD }) });
      assert.equal(response.status, 200, `login ${who.email}`);
      who.cookie = response.headers.get('set-cookie').split(';')[0];
    }
    const otherAdvisor = await person('advisor2', 'Dr Other Advisor', 'Advisor');
    await login(otherAdvisor);

    await t.test("REQ43 an advisor sees only their assigned students' requests; a coordinator sees all", async () => {
      await reset();
      await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: otherAdvisor.user._id } });
      try {
        assert.equal((await submit(A, await bodyFor(A, 'Lecture', 'Aya note'))).status, 201);
        assert.equal((await submit(B, await bodyFor(B, 'Tutorial', 'Bilal note'))).status, 201);
        const before = await storedState();

        const mine = await staffList(advisor);
        assert.equal(mine.status, 200);
        assert.deepEqual(mine.body.requests.map(r => r.student.studentId), ['94-00001']);
        assert.deepEqual([mine.body.total, mine.body.pending, mine.body.scope], [1, 1, 'Assigned']);
        const [row] = mine.body.requests;
        assert.deepEqual([row.student.fullName, row.course.courseCode, row.componentType, row.currentSlot.groupNumber, row.preferenceNote, row.status],
          ['Aya Advising', 'CSEN301', 'Lecture', 1, 'Aya note', 'Pending']);
        assert.deepEqual(row.advisor, { fullName: 'Dr Slot Advisor', email: advisor.email });
        assert.ok(!JSON.stringify(mine.body).includes('Bilal'), "another advisor's student is not listed");

        assert.deepEqual((await staffList(otherAdvisor)).body.requests.map(r => r.student.studentId), ['94-00002']);
        const all = await staffList(coordinator);
        assert.deepEqual(all.body.requests.map(r => r.student.studentId).sort(), ['94-00001', '94-00002']);
        assert.deepEqual([all.body.total, all.body.pending, all.body.scope], [2, 2, 'All']);
        assert.equal(await storedState(), before, 'listing writes nothing');

        // Reassignment (REQ 14) moves the student's requests to the new advisor's list.
        await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: advisor.user._id } });
        assert.equal((await staffList(advisor)).body.total, 2);
        assert.equal((await staffList(otherAdvisor)).body.total, 0);
        assert.match((await staffList(otherAdvisor)).body.message, /No slot-change requests/);
      } finally {
        await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: advisor.user._id } });
      }
    });

    await t.test('REQ43 pending requests come first, then newest first, across pages', async () => {
      await reset();
      const day = n => new Date(Date.UTC(2026, 9, 1) + n * 3600000);
      const statuses = ['Approved', 'Rejected', 'Withdrawn'];
      for (let i = 0; i < 27; i++) {
        await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: i < 3 ? 'Pending' : statuses[i % 3], submittedAt: day(i),
          ...(i < 3 ? {} : { resolvedBy: advisor.user._id, resolvedAt: day(i + 1) }) });
      }
      await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: 'Cancelled', submittedAt: day(99) }); // not a slot-change status
      const first = (await staffList(advisor)).body;
      assert.deepEqual([first.total, first.pending, first.requests.length, first.hasMore], [27, 3, 25, true]);
      assert.deepEqual(first.requests.slice(0, 3).map(r => r.status), ['Pending', 'Pending', 'Pending']);
      const times = rows => rows.map(r => new Date(r.submittedAt).getTime());
      assert.deepEqual(times(first.requests.slice(0, 3)), [day(2), day(1), day(0)].map(d => d.getTime()));
      const decidedTimes = times(first.requests.slice(3));
      assert.deepEqual(decidedTimes, [...decidedTimes].sort((a, b) => b - a));
      const second = (await staffList(advisor, '?page=2')).body;
      assert.deepEqual([second.requests.length, second.hasMore, second.page], [2, false, 2]);
      const ids = new Set([...first.requests, ...second.requests].map(r => r.id));
      assert.equal(ids.size, 27, 'no request is repeated or skipped between pages');
    });

    await t.test('REQ43 rejects signed-out users, students and invalid options', async () => {
      await reset();
      assert.equal((await staffList(null)).status, 401);
      for (const who of [A, N]) assert.equal((await staffList(who)).status, 403, who.key);
      assert.equal((await staffList(advisor, '?page=0')).status, 400);
      assert.equal((await staffList(advisor, `?advisor=${otherAdvisor.user._id}`)).status, 403);
    });

    // ================= REQ 44 =================
    const ids = body => body.requests.map(r => r.student.studentId).sort();

    await t.test('REQ44 searches by student ID, student name or course code, case-insensitively', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture', 'Aya note'))).status, 201);
      assert.equal((await submit(B, await bodyFor(B, 'Tutorial', 'Bilal note'))).status, 201);
      const before = await storedState();
      const cases = [
        ['94-00001', ['94-00001']], ['00002', ['94-00002']], ['94-0000', ['94-00001', '94-00002']],
        ['aya', ['94-00001']], ['  BILAL   advising ', ['94-00002']], ['Advising', ['94-00001', '94-00002']],
        ['CSEN301', ['94-00001']], ['csen 301', ['94-00001']], ['math301', ['94-00002']], ['301', ['94-00001', '94-00002']],
        ['nobody', []], ['.*', []], ['([', []]
      ];
      for (const [search, expected] of cases) {
        const result = await staffList(coordinator, `?search=${encodeURIComponent(search)}`);
        assert.equal(result.status, 200, search);
        assert.deepEqual(ids(result.body), expected, search);
        assert.equal(result.body.total, expected.length, search);
        if (!expected.length) assert.match(result.body.message, /^No slot-change requests match/, search);
      }
      assert.equal((await staffList(coordinator, '?search=Aya')).body.search, 'Aya');
      assert.equal(await storedState(), before, 'searching writes nothing');
    });

    await t.test("REQ44 an advisor's search never reaches students assigned to another advisor", async () => {
      await reset();
      await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: otherAdvisor.user._id } });
      try {
        assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
        assert.equal((await submit(B, await bodyFor(B, 'Tutorial'))).status, 201);
        for (const search of ['94-00002', 'Bilal', 'MATH301', 'Advising']) {
          const result = await staffList(advisor, `?search=${encodeURIComponent(search)}`);
          assert.ok(!ids(result.body).includes('94-00002'), search);
          assert.ok(!result.body.requests.some(request => request.student.fullName === 'Bilal Advising'), search);
        }
        assert.deepEqual(ids((await staffList(otherAdvisor, '?search=bilal')).body), ['94-00002']);
      } finally {
        await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: advisor.user._id } });
      }
    });

    await t.test('REQ44 search keeps pending-first order and pages through the matches', async () => {
      await reset();
      for (let i = 0; i < 26; i++) {
        await decided(A, { componentType: 'Lab', fromSlotId: 'B1', status: i === 0 ? 'Pending' : 'Rejected', submittedAt: new Date(Date.UTC(2026, 9, 1, i)),
          ...(i === 0 ? {} : { resolvedBy: advisor.user._id, resolvedAt: new Date() }) });
      }
      await decided(B, { course: math._id, offering: mathOffering._id, componentType: 'Lecture', fromSlotId: 'M-L1', status: 'Pending' });
      const first = (await staffList(coordinator, '?search=CSEN301')).body;
      assert.deepEqual([first.total, first.pending, first.requests.length, first.hasMore, first.requests[0].status], [26, 1, 25, true, 'Pending']);
      const second = (await staffList(coordinator, '?search=CSEN301&page=2')).body;
      assert.deepEqual([second.requests.length, second.hasMore], [1, false]);
      assert.ok([...first.requests, ...second.requests].every(r => r.course.courseCode === 'CSEN301'));
    });

    await t.test('REQ44 rejects over-long or non-text searches', async () => {
      await reset();
      assert.equal((await staffList(coordinator, `?search=${'x'.repeat(101)}`)).status, 400);
      assert.equal((await staffList(coordinator, '?search=a&search=b')).status, 400);
      assert.equal((await staffList(coordinator, '?search[$ne]=x')).status, 400);
    });

    // ================= REQ 45 =================
    await t.test('REQ45 course filter matches MATH103 requests and composes with the other filters', async () => {
      await reset();
      await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: otherAdvisor.user._id } });
      try {
        const mathRequest = (who, componentType, status, submittedAt) => decided(who, {
          course: math103._id, offering: math103Offering._id, componentType,
          fromSlotId: componentType === 'Lecture' ? 'M103-L1' : 'M103-T1', status, submittedAt,
          ...(status === 'Rejected' && { resolvedBy: advisor.user._id, resolvedAt: submittedAt, responseNote: 'Keep the current group.' })
        });
        await mathRequest(A, 'Lecture', 'Pending', new Date('2026-10-05T12:00:00.000Z'));
        await mathRequest(A, 'Tutorial', 'Rejected', new Date('2026-10-06T12:00:00.000Z'));
        await mathRequest(B, 'Lecture', 'Pending', new Date('2026-10-06T13:00:00.000Z'));
        await decided(A, { course: csen._id, offering: csenOffering._id, componentType: 'Lecture', fromSlotId: 'L1', status: 'Pending',
          submittedAt: new Date('2026-10-06T14:00:00.000Z') });

        const courseId = String(math103._id);
        const courseResults = await staffList(coordinator, `?course=${courseId}`);
        assert.equal(courseResults.status, 200);
        assert.equal(courseResults.body.total, 3, 'selecting MATH103 returns all three matching requests');
        assert.ok(courseResults.body.requests.every(request => request.course.courseCode === 'MATH103'), 'requests for CSEN301 are excluded');
        assert.ok(courseResults.body.filters.courses.some(course => String(course._id) === courseId), 'the dropdown option uses the Course _id');

        const pendingResults = await staffList(coordinator, `?course=${courseId}&status=Pending`);
        assert.deepEqual([pendingResults.body.total, pendingResults.body.requests.length], [2, 2]);

        const advisorResults = await staffList(coordinator, `?course=${courseId}&advisor=${advisor.user._id}`);
        assert.deepEqual(advisorResults.body.requests.map(request => request.student.studentId).sort(), ['94-00001', '94-00001']);
        const otherAdvisorResults = await staffList(coordinator, `?course=${courseId}&advisor=${otherAdvisor.user._id}`);
        assert.deepEqual(otherAdvisorResults.body.requests.map(request => request.student.studentId), ['94-00002']);

        const searchResults = await staffList(coordinator, `?course=${courseId}&search=Bilal`);
        assert.deepEqual(searchResults.body.requests.map(request => request.student.studentId), ['94-00002']);

        const dateResults = await staffList(coordinator, `?course=${courseId}&from=2026-10-06&to=2026-10-06`);
        assert.equal(dateResults.body.total, 2, 'date bounds include all and only MATH103 requests submitted that day');

        const combined = await staffList(coordinator, new URLSearchParams({ course: courseId, status: 'Rejected', advisor: String(advisor.user._id),
          search: 'Aya', from: '2026-10-06', to: '2026-10-06' }).toString().replace(/^/, '?'));
        assert.deepEqual([combined.body.total, combined.body.requests.length, combined.body.requests[0]?.course.courseCode,
          combined.body.requests[0]?.status], [1, 1, 'MATH103', 'Rejected'], 'course, status, advisor, search and dates intersect');
      } finally {
        await StudentProfile.updateOne({ _id: B.student._id }, { $set: { assignedAdvisor: advisor.user._id } });
      }
    });

    // ================= REQ 48 =================
    await t.test('REQ48 approval atomically assigns the exact group, moves both seat counts, and preserves review status', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      const before = await scheduleFor(A);
      const result = await decide(advisor, request._id, { status: 'Approved', replacementSlotId: 'L2', responseNote: '  Approved for group 2.  ' });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.deepEqual([result.body.request.status, result.body.request.approvedSlotId, result.body.request.responseNote],
        ['Approved', 'L2', 'Approved for group 2.']);

      const after = await scheduleFor(A);
      assert.deepEqual([after.status, after.version, after.courses[0].lectureSlotId], ['ReadyForReview', before.version + 1, 'L2']);
      assert.equal(after.reviewValidation.version, after.version, 'the student can still view the validated review schedule');
      assert.equal(String(after.reviewValidation.validatedBy), String(advisor.user._id));
      const savedOffering = await CourseOffering.findById(csenOffering._id).lean();
      assert.deepEqual(savedOffering.slots.filter(slot => ['L1', 'L2'].includes(slot.slotId)).map(slot => [slot.slotId, slot.assignedCount]),
        [['L1', 0], ['L2', 1]]);
      assert.equal(await RequestHistory.countDocuments({ request: request._id, action: 'SlotChangeApproved', oldStatus: 'Pending', newStatus: 'Approved', performedBy: advisor.user._id, note: 'Approved for group 2.' }), 1);
      const visible = await view(A);
      assert.equal(visible.status, 200);
      assert.equal(visible.body.schedule.status, 'ReadyForReview');
      assert.equal(visible.body.schedule.events.find(event => event.type === 'Lecture').groupNumber, 2);
    });

    await t.test('REQ48 rejection records an optional note without changing the schedule or seat counts', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Tutorial'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      const before = await storedState();
      const result = await decide(coordinator, request._id, { status: 'Rejected', responseNote: '  Please keep the current group. ' });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.deepEqual([result.body.request.status, result.body.request.responseNote], ['Rejected', 'Please keep the current group.']);
      const schedulesBefore = JSON.parse(before)[2];
      assert.deepEqual(JSON.parse(JSON.stringify(await Schedule.findById(scheduleOf.aya._id).lean())),
        schedulesBefore.find(schedule => String(schedule._id) === String(scheduleOf.aya._id)), 'rejection leaves the schedule untouched');
      assert.equal(await seatCounts(), JSON.parse(before)[3], 'rejection leaves every seat count untouched');
      assert.equal(await RequestHistory.countDocuments({ request: request._id, action: 'SlotChangeRejected', oldStatus: 'Pending', newStatus: 'Rejected', note: 'Please keep the current group.' }), 1);
    });

    await t.test('REQ48 Advisor scoping and current advising status are enforced for decisions', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      const before = await storedState();
      await StudentProfile.updateOne({ _id: A.student._id }, { $set: { assignedAdvisor: coordinator.user._id } });
      const outOfScope = await decide(advisor, request._id, { status: 'Rejected' });
      assert.equal(outOfScope.status, 404, 'an Advisor cannot decide a request outside their assignment');
      assert.equal(await storedState(), before);

      await StudentProfile.updateOne({ _id: A.student._id }, { $set: { assignedAdvisor: advisor.user._id, studentType: 'Normal' } });
      const noLongerAdvising = await decide(coordinator, request._id, { status: 'Rejected' });
      assert.equal(noLongerAdvising.status, 404, 'a Coordinator cannot decide for a student who is no longer advising');
      assert.equal(await storedState(), before);

      await StudentProfile.updateOne({ _id: A.student._id }, { $set: { studentType: 'Advising' } });
      const coordinatorDecision = await decide(coordinator, request._id, { status: 'Rejected' });
      assert.equal(coordinatorDecision.status, 200, 'a Coordinator may decide for any current advising student');
    });

    await t.test('REQ48 a history write failure rolls back the schedule, seats and request decision', async t => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      const before = await storedState();
      t.mock.method(RequestHistory, 'create', async () => { throw new Error('injected history failure'); });
      const result = await decide(advisor, request._id, { status: 'Approved', replacementSlotId: 'L2' });
      assert.equal(result.status, 500);
      assert.equal(await storedState(), before, 'all transactional writes roll back when history persistence fails');
    });

    await t.test('REQ48 approval rechecks full capacity and clashes, and leaves every write unchanged on failure', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      await CourseOffering.updateOne({ _id: csenOffering._id }, { $set: { 'slots.$[slot].maxCapacity': 0 } }, { arrayFilters: [{ 'slot.slotId': 'L2' }] });
      let before = await storedState();
      let result = await decide(advisor, request._id, { status: 'Approved', replacementSlotId: 'L2' });
      assert.equal(result.status, 409);
      assert.match(result.body.message, /no remaining seats/i);
      assert.equal(await storedState(), before, 'a full destination aborts the request, schedule, seats and audit history');

      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const clashRequest = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      await CourseOffering.updateOne({ _id: csenOffering._id }, { $set: {
        'slots.$[slot].meetings': [{ day: 'Sunday', startTime: '10:30', endTime: '11:30', room: 'R-L2' }]
      } }, { arrayFilters: [{ 'slot.slotId': 'L2' }] });
      before = await storedState();
      result = await decide(advisor, clashRequest._id, { status: 'Approved', replacementSlotId: 'L2' });
      assert.equal(result.status, 409);
      assert.match(result.body.message, /timetable clash/i);
      assert.equal(await storedState(), before, 'a timetable clash aborts every write');

      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const unknownTimetableRequest = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      await CourseOffering.updateOne({ _id: csenOffering._id }, { $set: {
        'slots.$[slot].meetings': []
      } }, { arrayFilters: [{ 'slot.slotId': 'L2' }] });
      before = await storedState();
      result = await decide(advisor, unknownTimetableRequest._id, { status: 'Approved', replacementSlotId: 'L2' });
      assert.equal(result.status, 409);
      assert.match(result.body.message, /timetable cannot be verified/i);
      assert.equal(await storedState(), before, 'unknown destination timetable prevents approval without partial writes');
    });

    await t.test('REQ48 every pending request must be resolved before the schedule can be processed', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      assert.equal((await submit(A, await bodyFor(A, 'Lab'))).status, 201);
      const lecture = await SlotChangeRequest.findOne({ componentType: 'Lecture' }).lean();
      const lab = await SlotChangeRequest.findOne({ componentType: 'Lab' }).lean();
      assert.equal((await decide(advisor, lecture._id, { status: 'Approved', replacementSlotId: 'L2' })).status, 200);
      let schedule = await scheduleFor(A);
      assert.equal(schedule.status, 'ReadyForReview');
      const processBody = { scheduleId: String(schedule._id), expectedVersion: schedule.version };
      const blocked = await call(advisor, 'POST', `/schedules/students/${A.student._id}/draft/process`, processBody);
      assert.equal(blocked.status, 409);
      assert.match(blocked.body.errors.join(' '), /pending slot-change requests/i);
      assert.equal((await decide(coordinator, lab._id, { status: 'Rejected' })).status, 200);
      schedule = await scheduleFor(A);
      assert.equal(schedule.status, 'ReadyForReview', 'decisions do not process or downgrade the review schedule');
    });

    await t.test('REQ48 a concurrent approval cannot assign the same final seat twice', async () => {
      await reset();
      // Move Bilal onto the same offering with internally consistent source-seat counts.
      const mathOfferingUpdated = await CourseOffering.findById(mathOffering._id);
      for (const slot of mathOfferingUpdated.slots) if (slot.assignedCount) slot.assignedCount--;
      await mathOfferingUpdated.save();
      const sharedOffering = await CourseOffering.findById(csenOffering._id);
      for (const id of ['L1', 'T1', 'B1']) sharedOffering.slots.find(slot => slot.slotId === id).assignedCount++;
      sharedOffering.slots.find(slot => slot.slotId === 'L2').maxCapacity = 1;
      await sharedOffering.save();
      await Schedule.updateOne({ _id: scheduleOf.bilal._id }, { $set: {
        courses: [{ course: csen._id, offering: csenOffering._id, category: 'Regular', lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' }],
        'reviewValidation.requiredCourses': [csen._id]
      } });
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      assert.equal((await submit(B, await bodyFor(B, 'Lecture'))).status, 201);
      const requests = await SlotChangeRequest.find({ componentType: 'Lecture' }).sort({ student: 1 }).lean();
      const results = await Promise.all(requests.map(request => decide(advisor, request._id, { status: 'Approved', replacementSlotId: 'L2' })));
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      assert.equal((await CourseOffering.findById(csenOffering._id).lean()).slots.find(slot => slot.slotId === 'L2').assignedCount, 1);
      assert.equal(await Schedule.countDocuments({ 'courses.lectureSlotId': 'L2' }), 1);
      assert.equal(await SlotChangeRequest.countDocuments({ status: 'Pending' }), 1);
      assert.equal(await RequestHistory.countDocuments({ action: 'SlotChangeApproved' }), 1);
    });

    await t.test('REQ48 simultaneous decisions on one request can commit only once', async () => {
      await reset();
      assert.equal((await submit(A, await bodyFor(A, 'Lecture'))).status, 201);
      const request = await SlotChangeRequest.findOne({ student: A.student._id }).lean();
      const results = await Promise.all([
        decide(advisor, request._id, { status: 'Approved', replacementSlotId: 'L2' }),
        decide(coordinator, request._id, { status: 'Rejected', responseNote: 'Concurrent decision.' })
      ]);
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
      assert.equal(await SlotChangeRequest.countDocuments({ _id: request._id, status: 'Approved' }) +
        await SlotChangeRequest.countDocuments({ _id: request._id, status: 'Rejected' }), 1);
      assert.equal(await RequestHistory.countDocuments({ request: request._id, action: { $in: ['SlotChangeApproved', 'SlotChangeRejected'] } }), 1);
      const schedule = await scheduleFor(A);
      const selectedSlot = schedule.courses[0].lectureSlotId;
      const offering = await CourseOffering.findById(csenOffering._id).lean();
      assert.equal(offering.slots.find(slot => slot.slotId === selectedSlot).assignedCount, 1);
      assert.equal(await Schedule.countDocuments({ 'courses.lectureSlotId': 'L2' }), selectedSlot === 'L2' ? 1 : 0);
    });
  } finally {
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    try {
      if (owned) {
        assert.equal(mongoose.connection.name, databaseName);
        const db = mongoose.connection.db;
        assert.ok(await db.collection('_test_owner').findOne({ token: ownerToken }), 'Refuse cleanup without the ownership marker.');
        // Delete the test data first, then a bounded drop (a local Windows test mongod can stall on drops).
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
