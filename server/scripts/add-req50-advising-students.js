require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const AdvisorAssignmentHistory = require('../models/AdvisorAssignmentHistory');
const { getCurrentTerm } = require('../utils/currentTerm');

// REQ 50 sample data: one student assigned to a second advisor with a draft in progress,
// and one unassigned student. Existing records are never overwritten.
const students = [
  { fullName: 'Karim Hassan', email: 'karim.advising@student.guc.edu.eg', password: 'KarimAdvising123456!', studentId: '64-10004',
    advisorEmail: 'hassan.ali@guc.edu.eg', advisingReasons: ['MultipleFailures'], blockingStep: 'Advisor draft schedule', draft: true },
  { fullName: 'Mariam Adel', email: 'mariam.advising@student.guc.edu.eg', password: 'MariamAdvising123456!', studentId: '64-10005',
    advisingReasons: ['UnattendedCourses'] }
];

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const term = await getCurrentTerm();
  for (const data of students) {
    const existing = await User.findOne({ email: data.email });
    if (existing && existing.role !== 'Student') throw new Error(`${data.email} belongs to a non-student account; no changes made.`);
    const occupied = await StudentProfile.findOne({ studentId: data.studentId });
    if (occupied && String(occupied.user) !== String(existing?._id)) throw new Error(`${data.studentId} already belongs to another account.`);
    const user = existing || await User.create({ fullName: data.fullName, email: data.email, password: data.password, role: 'Student' });
    let profile = await StudentProfile.findOne({ user: user._id });
    if (!profile) {
      const advisor = data.advisorEmail && await User.findOne({ email: data.advisorEmail, role: 'Advisor', inAdvisingSystem: true });
      profile = await StudentProfile.create({ user: user._id, studentId: data.studentId, studentType: 'Advising',
        faculty: 'Media Engineering & Technology', major: 'Computer Science', currentSemester: 5, academicStanding: 'Probation',
        advisingReasons: data.advisingReasons, blockingStep: data.blockingStep, assignedAdvisor: advisor?._id });
      if (advisor) await AdvisorAssignmentHistory.create({ student: profile._id, advisor: advisor._id });
      if (data.draft && term && !await Schedule.exists({ student: profile._id, term: term._id })) {
        await Schedule.create({ student: profile._id, term: term._id, scheduleType: 'Advising', status: 'Draft', courses: [],
          lastUpdatedBy: advisor?._id });
      }
    }
    const schedule = term && await Schedule.findOne({ student: profile._id, term: term._id }).select('status');
    console.log(JSON.stringify({ fullName: user.fullName, email: user.email, studentId: profile.studentId,
      studentType: profile.studentType, assignedAdvisor: profile.assignedAdvisor || null, scheduleStatus: schedule?.status || 'Not Started' }));
  }
}
main().catch(error => { console.error('REQ 50 sample data failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
