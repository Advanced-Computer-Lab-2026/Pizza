const router = require('express').Router();
const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const User = require('../models/User');
const { Request, MandatoryRemovalRequest, ExtraHourRequest, SlotChangeRequest } = require('../models/Request');
const History = require('../models/RequestHistory');
const currentTerm = require('../utils/currentTerm');
const { loadRules, id } = require('../services/advisingRules');
const transaction = require('../services/transactions');
const lock = require('../services/schedulingLock');
const seats = require('../services/draftSeats');
const { populateForView, resolveCalendar, slotChangeBlocker, assignedSlots } = require('../services/scheduleView');
const { slotChangeStatuses, slotChangeItem } = require('../services/slotChangeRequestHistory');
const { withdrawSlotChangeRequest } = require('../services/withdrawSlotChangeRequest');
const { listSlotChangeRequestsForStaff } = require('../services/slotChangeReviewList');
const { getSlotChangeComparison } = require('../services/slotChangeComparison');
const { decideSlotChangeRequest } = require('../services/decideSlotChangeRequest');
const { extraHourOptions, parseExtraRequest, quoteExtraRequest } = require('../services/extraHourRequests');
const { listExtraHours, getExtraHourDetail, decideExtraHours } = require('../services/extraHourReview');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const text = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 2000;
const {
  notifyAssignedAdvisor,
  notifyActiveCoordinators
} = require('../services/notificationService');
const handle = (roles, fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (!roles.includes(req.user.role)) fail('You do not have permission for this action.', 403);
    if (['POST', 'PUT'].includes(req.method) && (!req.body || typeof req.body !== 'object' || Array.isArray(req.body))) fail('Enter valid request details.');
    await fn(req, res);
  } catch (e) { res.status(e.status || (e.code === 11000 ? 409 : 500)).json({ message: e.status ? e.message : 'The operation could not be completed. Refresh and try again.' }); }
};
async function context(studentId, session = null) {
  if (!validId(studentId)) fail('Invalid student ID.');
  const student = await Student.findById(studentId).session(session).lean();
  if (!student || student.studentType !== 'Advising') fail('Advising student not found.', 404);
  const term = await currentTerm.getCurrentTerm();
  if (!term) fail('No current academic term is configured.', 409);
  if (session) await lock([term._id], session);
  const schedule = await Schedule.findOne({ student: studentId, term: term._id }).session(session);
  return { student, term, schedule, session, rules: await loadRules(student, term, schedule, session) };
}
function editable(ctx, { allowReview = false } = {}) {
  if (ctx.term.advisingDeadline && new Date() > new Date(ctx.term.advisingDeadline)) fail('The advising deadline has passed.', 409);
  if (ctx.schedule && !['Draft', 'Reopened'].includes(ctx.schedule.status) &&
    !(allowReview && ctx.schedule.status === 'ReadyForReview')) fail('Only an unprocessed draft can be changed.', 409);
}
async function audit(request, actor, oldStatus, session) {
  await History.create([{
    request: request._id, action: request.requestType + request.status,
    oldStatus, newStatus: request.status, performedBy: actor, note: request.responseNote || request.reason
  }], { session });
}
function removalCases(rules, courseId) {
  const records = (rules.history?.records || []).filter(r => id(r.course) === courseId);
  const cases = [];
  if (records.some(r => r.resultStatus === 'Failed') && !records.some(r => ['FirstMakeup', 'SecondMakeup'].includes(r.attemptType))) cases.push('FirstMakeup');
  if (rules.failed.length >= 1 && rules.failed.length <= 2 && records.some(r => r.attemptType === 'FirstMakeup') && !records.some(r => r.attemptType === 'SecondMakeup')) cases.push('SecondMakeup');
  if (rules.completedHours > 157) cases.push('Completed157Hours');
  // Restricted pairs are explicit catalogue relationships, never inferred from a prefix alone.
  const course = rules.catalogue.find(c => id(c) === courseId);
  const planned = new Set([...rules.mandatory, ...rules.selectedCourses]);
  if ((course?.restrictedWith || []).some(c => planned.has(id(c))) || rules.catalogue.some(c => planned.has(id(c)) && (c.restrictedWith || []).some(other => id(other) === courseId))) cases.push('RestrictedPair');
  return cases;
}
router.get('/students/:id/advising-summary', handle(['Advisor', 'Coordinator', 'Administrator'], async (req, res) => {
  const { rules, term } = await context(req.params.id);
  const { catalogue, history, requests, ...summary } = rules;
  res.json({ ...summary, term: { termCode: term.termCode, season: term.season }, mandatoryCourses: catalogue.filter(c => rules.mandatory.includes(id(c))).map(c => ({ ...c, removalCases: removalCases(rules, id(c)) })) });
}));

