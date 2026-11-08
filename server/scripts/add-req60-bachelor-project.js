// Focused REQ 60 fixture for an existing advising student. No reseeding or password changes.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const Course = require('../models/Course');
const History = require('../models/AcademicHistory');
const Term = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const Offering = require('../models/CourseOffering');
const { Request } = require('../models/Request');
const { getCurrentTerm } = require('../utils/currentTerm');
const { loadRules, applySelectionRules, id, isProject } = require('../services/advisingRules');
const transaction = require('../services/transactions');
const lock = require('../services/schedulingLock');

const sampleCourses = [
  // Fixture hours allow the full two-core/two-humanities combination within the 34-hour cap.
  { courseCode: 'REQ60-BPROJ', title: 'Bachelor Project (REQ 60 test)', credits: 20, courseType: 'Core', recommendedSemester: 8 },
  { courseCode: 'REQ60-GERMAN', title: 'German (REQ 60 test)', credits: 4, courseType: 'Huma', recommendedSemester: 8 },
  { courseCode: 'REQ60-SEMINAR', title: 'Seminar (REQ 60 test)', credits: 2, courseType: 'Huma', recommendedSemester: 8 }
];
const codes = ['REQ60-BPROJ', 'CSEN703', 'CSEN704', 'REQ60-GERMAN', 'REQ60-SEMINAR'];

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const student = await Student.findOne({ studentId: '64-10009', studentType: 'Advising' });
  assert(student, 'Existing advising student Mostafa Ibrahim was not found.');
  const user = await User.findById(student.user);
  assert(user?.email === 'mostafa.advising@student.guc.edu.eg' && user.accountStatus === 'Active');
  const advisor = await User.findById(student.assignedAdvisor);
  assert(advisor?.role === 'Advisor' && advisor.accountStatus === 'Active' && advisor.inAdvisingSystem);
  const term = await getCurrentTerm();
  assert(term && term.season === 'Winter' && term.advisingDeadline > new Date(), 'An open Winter advising term is required.');
  const pastTerms = await Term.find({ termEnd: { $lt: term.termStart }, season: { $in: ['Winter', 'Spring'] } }).sort({ termStart: -1 }).lean();
  const history = await History.findOne({ student: student._id });
  assert(history, 'An existing academic history is required.');
  assert(!await Schedule.exists({ student: student._id, term: term._id }), 'A schedule already exists; preserve its work.');
  assert(!await Request.exists({ student: student._id, term: term._id }), 'Existing requests must be preserved.');
  const coreCourses = await Course.find({ courseCode: { $in: ['CSEN703', 'CSEN704'] } });
  assert.equal(coreCourses.length, 2);
  for (const data of sampleCourses) assert(!await Course.exists({ courseCode: data.courseCode }), 'REQ 60 fixtures already exist; do not overwrite them.');
  for (const course of coreCourses) assert(!await Offering.exists({ course: course._id, term: term._id }), 'An existing offering must be preserved.');

  const backupDir = path.join(__dirname, '../../.cache/req60');
  await fs.mkdir(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `before-${Date.now()}.json`);
  await fs.writeFile(backupPath, JSON.stringify({ student, history, termId: term._id, fixtureCodes: codes, createdCourses: sampleCourses.map(c => c.courseCode) }, null, 2), { flag: 'wx' });

  const result = await transaction(async session => {
    await lock([term._id], session);
    const current = await Student.findById(student._id).session(session);
    const academic = await History.findById(history._id).session(session);
    assert.equal(current.updatedAt.getTime(), student.updatedAt.getTime(), 'Student changed; rerun.');
    assert.equal(academic.updatedAt.getTime(), history.updatedAt.getTime(), 'History changed; rerun.');
    assert(!await Schedule.exists({ student: student._id, term: term._id }).session(session));
    assert(!await Request.exists({ student: student._id, term: term._id }).session(session));
    const added = await Course.create(sampleCourses.map(c => ({ ...c, major: 'Computer Science', faculty: 'MET', description: 'Synthetic REQ 60 manual-testing fixture; hours are test data, not an official curriculum value.', prerequisites: [] })), { session, ordered: true });
    const catalogue = await Course.find().session(session).lean();
    const passed = new Set(academic.records.filter(r => r.resultStatus === 'Passed').map(r => id(r.course)));
    const foundation = catalogue.filter(c => ['MET', 'Computer Science', 'CS'].includes(c.major) && c.recommendedSemester >= 1 && c.recommendedSemester <= 6 && !isProject(c));
    const english = catalogue.filter(c => /english|research paper writing|\brpw\b/i.test(`${c.title} ${c.courseCode}`));
    for (const course of [...new Map([...foundation, ...english].map(c => [id(c), c])).values()]) {
      if (passed.has(id(course))) continue;
      const historicalTerm = pastTerms.find(t => t.season === (course.offeringSeason || 'Winter'));
      assert(historicalTerm, 'A historical term for each season is required.');
      academic.records.push({ course: course._id, term: historicalTerm._id, grade: 'B', creditsEarned: course.credits,
        attemptType: 'Regular', resultStatus: 'Passed', completionDate: historicalTerm.teachingEnd });
      passed.add(id(course));
    }
    academic.totalHoursCompleted = catalogue.filter(c => passed.has(id(c))).reduce((n, c) => n + c.credits, 0);
    await academic.save({ session });
    current.currentSemester = 8;
    current.academicStanding = 'Good Academic Standing';
    current.advisingReasons = ['Transfer'];
    current.lastUpdate = new Date();
    await current.save({ session });
    const courseMap = new Map([...added, ...coreCourses].map(c => [c.courseCode, c]));
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    const offerings = await Offering.create(codes.map((code, index) => ({ course: courseMap.get(code)._id, term: term._id,
      section: 'REQ60', isPublished: true, eligibleGroups: [{ major: 'CS', semester: 8 }],
      slots: [{ slotId: `req60-${code}-lecture`, type: 'Lecture', groupNumber: 1, maxCapacity: 20, assignedCount: 0,
        meetings: [{ day: days[index], startTime: '08:00', endTime: '09:00', room: `REQ60-${index + 1}` }] }] })), { session, ordered: true });
    // Leave the actual project and season unselected so the user can test adding them.
    await Schedule.create([{ student: student._id, term: term._id, scheduleType: 'Advising', status: 'Draft', courses: [], lastUpdatedBy: advisor._id }], { session });
    const rules = await loadRules(current, term, null, session);
    assert.equal(rules.bachelorEligible, true);
    assert.equal(rules.probation, false);
    assert.equal(rules.mandatory.length, 0);
    const entries = offerings.map(o => ({ course: o.course, offering: o._id, lectureSlotId: o.slots[0].slotId }));
    for (const season of ['Winter', 'Spring']) assert.equal(applySelectionRules({ rules, entries: [entries[0]], bachelorSeason: season })[0].category, 'BachelorProject');
    assert.throws(() => applySelectionRules({ rules, entries: [entries[0]] }), /Winter or Spring/);
    assert.throws(() => applySelectionRules({ rules, entries: entries.slice(0, 2), bachelorSeason: 'Winter' }), /extra-hours approval/);
    const companions = entries.slice(1).map(e => ({ course: e.course, hours: catalogue.find(c => id(c) === id(e.course)).credits }));
    const approvedRules = { ...rules, approvedCompanionCourses: companions.map(i => id(i.course)),
      requests: [{ requestType: 'ExtraHour', status: 'Approved', bachelorCompanions: true, items: companions }] };
    assert.equal(applySelectionRules({ rules: approvedRules, entries, bachelorSeason: 'Winter' }).length, 5);
    return { studentId: current.studentId, fullName: user.fullName, studentType: current.studentType, semester: current.currentSemester,
      advisor: advisor.email, term: term.termCode, bachelorEligible: rules.bachelorEligible, gpa: academic.cumulativeGPA,
      completedHours: academic.totalHoursCompleted, allowedHours: rules.allowed, companionHours: companions.reduce((n, c) => n + c.hours, 0),
      courses: codes, checks: 'Both seasons accepted; missing season and unapproved companions rejected; approved 2-core/2-humanities combination accepted.' };
  });
  const savedStudent = await Student.findById(student._id).lean();
  const savedSchedule = await Schedule.findOne({ student: student._id, term: term._id }).lean();
  const savedRules = await loadRules(savedStudent, term, savedSchedule);
  assert(savedRules.bachelorEligible && savedSchedule.status === 'Draft' && savedSchedule.courses.length === 0);
  assert.equal(await Offering.countDocuments({ term: term._id, section: 'REQ60', isPublished: true }), 5);
  console.log(JSON.stringify({ ...result, backupPath, verifiedAfterCommit: true }, null, 2));
}
main().catch(error => { console.error('REQ 60 setup failed:', error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
