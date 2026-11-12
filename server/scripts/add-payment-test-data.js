// Add independent manual-payment fixtures. Never reset a completed test or existing student.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const AcademicHistory = require('../models/AcademicHistory');
const Schedule = require('../models/Schedule');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const RequestHistory = require('../models/RequestHistory');
const { ExtraHourRequest } = require('../models/Request');
const { getCurrentTerm } = require('../utils/currentTerm');
const { verifyPassword } = require('../utils/passwords');
const { loadRules, id } = require('../services/advisingRules');
const { extraHourOptions, parseExtraRequest, quoteExtraRequest } = require('../services/extraHourRequests');
const { getExtraHourDetail, decideExtraHours } = require('../services/extraHourReview');
const { settlementView } = require('../services/extraHourSettlement');
const transaction = require('../services/transactions');
const lock = require('../services/schedulingLock');
const draftSeats = require('../services/draftSeats');

const password = 'PaymentTest123456!';
const fixtures = [
  { key: 'wallet', studentId: '64-10901', name: 'Wallet Payment Test', balance: 5000 },
  { key: 'stripe', studentId: '64-10902', name: 'Stripe Payment Test', balance: 0 },
  { key: 'installment', studentId: '64-10903', name: 'Installment Payment Test', balance: 0 },
  { key: 'cancel', studentId: '64-10904', name: 'Cancellation Payment Test', balance: 0 }
].map(fixture => ({ ...fixture, email: `${fixture.key}.payment.test@student.guc.edu.eg`,
  tag: `REQ90-94 manual payment fixture: ${fixture.key}` }));
