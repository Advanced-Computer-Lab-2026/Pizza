// Remove only the four synthetic REQ90-94 payment students and their owned data.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const Wallet = require('../models/Wallet');
const AcademicHistory = require('../models/AcademicHistory');
const Payment = require('../models/PaymentTransaction');
const { Request } = require('../models/Request');
const transaction = require('../services/transactions');
const lock = require('../services/schedulingLock');
const draftSeats = require('../services/draftSeats');
const fixtures = [
  ['64-10901', 'wallet', '6af4d7fbb819c78e45cccda2'],
  ['64-10902', 'stripe', '6af4d7fdb819c78e45cccdd8'],
  ['64-10903', 'installment', '6af4d800b819c78e45ccce0e'],
  ['64-10904', 'cancel', '6af4d804b819c78e45ccce44']
];
const models = Object.fromEntries(['WalletTransaction', 'RequestHistory', 'DeferredCharge',
  'AuthSession', 'CalendarIntegration', 'Notification', 'AdvisorAssignmentHistory',
  'GraduationPlan', 'ScheduleActivity', 'SchedulingPreference'].map(name => [name, require(`../models/${name}`)]));
const ids = rows => rows.map(row => row._id);

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const mostafa = await Student.findOne({ studentId: '64-10009' }).lean();
  assert(mostafa, 'Protected existing student Mostafa must exist.');
  const protectedData = async () => ({ student: await Student.findById(mostafa._id).lean(),
    user: await User.findById(mostafa.user).lean(), wallet: await Wallet.findOne({ student: mostafa._id }).lean(),
    history: await AcademicHistory.findOne({ student: mostafa._id }).lean(),
    schedules: await Schedule.find({ student: mostafa._id }).sort({ _id: 1 }).lean(),
    requests: await Request.find({ student: mostafa._id }).sort({ _id: 1 }).lean() });
  const before = await protectedData();
  const result = await transaction(async session => {
    const students = [];
    for (const [studentId, key, requestId] of fixtures) {
      const student = await Student.findOne({ studentId }).session(session).lean();
      const user = await User.findOne({ email: `${key}.payment.test@student.guc.edu.eg` }).session(session).lean();
      if (!student && !user) continue;
      assert(student && user && String(student.user) === String(user._id) && user.role === 'Student', `Identity mismatch: ${studentId}`);
      const tagged = await Request.findOne({ _id: requestId, student: student._id,
        remarks: `REQ90-94 manual payment fixture: ${key}` }).session(session).lean();
      assert(tagged, `Fixture identity could not be verified: ${studentId}`);
      students.push(student);
    }
    const studentIds = ids(students);
    const userIds = students.map(student => student.user);
    const studentFilter = { student: { $in: studentIds } };
    const schedules = await Schedule.find(studentFilter).session(session).lean();
    const requests = await Request.find(studentFilter).session(session).lean();
    await lock([...schedules.map(row => row.term), ...requests.map(row => row.term)], session);
    const payments = await Payment.find(studentFilter).session(session).lean();
    assert(!payments.some(row => row.method === 'Gateway' && row.status === 'Pending'),
      'An open Stripe attempt must be closed before removing the fixture.');
    const requestIds = ids(requests);
    const scheduleIds = ids(schedules);
    const wallets = await Wallet.find(studentFilter).session(session).lean();
    const entityIds = [...studentIds, ...userIds, ...requestIds, ...scheduleIds, ...ids(payments), ...ids(wallets)];
    const operations = [
      [models.RequestHistory, { request: { $in: requestIds } }],
      [models.WalletTransaction, { $or: [studentFilter, { wallet: { $in: ids(wallets) } },
        { relatedRequest: { $in: requestIds } }, { relatedPayment: { $in: ids(payments) } }] }],
      [models.DeferredCharge, studentFilter], [Payment, studentFilter],
      [models.ScheduleActivity, { $or: [studentFilter, { schedule: { $in: scheduleIds } }] }],
      [models.SchedulingPreference, studentFilter], [models.GraduationPlan, studentFilter],
      [models.AdvisorAssignmentHistory, studentFilter], [AcademicHistory, studentFilter],
      [Schedule, studentFilter], [Request, studentFilter], [Wallet, studentFilter],
      [models.Notification, { $or: [{ recipient: { $in: userIds } }, { relatedEntityId: { $in: entityIds } }] }],
      [models.CalendarIntegration, { user: { $in: userIds } }],
      [models.AuthSession, { user: { $in: userIds } }],
      [Student, { _id: { $in: studentIds } }], [User, { _id: { $in: userIds } }]
    ];
    // Release the currently saved assignments, including any edits made during testing.
    for (const schedule of schedules) await draftSeats(schedule.courses, [], session);
    const deleted = {};
    for (const [model, filter] of operations) {
      deleted[model.modelName] = (await model.deleteMany(filter, { session })).deletedCount;
      assert.equal(await model.countDocuments(filter).session(session), 0, `Remaining ${model.modelName} data`);
    }
    return { students: students.map(student => student.studentId), deleted,
      releasedSchedules: schedules.length, remainingFixtureData: 0 };
  });
  assert.deepEqual(await protectedData(), before, 'Mostafa data changed.');
  assert.equal(await Student.countDocuments({ studentId: { $in: fixtures.map(row => row[0]) } }), 0);
  assert.equal(await User.countDocuments({ email: { $in: fixtures.map(row => `${row[1]}.payment.test@student.guc.edu.eg`) } }), 0);
  console.log(JSON.stringify({ ...result, mostafaUnchanged: true, existingCoursesAndOfferingsPreserved: true }, null, 2));
}
main().catch(error => { console.error('Payment fixture cleanup failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