// REQ 40: an advising student asks staff to change one assigned lecture, tutorial or lab group in
// their completed schedule. The request identifies the course, component type and current group;
// the schedule and seat counts are not changed here (staff decide under REQ 48).
const slotChangeFields = ['scheduleId', 'expectedVersion', 'course', 'componentType', 'offering', 'fromSlotId', 'preferenceNote'];
const componentTypes = ['Lecture', 'Tutorial', 'Lab'];
router.post('/me/slot-changes', handle(['Student'], async (req, res) => {
  const { scheduleId, expectedVersion, course, componentType, offering, fromSlotId, preferenceNote = '' } = req.body;
  if (Object.keys(req.body).some(key => !slotChangeFields.includes(key))) fail('Enter valid slot-change request details.');
  if (!componentTypes.includes(componentType)) fail('Select a valid component type: Lecture, Tutorial or Lab.');
  if (!validId(scheduleId) || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
    !validId(course) || !validId(offering) || !text(fromSlotId)) {
    fail('Select one assigned course group from your schedule.');
  }
  if (typeof preferenceNote !== 'string' || preferenceNote.trim().length > 2000) fail('The preference note must be text of up to 2,000 characters.');

  const result = await transaction(async session => {
    const student = await Student.findOne({ user: req.user._id, studentType: 'Advising' }).session(session);
    if (!student) fail('Only advising students can request a slot change.', 403);
    const term = await currentTerm.getCurrentTerm();
    if (!term) fail('No current academic term is configured.', 409);
    await lock([term._id], session);
    // Only the signed-in student's own schedule is ever loaded; any other ID is reported as not found.
    const schedule = await populateForView(Schedule.findOne({ student: student._id, term: term._id }).session(session));
    if (!schedule || id(schedule) !== scheduleId.toLowerCase()) fail('Your schedule was not found. Refresh it and try again.', 404);
    if (schedule.version !== expectedVersion) fail('Your schedule changed. Refresh it before requesting a slot change.', 409);
    const blocker = slotChangeBlocker(student, schedule, term, resolveCalendar(schedule));
    if (blocker) fail(blocker, 409);
    const slot = assignedSlots(schedule).find(slot => slot.offering === offering.toLowerCase() &&
      slot.course === course.toLowerCase() && slot.type === componentType && slot.slotId === fromSlotId);
    if (!slot) fail('The selected course group is not assigned in your current schedule.', 409);
    // One pending request per course component; the term lock above serializes concurrent submissions.
    if (await SlotChangeRequest.exists({
      student: student._id, term: term._id, course: slot.course,
      componentType: slot.type, status: 'Pending'
    }).session(session)) {
      fail(`You already have a pending change request for the ${slot.courseCode} ${slot.type.toLowerCase()}.`, 409);
    }
    const note = preferenceNote.trim();
    const [request] = await SlotChangeRequest.create([{
      student: student._id, term: term._id, course: slot.course, componentType: slot.type, offering: slot.offering,
      fromSlotId: slot.slotId, ...(note && { preferenceNote: note }), submittedBy: req.user._id, status: 'Pending'
    }], { session });
    await audit(request, req.user._id, undefined, session);
    const notification = {
      type: 'SlotChangeSubmitted', title: 'New slot-change request',
      message: `Student ${student.studentId} submitted a slot-change request for ${slot.courseCode} (${slot.type}).`,
      relatedEntityType: 'SlotChangeRequest', relatedEntityId: request._id
    };
    await notifyAssignedAdvisor(student, notification, session);
    await notifyActiveCoordinators(notification, session);
    return { request, slot };
  });
  const { request, slot } = result;

  res.status(201).json({
    message: 'Slot-change request submitted. Your assigned group stays in place while it is pending.',
    request: {
      id: String(request._id), status: request.status, courseCode: slot.courseCode, componentType: slot.type,
      fromSlotId: slot.slotId, groupNumber: slot.groupNumber, preferenceNote: request.preferenceNote || '', submittedAt: request.submittedAt
    }
  });
}));

