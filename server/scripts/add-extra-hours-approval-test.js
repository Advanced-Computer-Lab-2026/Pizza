// Add one approvable Pending request without reseeding or changing academic data.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const Schedule = require('../models/Schedule');
const Offering = require('../models/CourseOffering');
const { ExtraHourRequest } = require('../models/Request');
const History = require('../models/RequestHistory');
const { getCurrentTerm } = require('../utils/currentTerm');
const { loadRules, id } = require('../services/advisingRules');
const { extraHourOptions, parseExtraRequest, quoteExtraRequest } = require('../services/extraHourRequests');
const { getExtraHourDetail, listExtraHours } = require('../services/extraHourReview');
const transaction = require('../services/transactions');
const lock = require('../services/schedulingLock');
const tag = 'REQ84-88 approvable existing-student fixture';

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const term = await getCurrentTerm();
  assert(term, 'No current term exists.');
  const student = await Student.findOne({ studentId: '64-10009', studentType: 'Advising' }).lean();
  assert(student, 'Existing advising student Mostafa Ibrahim was not found.');
  const advisor = await User.findById(student.assignedAdvisor).lean();
  assert(advisor?.role === 'Advisor' && advisor.accountStatus === 'Active' && advisor.inAdvisingSystem);
  const coordinator = await User.findOne({ role: 'Coordinator', accountStatus: 'Active' }).lean();
  assert(coordinator, 'An active Coordinator is required to test approval.');
  const scheduleBefore = await Schedule.findOne({ student: student._id, term: term._id }).lean();
  const offeringsBefore = await Offering.find({ term: term._id }).sort({ _id: 1 }).lean();

  const requestId = await transaction(async session => {
    await lock([term._id], session);
    const existing = await ExtraHourRequest.findOne({ student: student._id, term: term._id, remarks: tag }).session(session).lean();
    if (existing) {
      assert.equal(existing.status, 'Pending', 'The test request was already decided. Preserve that decision.');
      return existing._id;
    }
    const currentStudent = await Student.findById(student._id).session(session).lean();
    const schedule = await Schedule.findOne({ student: student._id, term: term._id }).session(session).lean();
    const rules = await loadRules(currentStudent, term, schedule, session);
    const ctx = { student: currentStudent, term, schedule, rules, session };
    const options = await extraHourOptions(ctx);
    const course = options.courses.find(course => course.courseCode === 'CSEN703');
    assert(course, 'An eligible published CSEN703 offering is required. No courses or offerings will be invented.');
    const input = parseExtraRequest({ items: [{ course: course.course, hours: course.credits }], bachelorCompanions: true }, rules.catalogue);
    const quote = quoteExtraRequest(ctx, options, input);
    assert.equal(quote.totalHours, 4); assert.equal(quote.totalCost, 3200);
    const [request] = await ExtraHourRequest.create([{ student: student._id, term: term._id,
      submittedBy: advisor._id, advisor: advisor._id, ...quote,
      status: 'Pending', decision: 'Pending', settlementStatus: 'Pending', remarks: tag }], { session });
    await History.create([{ request: request._id, action: 'ExtraHourPending', newStatus: 'Pending',
      performedBy: advisor._id, note: 'Approvable manual-testing fixture using existing CSEN703 and the saved bachelor project.' }], { session });
    return request._id;
  });

  const detail = await getExtraHourDetail({ requestId: id(requestId), user: coordinator });
  assert.equal(detail.request.status, 'Pending');
  assert.equal(detail.review?.canApprove, true, detail.review?.issues?.join('\n'));
  assert.equal(detail.review.quote.totalCost, 3200);
  assert.equal(detail.review.quote.items[0].hours, 4);
  const listed = await listExtraHours({ user: coordinator, query: { search: student.studentId, decision: 'Pending' } });
  assert(listed.requests.some(request => id(request) === id(requestId)));
  assert.equal(JSON.stringify(await Schedule.findById(scheduleBefore._id).lean()), JSON.stringify(scheduleBefore));
  assert.equal(JSON.stringify(await Offering.find({ term: term._id }).sort({ _id: 1 }).lean()), JSON.stringify(offeringsBefore));
  console.log(JSON.stringify({ student: 'Mostafa Ibrahim', studentId: student.studentId, requestId: id(requestId),
    status: detail.request.status, canApprove: detail.review.canApprove, course: 'CSEN703', fullCourseHours: 4,
    totalCostEGP: 3200, bachelorCompanions: true, allowanceIncrease: detail.review.quote.additionalHours,
    plannedTotalHours: detail.review.quote.eligibility.projectedTotalHours,
    requestingAdvisor: advisor.email, coordinator: coordinator.email, savedScheduleAndSeatsUnchanged: true }, null, 2));
}
main().catch(error => { console.error('Approval test setup failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
