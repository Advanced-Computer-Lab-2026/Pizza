const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { BSON } = require('mongodb');
const mongoose = require('mongoose');
const transaction = require('../services/transactions');
const lockTerms = require('../services/schedulingLock');
const { isBachelorProjectCourse } = require('../utils/bachelorProject');

require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const code = 'REQ60-BPROJ';
const hasId = (ids, value) => ids.some(id => id.equals(value));

async function inspect(db, course, session) {
  const options = { session };
  const offerings = await db.collection('courseofferings').find({ course: course._id }, options).toArray();
  const offeringIds = offerings.map(offering => offering._id);
  const matchCourse = course._id;
  const matchOffering = { $in: offeringIds };
  const schedules = await db.collection('schedules').find({ $or: [
    { 'courses.course': matchCourse }, { 'courses.offering': matchOffering }, { 'courses.category': 'BachelorProject' }
  ] }, options).toArray();
  const histories = await db.collection('academichistories').find({ 'records.course': matchCourse }, options).toArray();
  const guardedReferences = [
    ['courses', { $or: [{ prerequisites: matchCourse }, { restrictedWith: matchCourse }] }],
    ['schedules', { 'reviewValidation.requiredCourses': matchCourse }],
    ['programcurricula', { course: matchCourse }],
    ['graduationplans', { 'terms.courses.course': matchCourse }],
    ['scheduletemplates', { $or: [{ 'courses.course': matchCourse }, { 'courses.offering': matchOffering }] }],
    ['requests', { $or: [
      { course: matchCourse }, { offering: matchOffering }, { 'items.course': matchCourse },
      { 'currentCourses.course': matchCourse }, { 'currentCourses.offering': matchOffering }
    ] }],
    ['calendarintegrations', { lastSyncedSchedule: { $in: schedules.map(schedule => schedule._id) } }]
  ];
  for (const [name, query] of guardedReferences) {
    assert(!await db.collection(name).findOne(query, options), `Review unexpected bachelor references in ${name}.`);
  }

  assert(offerings.every(offering => offering.section === 'REQ60'), 'Unexpected offering outside the REQ 60 fixture.');
  const legacyEntry = entry => course._id.equals(entry.course) || hasId(offeringIds, entry.offering);
  for (const schedule of schedules) {
    assert(schedule.scheduleType === 'Advising' && schedule.status === 'Draft' &&
      ['Winter', 'Spring'].includes(schedule.bachelorSeason) &&
      !schedule.reviewValidation &&
      schedule.courses.some(legacyEntry) &&
      schedule.courses.every(entry => entry.category !== 'BachelorProject' || legacyEntry(entry)),
    'An unexpected bachelor schedule needs review before removal.');
  }
  const credits = histories.map(history => {
    const legacy = history.records.filter(record => course._id.equals(record.course));
    assert.equal(legacy.length, 1, 'Review multiple bachelor attempts before adjusting credits.');
    const passed = new Map(history.records.filter(record => record.resultStatus === 'Passed')
      .map(record => [String(record.course), record.creditsEarned ?? 0]));
    const earned = passed.get(String(course._id)) ?? 0;
    if (earned) {
      assert(Number.isFinite(earned) && earned > 0 &&
        history.totalHoursCompleted === [...passed.values()].reduce((sum, value) => sum + value, 0),
      'Recorded completed hours need review before removing bachelor credits.');
    }
    return { historyId: history._id, before: history.totalHoursCompleted, after: history.totalHoursCompleted - earned };
  });
  return { course, offerings, schedules, histories, credits };
}

async function findLegacyCourse(db, session) {
  const candidates = (await db.collection('courses').find({
    $or: [{ courseCode: code }, { title: /bachelor/i }]
  }, { session }).toArray()).filter(isBachelorProjectCourse);
  assert(candidates.every(course => course.courseCode === code && course.title === 'Bachelor Project (REQ 60 test)'),
    'Review unexpected bachelor catalogue courses before removal.');
  assert(candidates.length <= 1);
  return candidates[0];
}

async function migrate(db, apply, session) {
  const course = await findLegacyCourse(db, session);
  if (!course) {
    assert.equal(await db.collection('schedules').countDocuments({ 'courses.category': 'BachelorProject' }, { session }), 0,
      'Orphaned bachelor schedule entries require review.');
    return { status: 'Already removed', courses: 0, offerings: 0, schedules: 0, historyEntries: 0 };
  }
  const impact = await inspect(db, course, session);
  const report = {
    status: apply ? 'Removed' : 'Dry run', courseCode: code, courses: 1, offerings: impact.offerings.length,
    schedules: impact.schedules.length, preservedSeasons: impact.schedules.map(schedule => schedule.bachelorSeason),
    historyEntries: impact.histories.length, completedHours: impact.credits.map(({ before, after }) => ({ before, after }))
  };
  if (!apply) return report;

  await lockTerms([...impact.offerings, ...impact.schedules].map(doc => doc.term), session);
  const backupDir = path.join(__dirname, '../../.cache/req60');
  await fs.mkdir(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `legacy-bachelor-${randomUUID()}.json`);
  await fs.writeFile(backupPath, BSON.EJSON.stringify(impact, null, 2), { flag: 'wx', mode: 0o600 });
  const now = new Date();
  const offeringIds = impact.offerings.map(offering => offering._id);
  for (const schedule of impact.schedules) {
    const courses = schedule.courses.filter(entry => !course._id.equals(entry.course) && !hasId(offeringIds, entry.offering));
    const result = await db.collection('schedules').updateOne({ _id: schedule._id }, {
      $set: { courses, updatedAt: now }, $inc: { version: 1 }
    }, { session });
    assert.equal(result.modifiedCount, 1);
  }
  for (const { historyId, after } of impact.credits) {
    const result = await db.collection('academichistories').updateOne({ _id: historyId }, {
      $pull: { records: { course: course._id } },
      $set: { totalHoursCompleted: after, updatedAt: now }
    }, { session });
    assert.equal(result.modifiedCount, 1);
  }
  const offerings = await db.collection('courseofferings').deleteMany({ _id: { $in: offeringIds } }, { session });
  assert.equal(offerings.deletedCount, offeringIds.length);
  const courses = await db.collection('courses').deleteOne({ _id: course._id }, { session });
  assert.equal(courses.deletedCount, 1);
  const remaining = await inspect(db, course, session);
  assert.equal(remaining.schedules.length + remaining.offerings.length + remaining.histories.length, 0);
  return { ...report, backupPath };
}

async function main() {
  const args = process.argv.slice(2);
  assert(!args.length || (args.length === 1 && args[0] === '--apply'),
    'Usage: node scripts/remove-legacy-bachelor-course.js [--apply]');
  await mongoose.connect(process.env.MONGO_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const result = args.length ? await transaction(session => migrate(db, true, session)) : await migrate(db, false);
  console.log(JSON.stringify(result, null, 2));
}

main().catch(error => {
  console.error('Legacy bachelor cleanup failed:', error.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
