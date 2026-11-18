const mongoose = require('mongoose');
const { ExitExamRequest } = require('../models/Request');
const RequestHistory = require('../models/RequestHistory');
const Plan = require('../models/GraduationPlan');
const Student = require('../models/StudentProfile');
const creation = require('./graduationPlanCreation');
const { eligibility } = require('./exitExamEligibility');
const { id } = require('./advisingRules');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const notifications = require('./notificationService');

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
function recordId(value) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) fail('Invalid exit-exam, plan or student ID.');
  return value.toLowerCase();
}
function role(user, roles) {
  if (!roles.includes(user.role)) fail('You do not have permission for this exit-exam action.', 403);
}
function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) fail('Enter valid exit-exam request details.');
}
function version(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail('Refresh this record before continuing.');
}
function note(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000) fail(`${label} is required and must contain at most 2,000 characters.`);
  return value.trim();
}
const versionFilter = value => value === undefined ? { $exists: false } : value;
async function privatePlan(studentId, planId, advisorId, session = null) {
  const plan = await Plan.findOne({ _id: recordId(planId), student: studentId, createdBy: advisorId, status: 'Draft' }).session(session).lean();
  if (!plan) fail('Your private graduation-plan draft was not found.', 404);
  return plan;
}
function duplicate(ctx, courseId) {
  return ctx.requests.find(request => request.requestType === 'ExitExam' && id(request.course) === courseId && ['Pending', 'Approved'].includes(request.status));
}
function requestView(request) {
  return { id: id(request), status: request.status, version: request.__v || 0,
    student: { studentId: request.student?.studentId || null, fullName: request.student?.user?.fullName || null },
    course: { courseCode: request.course?.courseCode || null, title: request.course?.title || null },
    advisor: { fullName: request.submittedBy?.fullName || null, email: request.submittedBy?.email || null },
    reason: request.reason || '', responseNote: request.responseNote || '', submittedAt: request.submittedAt,
    resolvedAt: request.resolvedAt || null, resolvedBy: request.resolvedBy ? { fullName: request.resolvedBy.fullName, role: request.resolvedBy.role } : null };
}
const populate = query => query
  .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } })
  .populate('course', 'courseCode title').populate('submittedBy', 'fullName email').populate('resolvedBy', 'fullName role');

async function options({ studentId, planId, user }) {
  role(user, ['Advisor']); recordId(studentId);
  const ctx = await creation.loadContext(studentId);
  const plan = planId ? await privatePlan(studentId, planId, user._id) : null;
  const check = eligibility(ctx, plan);
  const existing = check.course ? duplicate(ctx, check.course.id) : null;
  const drafts = await Plan.find({ student: studentId, createdBy: user._id, status: 'Draft' })
    .select('updatedAt terms __v').sort({ updatedAt: -1, _id: -1 }).lean();
  return { student: { studentId: ctx.student.studentId, fullName: ctx.student.user?.fullName || '' }, eligibility: check,
    canRequest: check.eligible && !existing,
    existingRequest: existing ? { id: id(existing), status: existing.status } : null,
    selectedPlan: plan ? { id: id(plan), version: plan.__v || 0 } : null,
    drafts: drafts.map(draft => ({ id: id(draft), version: draft.__v || 0, updatedAt: draft.updatedAt,
      courseCount: draft.terms.reduce((sum, group) => sum + group.courses.length, 0) })) };
}

async function submit({ studentId, user, body }) {
  role(user, ['Advisor']); recordId(studentId);
  fields(body, ['course', 'reason', 'planId', 'expectedPlanVersion']);
  const courseId = recordId(body.course), reason = note(body.reason, 'An explanation of why the course cannot be repeated');
  if (body.planId !== undefined) { recordId(body.planId); version(body.expectedPlanVersion); }
  else if (body.expectedPlanVersion !== undefined) fail('Select a draft before supplying its version.');
  const saved = await transaction(async session => {
    const ctx = await creation.loadContext(studentId, session);
    await lockTerms(ctx.terms.map(term => term._id), session);
    const plan = body.planId ? await privatePlan(studentId, body.planId, user._id, session) : null;
    if (plan && (plan.__v || 0) !== body.expectedPlanVersion) fail('The selected draft changed. Refresh its eligibility before requesting an exit exam.', 409);
    const check = eligibility(ctx, plan);
    if (!check.eligible) fail(check.message, 409);
    if (check.course.id !== courseId) fail('The selected course is not the student’s single remaining failed course.', 409);
    if (duplicate(ctx, courseId)) fail('A Pending or Approved exit-exam request already exists for this student and course.', 409);
    const [request] = await ExitExamRequest.create([{ student: ctx.student._id, term: ctx.terms[0]._id, course: courseId,
      advisor: user._id, submittedBy: user._id, reason, status: 'Pending' }], { session });
    if (plan) {
      // Reuse the existing link field; never expose private draft contents to the
      // Coordinator or change the student's courses, grades or schedule.
      const linked = await Plan.updateOne({ _id: plan._id, student: studentId, createdBy: user._id,
        status: 'Draft', __v: versionFilter(plan.__v) }, { $set: { exitExamRequest: request._id }, $inc: { __v: 1 } }, { session });
      if (!linked.matchedCount) fail('The selected draft changed. Refresh before requesting an exit exam.', 409);
    }
    await RequestHistory.create([{ request: request._id, action: 'ExitExamPending', newStatus: 'Pending', performedBy: user._id, note: reason }], { session });
    return { request, courseCode: check.course.courseCode, studentId: ctx.student.studentId };
  });
  await notifications.notifyActiveCoordinators({ type: 'ExitExamSubmitted', title: 'Exit-exam request awaiting a decision',
    message: `Student ${saved.studentId} has an exit-exam request for ${saved.courseCode} awaiting your decision.`,
    relatedEntityType: 'Request', relatedEntityId: saved.request._id });
  return { message: 'Exit-exam request submitted for the Coordinator’s decision.',
    request: { id: id(saved.request), status: saved.request.status, version: saved.request.__v || 0 } };
}