const withoutId = ({ _id, ...fields }) => fields;

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const term = await getCurrentTerm();
  assert(term, 'A current academic term is required.');
  const source = await Student.findOne({ studentId: '64-10009', studentType: 'Advising' }).lean();
  assert(source, 'Existing academic fixture Mostafa was not found.');
  const originalWallet = await Wallet.findOne({ student: source._id }).lean();
  const sourceHistory = await AcademicHistory.findOne({ student: source._id }).lean();
  const sourceSchedule = await Schedule.findOne({ student: source._id, term: term._id }).lean();
  const projectEntries = sourceSchedule?.courses.filter(entry => entry.category === 'BachelorProject').map(withoutId);
  assert(sourceHistory && projectEntries?.length === 1, 'Existing bachelor project and eligible history are required.');
  const advisor = await User.findById(source.assignedAdvisor).lean();
  assert(advisor?.role === 'Advisor' && advisor.accountStatus === 'Active' && advisor.inAdvisingSystem);
  const coordinator = await User.findOne({ role: 'Coordinator', accountStatus: 'Active' }).lean();
  assert(coordinator, 'An active Coordinator is required.');

  // All new identities, academic records, wallet funding, seat reservations and requests are atomic.
  const created = await transaction(async session => {
    await lock([term._id], session);
    const rows = [];
    for (const fixture of fixtures) {
      const existingUser = await User.findOne({ email: fixture.email }).session(session).lean();
      const existingStudent = await Student.findOne({ studentId: fixture.studentId }).session(session).lean();
      if (existingUser || existingStudent) {
        assert(existingUser && existingStudent && id(existingStudent.user) === id(existingUser), `Identity collision: ${fixture.studentId}`);
        const existing = await ExtraHourRequest.findOne({ student: existingStudent._id, term: term._id, remarks: fixture.tag }).session(session).lean();
        assert(existing, `Existing identity has no tagged fixture request: ${fixture.studentId}`);
        rows.push({ ...fixture, student: existingStudent._id, user: existingUser._id, request: existing._id, newlyCreated: false });
        continue; // Preserve password, wallet, request, schedule and any completed user testing.
      }
      const [user] = await User.create([{ fullName: fixture.name, email: fixture.email, password,
        role: 'Student', accountStatus: 'Active' }], { session });
      const [student] = await Student.create([{ user: user._id, studentId: fixture.studentId, studentType: 'Advising',
        faculty: source.faculty, major: source.major, currentSemester: source.currentSemester,
        academicStanding: source.academicStanding, assignedAdvisor: advisor._id, advisingReasons: ['Transfer'] }], { session });
      await AcademicHistory.create([{ student: student._id, records: sourceHistory.records.map(withoutId),
        cumulativeGPA: sourceHistory.cumulativeGPA, totalHoursCompleted: sourceHistory.totalHoursCompleted }], { session });
      await draftSeats([], projectEntries, session);
      const [draft] = await Schedule.create([{ student: student._id, term: term._id, scheduleType: 'Advising',
        status: 'Draft', courses: projectEntries, bachelorSeason: sourceSchedule.bachelorSeason,
        lastUpdatedBy: advisor._id }], { session });
      const [wallet] = await Wallet.create([{ student: student._id, balance: fixture.balance, currency: 'EGP' }], { session });
      if (fixture.balance) await WalletTransaction.create([{ wallet: wallet._id, student: student._id,
        type: 'Credit', amount: fixture.balance, balanceAfter: fixture.balance,
        description: 'REQ90-94 initial test wallet funding (synthetic student)' }], { session });

      const rules = await loadRules(student.toObject(), term, draft.toObject(), session);
      const ctx = { student: student.toObject(), term, schedule: draft.toObject(), rules, session };
      const options = await extraHourOptions(ctx);
      const course = options.courses.find(entry => entry.courseCode === 'CSEN703');
      assert(course, 'Existing eligible published CSEN703 offering is required. No courses or offerings are created.');
      const input = parseExtraRequest({ items: [{ course: course.course, hours: course.credits }], bachelorCompanions: true }, rules.catalogue);
      const quote = quoteExtraRequest(ctx, options, input);
      assert.equal(quote.totalHours, 4);
      assert.equal(quote.totalCost, 3200);
      const [request] = await ExtraHourRequest.create([{ student: student._id, term: term._id,
        submittedBy: advisor._id, advisor: advisor._id, ...quote, status: 'Pending', decision: 'Pending',
        settlementStatus: 'Pending', remarks: fixture.tag }], { session });
      await RequestHistory.create([{ request: request._id, action: 'ExtraHourPending', newStatus: 'Pending',
        performedBy: advisor._id, note: `Synthetic student for ${fixture.key} testing, using existing CSEN703 and bachelor project.` }], { session });
      rows.push({ ...fixture, student: student._id, user: user._id, request: request._id, newlyCreated: true });
    }
    return rows;
  });

  const report = [];
  for (const fixture of created) {
    const request = await ExtraHourRequest.findById(fixture.request).lean();
    if (request.status === 'Pending') {
      const detail = await getExtraHourDetail({ requestId: id(request), user: coordinator });
      assert.equal(detail.review?.canApprove, true, detail.review?.issues?.join('\n'));
      await decideExtraHours({ requestId: id(request), user: coordinator, body: { status: 'Approved',
        responseNote: `Approved manual test data for ${fixture.key}; no settlement performed by setup.`,
        expectedVersion: request.__v || 0, expectedTotalCost: 3200 } });
    }
    const user = await User.findById(fixture.user).select('+password').lean();
    const view = await settlementView({ user, requestId: id(fixture.request) });
    if (fixture.newlyCreated) {
      assert(await verifyPassword(password, user.password), 'Fixture login password verification failed.');
      assert.equal(view.canChoose, true);
      assert.equal(view.amount, 3200);
      assert.equal(view.wallet.balance, fixture.balance);
      assert.equal(view.walletSufficient, fixture.key === 'wallet');
      assert.equal(view.activePayment, null);
      assert.equal(view.attempts.length, 0);
    }
    report.push({ name: fixture.name, email: fixture.email, studentId: fixture.studentId,
      requestId: id(fixture.request), newlyCreated: fixture.newlyCreated, status: view.status,
      canChoose: view.canChoose, amount: view.amount, balance: view.wallet?.balance,
      walletSufficient: view.walletSufficient, stripeConfigured: view.gatewayConfigured });
  }
  assert.deepEqual(await Wallet.findOne({ student: source._id }).lean(), originalWallet, 'Mostafa wallet changed.');
  assert.deepEqual(await AcademicHistory.findById(sourceHistory._id).lean(), sourceHistory, 'Source academic history changed.');
  assert.deepEqual(await Schedule.findById(sourceSchedule._id).lean(), sourceSchedule, 'Source schedule changed.');
  console.log(JSON.stringify({ fixtures: report, mostafaBalanceUnchanged: originalWallet.balance,
    noPaymentsExecuted: true, noCoursesOrOfferingsCreated: true }, null, 2));
}
main().catch(error => { console.error('Payment test setup failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
