const mongoose = require('mongoose');
const Plan = require('../models/GraduationPlan');
const Student = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const creation = require('./graduationPlanCreation');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const notifications = require('./notificationService');
const { id } = require('./advisingRules');

const fail = (message, status = 400, errors = []) => { throw Object.assign(new Error(message), { status, errors }); };
function recordId(value) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) fail('Invalid graduation-plan or student ID.');
  return value.toLowerCase();
}
function bodyFields(body, fields) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !fields.includes(key))) fail('Enter valid graduation-plan details.');
}
function expectedVersion(body) {
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) fail('Refresh the graduation plan before making changes.');
}
async function owned({ studentId, planId, advisorId }, session = null) {
  const plan = await Plan.findOne({ _id: recordId(planId), student: recordId(studentId), createdBy: advisorId }).session(session).lean();
  if (!plan) fail('Graduation plan not found.', 404);
  return plan;
}
function editable(plan, version) {
  if (plan.status !== 'Draft') fail('Only a draft graduation plan can be edited or deleted. Submitted plans are read-only.', 409);
  if ((plan.__v || 0) !== version) fail('This graduation plan changed. Refresh it before continuing.', 409);
}
const mutationFilter = (plan, advisorId, version) => ({ _id: plan._id, student: plan.student, createdBy: advisorId,
  status: 'Draft', __v: plan.__v === undefined ? { $exists: false } : version });
const summary = plan => ({ id: id(plan), status: plan.status, version: plan.__v || 0,
  createdAt: plan.createdAt, updatedAt: plan.updatedAt, submittedAt: plan.submittedAt || null,
  courseCount: (plan.terms || []).reduce((sum, term) => sum + term.courses.length, 0) });

// REQ107 adds the approved, sole-unassigned-failed-course exception without
// changing REQ103's complete-plan creation validator.
function submissionValidation(ctx, terms) {
  const validation = creation.validate(ctx, terms);
  const selected = new Set(terms.flatMap(group => group.courses.map(entry => id(entry.course))));
  const missing = ctx.remaining.filter(course => !selected.has(id(course)));
  const failed = ctx.remaining.filter(course => ctx.rules.failed.includes(id(course)));
  const approvalFor = courseId => failed.length === 1 && id(failed[0]) === courseId
    ? ctx.requests.find(request => request.requestType === 'ExitExam' && request.status === 'Approved' && id(request.course) === courseId) : null;
  const missingApproval = missing.length === 1 ? approvalFor(id(missing[0])) : null;
  const explicitExam = terms.flatMap(group => group.courses).find(entry => entry.isExitExam);
  const approval = missingApproval || (explicitExam && approvalFor(id(explicitExam.course)));
  return { ...validation, errors: missingApproval
    ? validation.errors.filter(error => error !== `${missing[0].courseCode}: assign the remaining course to a term.`)
    : validation.errors, exitExamRequest: approval?._id || null };
}

async function detailView(plan, ctx) {
  const savedTerms = await AcademicTerm.find({ _id: { $in: plan.terms.map(group => group.term) } })
    .select('termCode season termStart termEnd').lean();
  const validation = submissionValidation(ctx, plan.terms);
  return {
    plan: { ...summary(plan), isPrivateDraft: plan.status === 'Draft', responseNote: plan.responseNote || '',
      decidedAt: plan.decidedAt || null, decidedBy: plan.decidedBy ? id(plan.decidedBy) : null,
      decisionHistory: (plan.decisionHistory || []).map(entry => ({ status: entry.status, responseNote: entry.responseNote,
        decidedAt: entry.decidedAt || null, decidedBy: entry.decidedBy ? id(entry.decidedBy) : null })),
      terms: plan.terms.map(group => ({ term: id(group.term), courses: group.courses.map(entry => ({ course: id(entry.course), isExitExam: entry.isExitExam === true })) })) },
    options: creation.options(ctx), errors: validation.errors, totals: validation.totals,
    savedTerms: savedTerms.map(term => ({ id: id(term), termCode: term.termCode, season: term.season })),
    savedCourses: [...new Set(plan.terms.flatMap(group => group.courses.map(entry => id(entry.course))))].map(courseId => {
      const course = ctx.catalogue.find(course => id(course) === courseId);
      return { id: courseId, courseCode: course?.courseCode || 'Unavailable course', title: course?.title || '', credits: course?.credits ?? 0 };
    })
  };
}

