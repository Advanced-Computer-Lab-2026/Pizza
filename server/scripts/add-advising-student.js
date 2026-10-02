require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const { verifyPassword } = require('../utils/passwords');

const email = 'layla.advising@student.guc.edu.eg';
const password = 'LaylaAdvising123456!';
const studentId = '64-10003';

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const existing = await User.findOne({ email }).select('+password');
  if (existing && (existing.role !== 'Student' || existing.accountStatus !== 'Active' || !await verifyPassword(password, existing.password))) {
    throw new Error('Existing account differs from the test account; no changes made.');
  }
  const occupied = await StudentProfile.findOne({ studentId });
  if (occupied && String(occupied.user) !== String(existing?._id)) throw new Error('Student ID already belongs to another account.');
  const user = existing || await User.create({ fullName: 'Layla Ahmed', email, password, role: 'Student', accountStatus: 'Active' });
  let profile = await StudentProfile.findOne({ user: user._id });
  if (!profile) profile = await StudentProfile.create({ user: user._id, studentId, studentType: 'Advising',
    faculty: 'Media Engineering & Technology', major: 'Computer Science', currentSemester: 3,
    academicStanding: 'Probation', advisingReasons: ['Probation'], workflowStatus: 'Not Started' });
  if (profile.studentType !== 'Advising') throw new Error('Existing profile is not an advising student; no profile changes made.');
  const saved = await User.findById(user._id).select('+password');
  if (!await verifyPassword(password, saved.password)) throw new Error('Password verification failed.');
  console.log(JSON.stringify({ fullName: saved.fullName, email: saved.email, studentId: profile.studentId,
    studentType: profile.studentType, accountStatus: saved.accountStatus, passwordVerified: true,
    assignedAdvisor: profile.assignedAdvisor || null }));
}
main().catch(error => { console.error('Test student creation failed:', error.name, error.code || ''); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