// REQ 41: the signed-in advising student's own slot-change requests with their status and the
// Advisor or Coordinator response. The student always comes from the session; nothing is changed.
router.get('/me/slot-changes', handle(['Student'], async (req, res) => {
  const student = await Student.findOne({ user: req.user._id, studentType: 'Advising' }).select('_id').lean();
  if (!student) fail('Only advising students can view slot-change requests.', 403);
  const requests = await SlotChangeRequest.find({ student: student._id, status: { $in: slotChangeStatuses } })
    .select('status term course componentType offering fromSlotId approvedSlotId preferenceNote responseNote submittedAt resolvedAt resolvedBy')
    .populate('term', 'termCode season year').populate('course', 'courseCode title')
    .populate('offering', 'slots').populate('resolvedBy', 'role fullName')
    .sort({ submittedAt: -1, _id: -1 }).lean();
  const items = requests.map(slotChangeItem).filter(Boolean);
  res.json({ requests: items, message: items.length ? null : 'You have not submitted any slot-change requests yet.' });
}));

// REQ 42: the signed-in advising student withdraws their own Pending slot-change request.
router.post('/me/slot-changes/:requestId/withdraw', handle(['Student'], async (req, res) => {
  res.json(await withdrawSlotChangeRequest({ requestId: req.params.requestId, userId: req.user._id }));
}));

// REQ 43: Advisors see slot-change requests from their assigned advising students; Coordinators see all.
router.get('/slot-change-requests', handle(['Advisor', 'Coordinator'], async (req, res) => {
  res.json(await listSlotChangeRequestsForStaff({ user: req.user, query: req.query }));
}));

// REQ 47: compare the requested slot with same-component alternatives using live seats and the
// student's current advising timetable. The service rechecks the request's staff visibility.
router.get('/slot-change-requests/:requestId/comparison', handle(['Advisor', 'Coordinator'], async (req, res) => {
  res.json(await getSlotChangeComparison({ requestId: req.params.requestId, user: req.user }));
}));

// REQ 48: approve one exact replacement group or reject the request. Approval rechecks and commits
// the schedule, both seat counts, request status and history within the same term-locked transaction.
router.post('/slot-change-requests/:requestId/decision', handle(['Advisor', 'Coordinator'], async (req, res) => {
  res.json(await decideSlotChangeRequest({ requestId: req.params.requestId, user: req.user, body: req.body }));
}));

