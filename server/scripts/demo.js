// Isolated local preview. Never reads MONGO_URI or sends real email.
const mongoose = require('mongoose');
const { randomBytes } = require('node:crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');
const createApp = require('../app');
const User = require('../models/User');
const Profile = require('../models/StudentProfile');
const Notification = require('../models/Notification');
const Term = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const Session = require('../models/AuthSession');
const RateLimit = require('../models/AuthRateLimit');
let mongo, server;
async function start() {
  if (process.env.NODE_ENV === 'production') throw new Error('Demo is for local development only');
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([User, Profile, Notification, Term, Schedule, Session, RateLimit].map(model => model.init()));
  const password = 'GucDemoPassword123!';
  const advisor = await User.create({ fullName: 'Mariam Hassan', email: 'advisor@guc.edu.eg', password, role: 'Advisor' });
  const student = await User.create({ fullName: 'Omar Ahmed', email: 'student@student.guc.edu.eg', password, role: 'Student' });
  const normal = await User.create({ fullName: 'Nour Ali', email: 'normal@student.guc.edu.eg', password, role: 'Student' });
  await User.create({ fullName: 'Sara Khaled', email: 'coordinator@guc.edu.eg', password, role: 'Coordinator' });
  await User.create({ fullName: 'Adam Mostafa', email: 'admin@guc.edu.eg', password, role: 'Administrator' });
  const now = new Date();
  const term = await Term.create({ year: now.getFullYear(), season: 'Winter', termCode: 'DEMO', termStart: now,
    termEnd: new Date(now.getTime() + 120 * 86400000), teachingStart: now,
    teachingEnd: new Date(now.getTime() + 100 * 86400000), advisingDeadline: now, swapDeadline: now, isCurrent: true });
  for (const [u, studentType, studentId] of [[student, 'Advising', '64-12345'], [normal, 'Normal', '64-12346']]) {
    const profile = await Profile.create({ user: u._id, studentId, studentType, faculty: 'MET', major: 'Computer Science',
      currentSemester: 5, academicStanding: 'Good standing', ...(studentType === 'Advising' ? { assignedAdvisor: advisor._id } : {}) });
    await Schedule.create({ student: profile._id, term: term._id, scheduleType: studentType,
      status: studentType === 'Advising' ? 'ReadyForReview' : 'ScheduleAssigned' });
  }
  for (const u of await User.find()) {
    await Notification.create({ recipient: u._id, type: 'Welcome', title: 'Your account is ready',
      message: 'Welcome to the GUC portal. You can view your profile and keep up with university updates here.' });
  }
  await Notification.create({ recipient: student._id, type: 'ScheduleReview', title: 'Your schedule is ready for review',
    message: 'Your advisor has completed your draft schedule. Your current schedule status is shown in your profile.' });
  const app = createApp({ secret: randomBytes(32).toString('hex'), sendEmail: async ({ email, code }) => {
    console.log('[LOCAL DEMO ONLY] Reset code for ' + email + ': ' + code);
  } });
  server = app.listen(5000, '127.0.0.1', () => {
    console.log('Isolated demo backend: http://localhost:5000');
    console.log('Student login: student@student.guc.edu.eg');
    console.log('Demo password (all accounts): ' + password);
    console.log('Other accounts: normal@student.guc.edu.eg, advisor@guc.edu.eg, coordinator@guc.edu.eg, admin@guc.edu.eg');
    console.log('Reset codes appear in this terminal; no email is sent. All data disappears when stopped.');
  });
  server.on('error', async error => { console.error(error.message); await stop(); process.exitCode = 1; });
}
async function stop() {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
}
process.on('SIGINT', () => stop().then(() => process.exit()));
process.on('SIGTERM', () => stop().then(() => process.exit()));
start().catch(async error => { console.error(error.message); await stop(); process.exitCode = 1; });