async function list({ studentId, user, page = 1 }) {
  role(user, ['Advisor', 'Coordinator']);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail('Select a valid request page.');
  const filter = user.role === 'Advisor' ? { submittedBy: user._id } : {};
  if (studentId) { recordId(studentId); filter.student = studentId; }
  const requests = await populate(ExitExamRequest.find(filter).sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(26)).lean();
  return { requests: requests.slice(0, 25).map(requestView), page, hasMore: requests.length > 25 };
}
async function detail({ requestId, user }) {
  role(user, ['Advisor', 'Coordinator']); recordId(requestId);
  const filter = { _id: requestId, ...(user.role === 'Advisor' && { submittedBy: user._id }) };
  const request = await populate(ExitExamRequest.findOne(filter)).lean();
  if (!request) fail('Exit-exam request not found.', 404);
  return { request: requestView(request) };
}

async function decide({ requestId, user, body }) {
  role(user, ['Coordinator']); recordId(requestId);
  fields(body, ['status', 'responseNote', 'expectedVersion']); version(body.expectedVersion);
  if (!['Approved', 'Rejected'].includes(body.status)) fail('Choose Approved or Rejected.');
  const responseNote = note(body.responseNote, 'A Coordinator response note');
  const saved = await transaction(async session => {
    const request = await ExitExamRequest.findById(requestId).session(session).lean();
    if (!request) fail('Exit-exam request not found.', 404);
    if (request.status !== 'Pending' || (request.__v || 0) !== body.expectedVersion) fail('This request has already changed. Refresh before deciding.', 409);
    let courseCode = 'the requested course';
    if (body.status === 'Approved') {
      const ctx = await creation.loadContext(id(request.student), session);
      await lockTerms([...ctx.terms.map(term => term._id), request.term], session);
      const plan = await Plan.findOne({ student: request.student, createdBy: request.submittedBy,
        exitExamRequest: request._id, status: 'Draft' }).session(session).lean();
      const check = eligibility(ctx, plan);
      if (!check.eligible) fail(check.message, 409);
      if (check.course.id !== id(request.course)) fail('The requested course is no longer the single remaining failed course.', 409);
      if (ctx.requests.some(other => other.requestType === 'ExitExam' && id(other) !== id(request) &&
          other.status === 'Approved' && id(other.course) === id(request.course))) fail('Another approved exit exam already covers this course.', 409);
      courseCode = check.course.courseCode;
      if (plan) {
        // Detect concurrent draft edits/deletion while approving an exception
        // based on its credit loads. Only the version is touched, not its contents.
        const checked = await Plan.updateOne({ _id: plan._id, student: request.student, createdBy: request.submittedBy,
          status: 'Draft', __v: versionFilter(plan.__v) }, { $inc: { __v: 1 } }, { session });
        if (!checked.matchedCount) fail('The supporting draft changed. Refresh the request before approving.', 409);
      }
    } else await lockTerms([request.term], session);
    const updated = await ExitExamRequest.findOneAndUpdate({ _id: request._id, status: 'Pending', __v: versionFilter(request.__v) },
      { $set: { status: body.status, responseNote, resolvedBy: user._id, resolvedAt: new Date() }, $inc: { __v: 1 } },
      { session, returnDocument: 'after', runValidators: true }).lean();
    if (!updated) fail('This request changed. Refresh before deciding.', 409);
    await RequestHistory.create([{ request: updated._id, action: 'ExitExam' + updated.status, oldStatus: 'Pending', newStatus: updated.status,
      performedBy: user._id, note: responseNote }], { session });
    const student = await Student.findById(request.student).session(session).select('user').lean();
    return { request: updated, studentUser: student?.user, courseCode };
  });
  await notifications.createInAppNotification({ recipient: saved.studentUser, type: 'ExitExamDecision', title: 'Exit-exam request decision',
    message: `Your exit-exam request for ${saved.courseCode} was ${saved.request.status.toLowerCase()}. Coordinator response: ${responseNote}`,
    relatedEntityType: 'Request', relatedEntityId: saved.request._id });
  return { message: `Exit-exam request ${saved.request.status.toLowerCase()}.`, request: { id: id(saved.request),
    status: saved.request.status, version: saved.request.__v || 0, responseNote: saved.request.responseNote, resolvedAt: saved.request.resolvedAt } };
}

module.exports = { options, submit, list, detail, decide };