router.post('/students/:id/mandatory-removals', handle(['Advisor'], async (req, res) => {
  if (!validId(req.body.course) || !text(req.body.reason)) fail('Select a mandatory course and provide a reason (up to 2,000 characters).');
  const result = await transaction(async session => {
    const ctx = await context(req.params.id, session); editable(ctx);
    if (!ctx.rules.mandatory.includes(req.body.course)) fail('This course is no longer mandatory.', 409);
    if (!removalCases(ctx.rules, req.body.course).includes(req.body.reasonCode)) fail('The selected removal case is not supported by the academic record.', 409);
    if (ctx.rules.requests.some(r => r.requestType === 'MandatoryRemoval' && id(r.course) === req.body.course && r.status === 'Pending')) fail('A removal request is already pending.', 409);
    const [request] = await MandatoryRemovalRequest.create([{
      student: ctx.student._id, term: ctx.term._id, course: req.body.course,
      submittedBy: req.user._id, requestedBy: req.user._id, reason: req.body.reason.trim(), reasonCode: req.body.reasonCode
    }], { session });
    await audit(request, req.user._id, null, session);
    await notifyActiveCoordinators({
      type: 'MandatoryRemovalSubmitted', title: 'Mandatory-course removal awaiting a decision',
      message: `Student ${ctx.student.studentId} has a mandatory-course removal request awaiting review in Advising requests.`,
      relatedEntityType: 'Request', relatedEntityId: request._id
    }, session);
    return request;
  });
  res.status(201).json(result);
}));

// Both request lists use bounded pagination and literal searches, preserving filters on return from details.
router.get('/advising-requests', handle(['Advisor', 'Coordinator', 'Student'], async (req, res) => {
  const q = req.query;
  if (q.type === 'ExtraHour') {
    const { type: _type, status, ...query } = q;
    if (status) {
      if (['Pending', 'Approved', 'Rejected'].includes(status)) query.decision = status;
      else query.settlementStatus = status === 'AwaitingPayment' ? 'AwaitingPaymentChoice' : status;
    }
    return res.json(await listExtraHours({ user: req.user, query }));
  }
  if (Object.keys(q).some(k => !['type', 'search', 'advisor', 'status', 'from', 'to', 'page'].includes(k)) || Object.values(q).some(v => typeof v !== 'string')) fail('Invalid request filters.');
  if (!['MandatoryRemoval', 'ExtraHour'].includes(q.type)) fail('Select a request type.');
  const filter = { requestType: q.type };
  if (req.user.role === 'Advisor') filter.submittedBy = req.user._id;
  if (req.user.role === 'Student') {
    if (q.type !== 'ExtraHour') fail('You may only view your extra-hours requests.', 403);
    const student = await Student.findOne({ user: req.user._id, studentType: 'Advising' });
    if (!student) fail('Advising student not found.', 404);
    filter.student = student._id;
  }
  if (q.advisor) { if (!validId(q.advisor)) fail('Invalid advisor.'); if (req.user.role === 'Coordinator') filter.submittedBy = q.advisor; }
  if (q.status) { if (!['Pending', 'Approved', 'Rejected', 'AwaitingPayment', 'Paid', 'Deferred'].includes(q.status)) fail('Invalid status.'); filter.status = q.status; }
  for (const k of ['from', 'to']) if (q[k] && (!/^\d{4}-\d{2}-\d{2}$/.test(q[k]) || !Number.isFinite(Date.parse(q[k])))) fail('Invalid submission date.');
  if (q.from && q.to && q.from > q.to) fail('Start date must not follow end date.');
  if (q.from || q.to) filter.submittedAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lt: new Date(Date.parse(q.to) + 86400000) } : {}) };
  if (q.search) {
    if (q.search.length > 100) fail('Search is limited to 100 characters.');
    const regex = new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [students, courses, advisors] = await Promise.all([Student.find({ studentId: regex }).select('_id').lean(), require('../models/Course').find({ courseCode: regex }).select('_id').lean(), User.find({ $or: [{ fullName: regex }, { email: regex }] }).select('_id').lean()]);
    filter.$or = [{ student: { $in: students.map(s => s._id) } }, { course: { $in: courses.map(c => c._id) } }, { submittedBy: { $in: advisors.map(a => a._id) } }];
  }
  const page = Number(q.page || 1); if (!Number.isSafeInteger(page) || page < 1 || page > 10000) fail('Invalid page.');
  const rows = await Request.find(filter).sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(26)
    .populate('student', 'studentId').populate('course', 'courseCode title credits').populate('items.course', 'courseCode title credits').populate('submittedBy', 'fullName email').lean();
  const advisors = req.user.role === 'Coordinator' ? await User.find({ role: 'Advisor' }).select('fullName email').sort({ fullName: 1 }).lean() : [];
  res.json({ requests: rows.slice(0, 25), hasMore: rows.length > 25, advisors });
}));