async function list({ studentId, advisorId }) {
  recordId(studentId);
  const student = await Student.findOne({ _id: studentId, studentType: 'Advising' }).select('_id studentId').lean();
  if (!student) fail('Advising student not found.', 404);
  const plans = await Plan.find({ student: studentId, createdBy: advisorId, status: 'Draft' }).sort({ updatedAt: -1, _id: -1 }).lean();
  return { studentId: student.studentId, plans: plans.map(summary) };
}
async function detail(input) {
  const plan = await owned(input);
  return detailView(plan, await creation.loadContext(input.studentId));
}
async function saveNew(input) {
  bodyFields(input.body, ['terms']);
  const terms = creation.parseTerms(input.body);
  const ctx = await creation.loadContext(input.studentId);
  // A private unfinished draft is a single-document write. Academic issues are
  // shown for correction and cannot prevent saving this work in progress.
  const plan = await Plan.create({ student: input.studentId, advisor: input.advisorId, createdBy: input.advisorId,
    status: 'Draft', isPrivateDraft: true, terms });
  return { message: 'Unfinished graduation plan saved as your private draft.', ...await detailView(plan, ctx) };
}
async function update(input) {
  bodyFields(input.body, ['terms', 'expectedVersion']); expectedVersion(input.body);
  const terms = creation.parseTerms({ terms: input.body.terms });
  return transaction(async session => {
    const plan = await owned(input, session); editable(plan, input.body.expectedVersion);
    const ctx = await creation.loadContext(input.studentId, session);
    await lockTerms(ctx.terms.map(term => term._id), session);
    // REQ106: saves are allowed while incomplete; submission remains strict.
    const updated = await Plan.findOneAndUpdate(mutationFilter(plan, input.advisorId, input.body.expectedVersion),
      { $set: { terms, isPrivateDraft: true }, $inc: { __v: 1 } }, { session, returnDocument: 'after', runValidators: true }).lean();
    if (!updated) fail('This graduation plan changed. Refresh it before continuing.', 409);
    return { message: 'Graduation-plan draft updated.', ...await detailView(updated, ctx) };
  });
}
async function remove(input) {
  bodyFields(input.body, ['expectedVersion']); expectedVersion(input.body);
  const plan = await owned(input); editable(plan, input.body.expectedVersion);
  const result = await Plan.deleteOne(mutationFilter(plan, input.advisorId, input.body.expectedVersion));
  if (!result.deletedCount) fail('This graduation plan changed. Refresh it before deleting.', 409);
  return { message: 'Graduation-plan draft deleted.' };
}
async function submit(input) {
  bodyFields(input.body, ['expectedVersion']); expectedVersion(input.body);
  const result = await transaction(async session => {
    const plan = await owned(input, session); editable(plan, input.body.expectedVersion);
    const ctx = await creation.loadContext(input.studentId, session);
    await lockTerms(ctx.terms.map(term => term._id), session);
    const validation = submissionValidation(ctx, plan.terms);
    if (validation.errors.length) fail('Resolve every graduation-plan issue before submission.', 409, validation.errors);
    const updated = await Plan.findOneAndUpdate(mutationFilter(plan, input.advisorId, input.body.expectedVersion), {
      $set: { status: 'Submitted', isPrivateDraft: false, submittedAt: new Date(),
        ...(validation.exitExamRequest && { exitExamRequest: validation.exitExamRequest }) },
      ...(!validation.exitExamRequest && { $unset: { exitExamRequest: '' } }), $inc: { __v: 1 }
    }, { session, returnDocument: 'after', runValidators: true }).lean();
    if (!updated) fail('This graduation plan changed. Refresh it before submitting.', 409);
    return { message: 'Graduation plan submitted. It is now read-only while awaiting the Coordinator’s decision.',
      ...await detailView(updated, ctx), studentId: ctx.student.studentId };
  });
  // Reuse member 3's helper after commit; private drafts never generate this event.
  await notifications.notifyActiveCoordinators({ type: 'GraduationPlanSubmitted', title: 'Graduation plan awaiting review',
    message: `A graduation plan for student ${result.studentId} has been submitted for your decision.`,
    relatedEntityType: 'GraduationPlan', relatedEntityId: result.plan.id });
  return result;
}

module.exports = { list, detail, saveNew, update, remove, submit, submissionValidation };
