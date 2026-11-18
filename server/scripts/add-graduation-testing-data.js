// Additive manual-testing fixtures. Never run the destructive general seed here.
// Default: read-only preview. --apply: create all 13 fixture documents atomically.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const History = require('../models/AcademicHistory');
const Course = require('../models/Course');
const Term = require('../models/AcademicTerm');
const Offering = require('../models/CourseOffering');
const Plan = require('../models/GraduationPlan');
const Schedule = require('../models/Schedule');
const { Request } = require('../models/Request');
const creation = require('../services/graduationPlanCreation');
const { eligibility } = require('../services/exitExamEligibility');
const { offeringInput } = require('../services/courseOfferings');
const { verifyPassword } = require('../utils/passwords');
const { getCurrentTerm } = require('../utils/currentTerm');
const transaction = require('../services/transactions');
const { id } = require('../services/advisingRules');
const config = require('./fixtures/graduation-testing.json');

const cache = path.join(__dirname, '../../.cache/graduation-testing');
const localLogins = path.join(cache, 'logins.json');
const manifestPath = path.join(cache, 'manifest.json');
const models = [User, Student, History, Course, Term, Offering, Plan, Schedule, Request];
const date = value => new Date(`${value}T00:00:00.000Z`);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const courseByCode = (catalogue, code) => {
  const course = catalogue.find(c => c.courseCode === code);
  assert(course, `Required existing catalogue course ${code} is missing; no catalogue edits will be made.`);
  return course;
};

async function existingFingerprints() {
  const result = {};
  for (const model of models) {
    const rows = await model.collection.find({}).toArray();
    result[model.collection.name] = Object.fromEntries(rows.map(row => [id(row), digest(row)]));
  }
  return result;
}

async function assertPreserved(before) {
  for (const model of models) {
    const saved = before[model.collection.name];
    const rows = await model.collection.find({ _id: { $in: Object.keys(saved).map(value => new mongoose.Types.ObjectId(value)) } }).toArray();
    assert.equal(rows.length, Object.keys(saved).length, 'An existing record disappeared during setup.');
    for (const row of rows) assert.equal(digest(row), saved[id(row)], `Existing ${model.collection.name} record changed during setup; investigate concurrent activity.`);
  }
}

async function checkFixtures(session = null) {
  const results = {};
  for (const fixture of config.students) {
    const student = await Student.findOne({ studentId: fixture.studentId }).session(session).lean();
    assert(student, `Fixture student ${fixture.studentId} is missing.`);
    const user = await User.findById(student.user).select('fullName email').session(session).lean();
    assert.equal(user?.fullName, fixture.fullName);
    assert.equal(user?.email, fixture.email);
    const ctx = await creation.loadContext(id(student), session);
    assert.deepEqual(ctx.remaining.map(c => c.courseCode).sort(), [...fixture.remaining].sort(), 'Fixture curriculum changed; preserve manual work and review the catalogue.');
    assert.deepEqual(ctx.terms.map(t => t.termCode), config.terms.map(t => t.termCode));
    assert.equal(ctx.rules.allowed, 24);
    const terms = ctx.terms.map(term => ({ term: id(term), courses: ctx.remaining.filter(c => c.offeringSeason === term.season)
      .map(course => ({ course: id(course), isExitExam: false })) }));
    const validation = creation.validate(ctx, terms);
    const exam = eligibility(ctx);
    if (fixture.key === 'plan') {
      assert.deepEqual(validation.errors, [], 'The plan student must have a complete valid regular plan.');
      assert.equal(exam.eligible, false);
      assert.match(exam.message, /valid repeat placement/);
    } else {
      assert.equal(ctx.remaining.filter(course => ctx.rules.failed.includes(id(course))).length, 1);
      assert.equal(exam.eligible, true, 'The exit student must qualify under the unchanged eligibility rules.');
      assert(validation.errors.some(error => /CSEN1003: every prerequisite/.test(error)));
      assert(!validation.errors.some(error => /published offering/.test(error)), 'Exit eligibility must reflect prerequisite timing, not missing offerings.');
      assert(exam.checks.some(message => /prerequisite cannot finish/.test(message)));
    }
    results[fixture.key] = { studentId: fixture.studentId, email: fixture.email, remaining: fixture.remaining,
      regularPlanErrors: validation.errors, exitExamEligible: exam.eligible, exitExamChecks: exam.checks };
  }
  return results;
}

