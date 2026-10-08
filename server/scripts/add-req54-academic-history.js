require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const Course = require('../models/Course');
const AcademicHistory = require('../models/AcademicHistory');
const AdvisorAssignmentHistory = require('../models/AdvisorAssignmentHistory');
const { getCurrentTerm } = require('../utils/currentTerm');

// REQ 54 sample data: a Computer Science transfer student assigned to Dr. Sarah Smith with a
// processed current-term schedule (current courses) and recorded GPA/completed hours. No graded
// course records are added: they need a past academic term, and adding one would change the
// app-wide current term. Existing records are never overwritten.
const currentCourseCodes = ['CSEN501', 'CSEN502', 'MATH501'];

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const term = await getCurrentTerm();
  if (!term) throw new Error('No current academic term exists; create one first. No changes made.');
  const courses = await Course.find({ courseCode: { $in: currentCourseCodes } }).select('courseCode');
  const missing = currentCourseCodes.filter(code => !courses.some(course => course.courseCode === code));
  if (missing.length) throw new Error(`Catalogue course(s) not found: ${missing.join(', ')}. No changes made.`);
  const sarah = await User.findOne({ email: 'sarah.smith@guc.edu.eg', role: 'Advisor' });

  const email = 'hana.advising@student.guc.edu.eg';
  const existing = await User.findOne({ email });
  if (existing && existing.role !== 'Student') throw new Error(`${email} belongs to a non-student account; no changes made.`);
  const occupied = await StudentProfile.findOne({ studentId: '64-10007' });
  if (occupied && String(occupied.user) !== String(existing?._id)) throw new Error('64-10007 already belongs to another account.');
  const user = existing || await User.create({ fullName: 'Hana Mostafa', email, password: 'HanaAdvising123456!', role: 'Student' });
  let hana = await StudentProfile.findOne({ user: user._id });
  if (!hana) {
    hana = await StudentProfile.create({ user: user._id, studentId: '64-10007', studentType: 'Advising',
      faculty: 'Media Engineering & Technology', major: 'Computer Science', currentSemester: 5, academicStanding: 'Good',
      advisingReasons: ['Transfer'], assignedAdvisor: sarah?._id });
    if (sarah) await AdvisorAssignmentHistory.create({ student: hana._id, advisor: sarah._id });
  }
  if (!await Schedule.exists({ student: hana._id, term: term._id })) {
    await Schedule.create({ student: hana._id, term: term._id, scheduleType: 'Advising', status: 'Processed',
      courses: courses.map(course => ({ course: course._id, category: 'Regular' })), lastUpdatedBy: sarah?._id });
  }
  if (!await AcademicHistory.exists({ student: hana._id })) {
    // Transfer credit: recorded totals without course-by-course records.
    await AcademicHistory.create({ student: hana._id, records: [], cumulativeGPA: 2.7, totalHoursCompleted: 48 });
  }
  console.log(JSON.stringify({ hana: { studentId: hana.studentId, major: hana.major, currentSemester: hana.currentSemester,
    assignedAdvisor: sarah?.fullName || null, schedule: 'Processed', currentCourses: currentCourseCodes,
    gpa: 2.7, completedHours: 48 }, term: term.termCode }));
}
main().catch(error => { console.error('REQ 54 sample data failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
