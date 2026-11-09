// Opt-in, real MongoDB transactions in a fresh database; never use the application database.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const History = require('../models/AcademicHistory');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const { saveAdvisingDraft } = require('../services/advisingDraftSchedule');

test('real transactions protect final seats, group changes, removals and rollback', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1', timeout: 120000
}, async t => {
  const ownerToken = randomUUID();
  const databaseName = `pizza_slot_test_${ownerToken.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  try {
    assert(process.env.MONGO_URI, 'Configure MONGO_URI for the opt-in isolated integration test.');
    await mongoose.connect(process.env.MONGO_URI, { dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    assert.match(databaseName, /^pizza_slot_test_[a-f0-9]{16}$/);
    const database = mongoose.connection.db;
    assert.equal((await database.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await database.collection('_test_owner').insertOne({ token: ownerToken }); owned = true;
    await Promise.all([Offering.createCollection(), Schedule.createCollection(), Term.createCollection()]);
    await Promise.all([Offering.createIndexes(), Schedule.createIndexes(), Term.createIndexes()]);
    const users = await User.create([
      { fullName: 'Test Advisor', email: 'slot.advisor@guc.edu.eg', password: 'SlotTestPassword123!', role: 'Advisor' },
      { fullName: 'Test Student A', email: 'slot.a@student.guc.edu.eg', password: 'SlotTestPassword123!', role: 'Student' },
      { fullName: 'Test Student B', email: 'slot.b@student.guc.edu.eg', password: 'SlotTestPassword123!', role: 'Student' }
    ], { ordered: true });
    const term = await Term.create({ year: 2026, season: 'Winter', termCode: 'SLOT_TEST', termStart: '2000-01-01', termEnd: '2099-12-31', teachingStart: '2000-01-01', teachingEnd: '2099-12-31', advisingDeadline: '2099-12-31', swapDeadline: '2099-12-31' });
    const course = await Course.create({ courseCode: 'SLOT101', title: 'Slot integration course', credits: 3, courseType: 'Core', major: 'MET', recommendedSemester: 3, offeringSeason: 'Winter' });
    const profiles = await Student.create(users.slice(1).map((user, index) => ({ user: user._id, studentId: `90-0000${index + 1}`, studentType: 'Advising', faculty: 'MET', major: 'CS', currentSemester: 3, assignedAdvisor: users[0]._id })), { ordered: true });
    await History.create(profiles.map(student => ({ student: student._id, cumulativeGPA: 2.5, records: [{ course: course._id, term: term._id, attemptType: 'Regular', resultStatus: 'Failed', creditsEarned: 0 }] })), { ordered: true });
    const slot = (slotId, type, groupNumber, day, startTime, endTime, maxCapacity = 1) => ({ slotId, type, groupNumber, maxCapacity, assignedCount: 0, meetings: [{ day, startTime, endTime, room: `Test-${slotId}` }] });
    const offering = await Offering.create({ course: course._id, term: term._id, section: '1', isPublished: true, instructors: [users[0]._id], eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [
      slot('L1', 'Lecture', 1, 'Monday', '08:00', '09:00'),
      slot('L2', 'Lecture', 2, 'Tuesday', '08:00', '09:00'),
      slot('T1', 'Tutorial', 1, 'Wednesday', '10:00', '11:00', 2),
      slot('TCLASH', 'Tutorial', 2, 'Tuesday', '08:30', '09:30', 2),
      slot('B1', 'Lab', 1, 'Thursday', '12:00', '13:00', 2)
    ] });
    const entry = slots => ({ course: String(course._id), offering: String(offering._id), ...slots });
    const save = async (student, slots) => {
      const previous = await Schedule.findOne({ student: student._id, term: term._id }).lean();
      return saveAdvisingDraft({ studentId: String(student._id), userId: users[0]._id,
        body: { ...(previous ? { expectedVersion: previous.version } : {}), courses: [entry(slots)] } });
    };
    const counts = async () => Object.fromEntries((await Offering.findById(offering._id).lean()).slots.map(s => [s.slotId, s.assignedCount]));
    let winner, loser;
    await t.test('two simultaneous assignments cannot both reserve the same final seat', async () => {
      const outcomes = await Promise.allSettled(profiles.map(student => save(student, { lectureSlotId: 'L1' })));
      assert.equal(outcomes.filter(o => o.status === 'fulfilled').length, 1);
      const failure = outcomes.find(o => o.status === 'rejected').reason; assert.equal(failure.status, 409);
      assert.equal((await counts()).L1, 1); assert.equal(await Schedule.countDocuments(), 1);
      const index = outcomes.findIndex(o => o.status === 'fulfilled'); winner = profiles[index]; loser = profiles[1 - index];
    });
    await t.test('changing groups releases the old seat and reserves the new one', async () => {
      await save(winner, { lectureSlotId: 'L2' });
      assert.deepEqual(await counts(), { L1: 0, L2: 1, T1: 0, TCLASH: 0, B1: 0 });
      await save(loser, { lectureSlotId: 'L1' });
    });
    await t.test('a failed move into a full group preserves the old assignment and both counters', async () => {
      const before = await Schedule.findOne({ student: winner._id }).lean();
      await assert.rejects(save(winner, { lectureSlotId: 'L1' }), e => e.status === 409);
      const after = await Schedule.findOne({ student: winner._id }).lean();
      assert.equal(after.version, before.version); assert.equal(after.courses[0].lectureSlotId, 'L2');
      assert.equal((await counts()).L1, 1); assert.equal((await counts()).L2, 1);
    });
    await t.test('overlaps reject the complete change without modifying any seat', async () => {
      const before = await counts();
      await assert.rejects(save(winner, { lectureSlotId: 'L2', tutorialSlotId: 'TCLASH' }), /conflict/i);
      assert.deepEqual(await counts(), before);
    });
    await t.test('all components can be assigned while retaining an already-full saved group', async () => {
      await save(winner, { lectureSlotId: 'L2', tutorialSlotId: 'T1', labSlotId: 'B1' });
      assert.deepEqual(await counts(), { L1: 1, L2: 1, T1: 1, TCLASH: 0, B1: 1 });
    });
    await t.test('removing a component keeps its mandatory course and the other assignments', async () => {
      const schedule = await save(winner, { lectureSlotId: 'L2', labSlotId: 'B1' });
      assert.equal(schedule.courses[0].category, 'Mandatory'); assert.equal(schedule.courses[0].tutorialSlotId, undefined);
      assert.deepEqual(await counts(), { L1: 1, L2: 1, T1: 0, TCLASH: 0, B1: 1 });
    });
    await t.test('clearing the final components leaves an incomplete draft and releases only the student’s seats', async () => {
      const schedule = await save(winner, {}); assert.equal(schedule.status, 'Draft'); assert.equal(schedule.courses.length, 1);
      assert.equal(schedule.courses[0].category, 'Mandatory');
      assert.deepEqual(await counts(), { L1: 1, L2: 0, T1: 0, TCLASH: 0, B1: 0 });
    });
    await t.test('a later offering failure rolls back earlier seat updates in the transaction', async () => {
      const extra = await Course.create({ courseCode: 'SLOT102', title: 'Rollback course', credits: 3, courseType: 'Core', major: 'MET', recommendedSemester: 3, offeringSeason: 'Winter' });
      const blocked = await Offering.create({ course: extra._id, term: term._id, section: '1', isPublished: true, instructors: [users[0]._id], eligibleGroups: [{ major: 'CS', semester: 3 }], slots: [slot('FULL', 'Lecture', 1, 'Friday', '14:00', '15:00', 0)] });
      const previous = await Schedule.findOne({ student: winner._id, term: term._id }).lean();
      const before = await counts();
      await assert.rejects(saveAdvisingDraft({ studentId: String(winner._id), userId: users[0]._id, body: {
        expectedVersion: previous.version, courses: [entry({ lectureSlotId: 'L2' }), { course: String(extra._id), offering: String(blocked._id), lectureSlotId: 'FULL' }]
      } }), e => e.status === 409);
      assert.deepEqual(await counts(), before);
      assert.equal((await Schedule.findById(previous._id).lean()).version, previous.version);
    });
  } finally {
    try {
      if (owned) {
        assert.equal(mongoose.connection.name, databaseName);
        assert.match(databaseName, /^pizza_slot_test_[a-f0-9]{16}$/);
        const owner = await mongoose.connection.db.collection('_test_owner').findOne({ token: ownerToken });
        assert(owner, 'Refuse cleanup without the unique test ownership marker.');
        await mongoose.connection.db.dropDatabase();
      }
    } finally { await mongoose.disconnect(); }
  }
});