async function main() {
  const apply = process.argv.includes('--apply');
  assert(process.argv.slice(2).every(arg => ['--apply', '--check'].includes(arg)), 'Use --check or --apply.');
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
  const staff = {};
  const credentialsText = await fs.readFile(path.join(__dirname, '../../TEST_CREDENTIALS.md'), 'utf8');
  for (const [key, role] of [['advisor', 'Advisor'], ['otherAdvisor', 'Advisor'], ['coordinator', 'Coordinator'], ['administrator', 'Administrator']]) {
    const user = await User.findOne({ email: config[`${key}Email`], role, accountStatus: 'Active' }).select('+password');
    assert(user && (role !== 'Advisor' || user.inAdvisingSystem), `The documented ${key} account is unavailable.`);
    const row = credentialsText.split('\n').filter(line => line.startsWith('|'))
      .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
      .find(cells => cells.length === 6 && cells[2] === '`' + user.email + '`');
    const password = row?.[3]?.replace(/`/g, '').trim();
    assert(password && await verifyPassword(password, user.password), `The documented ${key} login needs review; no passwords will be reset.`);
    staff[key] = user;
  }
  const catalogue = await Course.find().lean();
  const termsBefore = await Term.find().lean();
  const originalCurrent = await getCurrentTerm();
  const existingStudents = await Student.find({ $or: [
    { studentId: { $in: config.students.map(s => s.studentId) } },
    { user: { $in: await User.find({ email: { $in: config.students.map(s => s.email) } }).distinct('_id') } }
  ] }).lean();

  if (existingStudents.length) {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    assert.equal(existingStudents.length, 2, 'Partial or conflicting fixtures found. No existing data will be overwritten.');
    for (const student of existingStudents) assert(manifest.studentIds.includes(id(student)), 'Existing student is not owned by this fixture manifest.');
    console.log(JSON.stringify({ message: 'Fixtures already exist; read-only verification only. Manual plans and requests were preserved.', checks: await checkFixtures() }, null, 2));
    return;
  }
  assert.equal(await User.countDocuments({ email: { $in: config.students.map(s => s.email) } }), 0, 'A fixture email already exists; refusing to overwrite it.');
  const now = new Date();
  const futureTerms = config.terms.map(term => ({ ...term, termStart: date(term.termStart), termEnd: date(term.termEnd),
    teachingStart: date(term.teachingStart), teachingEnd: date(term.teachingEnd), advisingDeadline: date(term.advisingDeadline), swapDeadline: date(term.swapDeadline) }));
  assert.deepEqual(creation.nextTerms([...termsBefore, ...futureTerms], now).map(t => t.termCode), config.terms.map(t => t.termCode), 'The configured calendar is no longer the next three seasons. Review dates instead of changing existing terms.');
  for (const term of futureTerms) {
    assert(!termsBefore.some(t => t.termCode === term.termCode || (t.year === term.year && t.season === term.season)), 'A target term already exists; preserve it instead of replacing it.');
    assert(term.termStart < term.termEnd && term.termStart <= term.teachingStart && term.teachingStart <= term.teachingEnd && term.teachingEnd <= term.termEnd);
    assert(!termsBefore.some(t => t.termStart <= term.termEnd && term.termStart <= t.termEnd), 'A fixture term would overlap an existing academic term.');
  }
  for (const entry of config.offerings) {
    const course = courseByCode(catalogue, entry.courseCode);
    assert.equal(course.offeringSeason, entry.season, 'A fixture offering must use the unchanged catalogue season.');
    assert(Number.isSafeInteger(course.recommendedSemester) && course.recommendedSemester > 0);
  }
  const pastTerms = termsBefore.filter(t => t.termEnd < now).sort((a, b) => b.termEnd - a.termEnd);
  assert(pastTerms.some(t => t.season === 'Winter') && pastTerms.some(t => t.season === 'Spring'), 'Existing historical terms are required.');
  const preview = { message: apply ? 'Applying additive development fixtures.' : 'Read-only preview. Run with --apply to create the fixture data.',
    description: config.description, newDocuments: { academicTerms: 3, publishedOfferings: 4, studentAccounts: 2, studentProfiles: 2, academicHistories: 2, total: 13 },
    terms: config.terms.map(t => ({ code: t.termCode, start: t.termStart, end: t.termEnd })),
    students: config.students.map(s => ({ name: s.fullName, studentId: s.studentId, email: s.email, remaining: s.remaining })),
    staffReused: Object.fromEntries(Object.entries(staff).map(([key, user]) => [key, user.email])) };
  console.log(JSON.stringify(preview, null, 2));
  if (!apply) return;

  // Keep recovery credentials locally before writing the database; never log them.
  await fs.mkdir(cache, { recursive: true, mode: 0o700 });
  let logins;
  try { logins = JSON.parse(await fs.readFile(localLogins, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    logins = config.students.map(s => ({ email: s.email, studentId: s.studentId, password: randomBytes(24).toString('base64url') }));
    await fs.writeFile(localLogins, JSON.stringify(logins, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  }
  for (const student of config.students) assert(logins.find(login => login.email === student.email)?.password?.length >= 12);
  const before = await existingFingerprints();
  await fs.writeFile(path.join(cache, 'before-hashes.json'), JSON.stringify(before, null, 2), { mode: 0o600 });
  const result = await transaction(async session => {
    const terms = await Term.create(futureTerms, { session, ordered: true });
    const offeringIds = [];
    for (const entry of config.offerings) {
      const course = courseByCode(catalogue, entry.courseCode);
      const term = terms.find(t => t.season === entry.season);
      const input = offeringInput({ course: id(course), term: id(term), instructors: [id(staff.advisor)],
        eligibleGroups: [{ major: 'CS', semester: course.recommendedSemester }],
        slots: [{ type: 'Lecture', groupNumber: 1, maxCapacity: entry.capacity,
          meetings: [{ day: entry.day, startTime: entry.startTime, endTime: entry.endTime, room: entry.room }] }] });
      const [offering] = await Offering.create([{ ...input, isPublished: true }], { session });
      offeringIds.push(id(offering));
    }
    const studentIds = [], userIds = [], historyIds = [];
    for (const fixture of config.students) {
      const [user] = await User.create([{ fullName: fixture.fullName, email: fixture.email,
        password: logins.find(login => login.email === fixture.email).password, role: 'Student', accountStatus: 'Active' }], { session });
      const [student] = await Student.create([{ user: user._id, studentId: fixture.studentId, studentType: 'Advising',
        faculty: 'MET', major: 'CS', currentSemester: 10, academicStanding: 'Good Academic Standing',
        assignedAdvisor: staff.advisor._id, advisingReasons: ['Transfer'] }], { session });
      const remainingIds = fixture.remaining.map(code => id(courseByCode(catalogue, code)));
      const program = catalogue.filter(c => ['met', 'cs', 'csen', 'computer science'].includes(String(c.major).trim().toLowerCase()));
      const passed = program.filter(c => !remainingIds.includes(id(c)));
      const historyRecord = (course, failed = false) => {
        const term = pastTerms.find(t => t.season === (course.offeringSeason || 'Winter'));
        assert(term, 'A historical term for a fixture course is missing.');
        return { course: course._id, term: term._id, grade: failed ? 'F' : 'B', creditsEarned: failed ? 0 : course.credits,
          attemptType: 'Regular', resultStatus: failed ? 'Failed' : 'Passed', completionDate: term.teachingEnd };
      };
      const [history] = await History.create([{ student: student._id, cumulativeGPA: 2.5,
        totalHoursCompleted: passed.reduce((sum, course) => sum + course.credits, 0),
        records: [...passed.map(course => historyRecord(course)), historyRecord(courseByCode(catalogue, fixture.failed), true)] }], { session });
      studentIds.push(id(student)); userIds.push(id(user)); historyIds.push(id(history));
      const saved = await User.findById(user._id).select('+password').session(session);
      assert(await verifyPassword(logins.find(login => login.email === fixture.email).password, saved.password));
    }
    assert.equal(id(await getCurrentTerm(session)), id(originalCurrent), 'Setup must not change the current academic term.');
    const checks = await checkFixtures(session);
    return { studentIds, userIds, historyIds, termIds: terms.map(id), offeringIds, checks };
  });
  await fs.writeFile(manifestPath, JSON.stringify({ createdAt: new Date(), ...result }, null, 2) + '\n', { mode: 0o600 });
  await assertPreserved(before);
  console.log(JSON.stringify({ message: 'Created 13 fixture documents. All pre-existing records were preserved. No plans or exit requests were pre-created.',
    checks: result.checks, credentialsFile: '.cache/graduation-testing/logins.json', manifestFile: '.cache/graduation-testing/manifest.json' }, null, 2));
}

main().catch(error => {
  // Avoid leaking connection strings, credentials or raw MongoDB errors.
  console.error(error.name === 'AssertionError' ? `Setup stopped: ${error.message}` : `Setup stopped (${error.name}). No reset or fallback writes were attempted.`);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