router.post('/advising-requests/:id/decision', handle(['Coordinator'], async (req, res) => {
  if (!validId(req.params.id) || !['Approved', 'Rejected'].includes(req.body.status) || !text(req.body.responseNote)) fail('Choose approve or reject and provide a response note.');
  const candidate = await Request.findById(req.params.id).lean();
  if (candidate?.requestType === 'ExtraHour') return res.json(await decideExtraHours({ requestId: req.params.id, user: req.user, body: req.body }));
  await transaction(async session => {
    const request = await Request.findById(req.params.id).session(session);
    if (!request || !['MandatoryRemoval', 'ExtraHour'].includes(request.requestType)) fail('Request not found.', 404);
    const ctx = await context(id(request.student), session); editable(ctx, { allowReview: true });
    if (id(ctx.term) !== id(request.term) || request.status !== 'Pending') fail('This request is no longer pending in the current term.', 409);
    if (req.body.status === 'Approved' && request.requestType === 'MandatoryRemoval') {
      if (!ctx.rules.mandatory.includes(id(request.course)) || !removalCases(ctx.rules, id(request.course)).includes(request.reasonCode)) fail('The removal case is no longer valid.', 409);
      if (ctx.schedule) {
        const next = ctx.schedule.courses.filter(e => id(e.course) !== id(request.course));
        await seats(ctx.schedule.courses, next, session); ctx.schedule.courses = next;
        if (ctx.schedule.status === 'ReadyForReview') ctx.schedule.status = 'Draft';
        ctx.schedule.version++; ctx.schedule.reviewValidation = undefined; ctx.schedule.lastUpdatedBy = req.user._id;
        await ctx.schedule.save({ session });
      }
    }
    request.status = req.body.status; request.responseNote = req.body.responseNote.trim(); request.resolvedAt = new Date(); request.resolvedBy = req.user._id;
    await request.save({ session }); await audit(request, req.user._id, 'Pending', session);
  });
  res.json({ message: 'Decision saved.' });
}));

