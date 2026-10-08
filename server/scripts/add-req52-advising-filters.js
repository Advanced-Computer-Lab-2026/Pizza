require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const AdvisorAssignmentHistory = require('../models/AdvisorAssignmentHistory');
const { ExtraHourRequest, MandatoryRemovalRequest } = require('../models/Request');
const { getCurrentTerm } = require('../utils/currentTerm');

// REQ 52 sample data: a DMET transfer student assigned to Dr. Sarah Smith with a review-ready
// schedule and a pending extra-hour request, plus a pending mandatory-course removal for
// Karim Hassan (REQ 50 sample). Existing records are never overwritten.
async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const term = await getCurrentTerm();
  if (!term) throw new Error('No current academic term exists; create one first. No changes made.');
  const sarah = await User.findOne({ email: 'sarah.smith@guc.edu.eg', role: 'Advisor' });

  const email = 'salma.advising@student.guc.edu.eg';
  const existing = await User.findOne({ email });
  if (existing && existing.role !== 'Student') throw new Error(`${email} belongs to a non-student account; no changes made.`);
  const occupied = await StudentProfile.findOne({ studentId: '64-10006' });
  if (occupied && String(occupied.user) !== String(existing?._id)) throw new Error('64-10006 already belongs to another account.');
  const user = existing || await User.create({ fullName: 'Salma Nabil', email, password: 'SalmaAdvising123456!', role: 'Student' });
  let salma = await StudentProfile.findOne({ user: user._id });
  if (!salma) {
    salma = await StudentProfile.create({ user: user._id, studentId: '64-10006', studentType: 'Advising',
      faculty: 'Media Engineering & Technology', major: 'DMET', currentSemester: 4, academicStanding: 'Good',
      advisingReasons: ['Transfer'], blockingStep: 'Student review', assignedAdvisor: sarah?._id });
    if (sarah) await AdvisorAssignmentHistory.create({ student: salma._id, advisor: sarah._id });
  }
  if (!await Schedule.exists({ student: salma._id, term: term._id })) {
    await Schedule.create({ student: salma._id, term: term._id, scheduleType: 'Advising', status: 'ReadyForReview', courses: [],
      lastUpdatedBy: sarah?._id });
  }
  if (!await ExtraHourRequest.exists({ student: salma._id, term: term._id, status: 'Pending' })) {
    await ExtraHourRequest.create({ student: salma._id, term: term._id, submittedBy: user._id, items: [], totalHours: 2 });
  }

  const karim = await StudentProfile.findOne({ studentId: '64-10004', studentType: 'Advising' });
  if (karim && !await MandatoryRemovalRequest.exists({ student: karim._id, term: term._id, status: 'Pending' })) {
    await MandatoryRemovalRequest.create({ student: karim._id, term: term._id, submittedBy: karim.assignedAdvisor || sarah?._id,
      requestedBy: karim.assignedAdvisor || sarah?._id, reason: 'REQ 52 sample pending request' });
  }
  if (!karim) console.log('Karim Hassan (64-10004) not found; run add-req50-advising-students.js for his pending request.');
  console.log(JSON.stringify({ salma: { studentId: salma.studentId, major: salma.major, advisingReasons: salma.advisingReasons,
    assignedAdvisor: sarah?.fullName || null, schedule: 'ReadyForReview', pendingRequest: 'ExtraHour' },
  karim: karim ? { studentId: karim.studentId, pendingRequest: 'MandatoryRemoval' } : null, term: term.termCode }));
}
main().catch(error => { console.error('REQ 52 sample data failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
