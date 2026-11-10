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

test('REQ40 slot-change requests on an isolated MongoDB', {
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

    async function person(key, name, role, profile) {
      const email = role === 'Student' ? `${key}.slotcr@student.guc.edu.eg` : `${key}.slotcr@guc.edu.eg`;
      const user = await User.create({ fullName: name, email, password: PASSWORD, role });
      const student = profile ? await StudentProfile.create({ user: user._id, faculty: 'MET', major: 'CS', currentSemester: 3, ...profile }) : null;
      return { key, name, email, user, student };
    }
    const advisor = await person('advisor', 'Dr Slot Advisor', 'Advisor');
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
    const seatCounts = async () => JSON.stringify((await CourseOffering.find().sort({ _id: 1 }).lean()).map(offering => offering.slots.map(s => [s.slotId, s.assignedCount, s.maxCapacity])));
    const initialSeats = await seatCounts();
    const scheduleFor = who => Schedule.findOne({ student: who.student._id }).lean();

    async function reset() {
      await Request.deleteMany({});
      await RequestHistory.deleteMany({});
      await Schedule.bulkWrite(initialSchedules.map(doc => ({ replaceOne: { filter: { _id: doc._id }, replacement: doc } })));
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
    for (const who of [A, B, N, advisor]) {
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