// REQ84–88: scoped lists/details, student-ID search, independent decision and
// settlement filters, and atomic Coordinator decisions. Students see approvals only.
router.post('/extra-hours-financial-records/:id/reverse', handle(['Coordinator', 'Administrator'], async (req, res) => {
  const { requestId, reason } = req.body;
  if (!validId(req.params.id) || !validId(requestId) || !text(reason)) fail('Select a financial record and enter a cancellation reason of up to 2,000 characters.');
  const record = await require('../services/extraHourPayments').reverseSettlement({
    requestId, recordId: req.params.id, actor: req.user._id, reason: reason.trim()
  });
  res.json({ status: record.status, date: record.refundedAt || record.cancelledAt, pendingReversal: null });
}));
router.post('/extra-hours-financial-records/:id/reversal-request', handle(['Coordinator', 'Administrator'], async (req, res) => {
  const { requestId, reason } = req.body || {};
  if (!validId(req.params.id) || !validId(requestId) || !text(reason)) fail('Select a financial record and enter a reversal reason of up to 2,000 characters.');
  const pendingReversal = await require('../services/extraHourPayments').requestReversal({
    requestId, recordId: req.params.id, actor: req.user._id, reason: reason.trim()
  });
  res.status(201).json({ pendingReversal });
}));
router.get('/extra-hours-financial-records', handle(['Administrator', 'Coordinator', 'Student'], async (req, res) => {
  res.json(await require('../services/financialRecords')(req.user));
}));
router.get('/extra-hours-requests/:id/history', handle(['Coordinator', 'Advisor', 'Student'], async (req, res) => {
  if (!validId(req.params.id)) fail('Invalid request ID.');
  const scope = { _id: req.params.id };
  if (req.user.role === 'Advisor') scope.submittedBy = req.user._id;
  if (req.user.role === 'Student') {
    const student = await Student.findOne({ user: req.user._id, studentType: 'Advising' }).select('_id').lean();
    if (!student) fail('Only advising students have extra-hours requests.', 403);
    scope.student = student._id;
  }
  if (!await ExtraHourRequest.exists(scope)) fail('Request not found.', 404);
  res.json(await History.find({ request: req.params.id }).select('action newStatus note createdAt performedBy')
    .populate('performedBy', 'fullName').sort({ createdAt: 1, _id: 1 }).lean());
}));
router.post('/extra-hours-requests/:id/withdraw', handle(['Advisor'], async (req, res) => {
  if (!validId(req.params.id)) fail('Invalid request ID.');
  await transaction(async session => {
    const request = await ExtraHourRequest.findOneAndUpdate({ _id: req.params.id, submittedBy: req.user._id, status: 'Pending' },
      { $set: { status: 'Withdrawn' }, $inc: { __v: 1 } }, { session, returnDocument: 'after', runValidators: true });
    if (!request) fail('Only your pending extra-hours requests can be withdrawn.', 409);
    await audit(request, req.user._id, 'Pending', session);
  });
  res.json({ message: 'Request withdrawn.' });
}));
router.get('/extra-hours-requests', handle(['Coordinator', 'Advisor', 'Student'], async (req, res) => {
  res.json(await listExtraHours({ user: req.user, query: req.query }));
}));
router.get('/extra-hours-requests/:id', handle(['Coordinator', 'Advisor', 'Student'], async (req, res) => {
  res.json(await getExtraHourDetail({ requestId: req.params.id, user: req.user }));
}));
router.post('/extra-hours-requests/:id/decision', handle(['Coordinator'], async (req, res) => {
  res.json(await decideExtraHours({ requestId: req.params.id, user: req.user, body: req.body }));
}));

// REQ 83: read-only eligibility/options and a server-priced preview. Submission
// repeats every check under the shared term lock before writing request + history.
router.get('/students/:id/extra-hours/options', handle(['Advisor'], async (req, res) => {
  res.json(await extraHourOptions(await context(req.params.id)));
}));
router.post('/students/:id/extra-hours/preview', handle(['Advisor'], async (req, res) => {
  const ctx = await context(req.params.id);
  const input = parseExtraRequest(req.body, ctx.rules.catalogue);
  res.json(quoteExtraRequest(ctx, await extraHourOptions(ctx), input));
}));
router.post('/students/:id/extra-hours', handle(['Advisor'], async (req, res) => {
  const result = await transaction(async session => {
    const ctx = await context(req.params.id, session); editable(ctx);
    const input = parseExtraRequest(req.body, ctx.rules.catalogue);
    const quote = quoteExtraRequest(ctx, await extraHourOptions(ctx), input);
    const [request] = await ExtraHourRequest.create([{
      student: ctx.student._id, term: ctx.term._id, submittedBy: req.user._id, advisor: req.user._id,
      ...quote, settlementStatus: 'Pending'
    }], { session });
    await audit(request, req.user._id, null, session);
    await notifyActiveCoordinators({
      type: 'ExtraHourSubmitted', title: 'Extra-hours request awaiting a decision',
      message: `Student ${ctx.student.studentId} has an extra-hours request awaiting review in Advising requests.`,
      relatedEntityType: 'Request', relatedEntityId: request._id
    }, session);
    return request;
  }); res.status(201).json({ ...result.toObject(), message: 'Extra-hours request submitted. Track the Coordinator’s decision in Advising requests.' });
}));
router.post('/advising-requests/:id/settle', handle(['Student'], async (req, res) => {
  try {
    res.json(await require('../services/extraHourSettlement').settle({ user: req.user, requestId: req.params.id, body: req.body }));
  } catch (error) { fail(error.status ? error.message : 'Settlement could not complete. Refresh its status before retrying.', error.status || 409); }
}));
module.exports = router;
