const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const User = require('../models/User');
const Payment = require('../models/PaymentTransaction');
const History = require('../models/RequestHistory');
const { ExtraHourRequest } = require('../models/Request');
const { loadRules, id } = require('./advisingRules');
const { extraHourOptions, parseExtraRequest, quoteExtraRequest } = require('./extraHourRequests');
const { getCurrentTerm } = require('../utils/currentTerm');
const transaction = require('./transactions');
const lock = require('./schedulingLock');
const notifications = require('./notificationService');
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const decisions = ['Pending', 'Approved', 'Rejected'];
const settlementStates = ['NotApproved', 'AwaitingPaymentChoice', 'Processing', 'Paid', 'Deferred', 'Failed', 'Cancelled', 'Refunded'];
const approvedStatuses = ['Approved', 'AwaitingPayment', 'Paid', 'Deferred', 'Refunded', 'Cancelled'];
const decisionOf = request => request.status === 'Withdrawn' ? 'Withdrawn' : request.status === 'Pending' ? 'Pending' : request.status === 'Rejected' ? 'Rejected' :
  approvedStatuses.includes(request.status) ? 'Approved' : request.decision || 'Pending';
function settlementOf(request, payment = null) {
  if (['Paid', 'Deferred', 'Refunded', 'Cancelled'].includes(request.status)) return request.status;
  if (['Refunded', 'Cancelled'].includes(request.settlementStatus)) return request.settlementStatus;
  if (['Failed', 'Cancelled'].includes(payment?.status)) return payment.status;
  if (request.settlementStatus === 'Processing') return 'Processing';
  return decisionOf(request) === 'Approved' ? 'AwaitingPaymentChoice' : 'NotApproved';
}
const populate = [
  { path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName email' } },
  { path: 'submittedBy', select: 'fullName email' }, { path: 'resolvedBy', select: 'fullName email role' },
  { path: 'term', select: 'termCode' }, { path: 'items.course', select: 'courseCode title credits' }
];
async function scope(user) {
  if (user.role === 'Coordinator') return {};
  if (user.role === 'Advisor') return { submittedBy: user._id };
  if (user.role !== 'Student') fail('You do not have permission to view extra-hours requests.', 403);
  const student = await Student.findOne({ user: user._id, studentType: 'Advising' }).select('_id').lean();
  if (!student) fail('Only advising students may view approved extra-hours requests.', 403);
  return { student: student._id, status: { $in: approvedStatuses } };
}
function parseQuery(query) {
  if (Object.keys(query).some(key => !['search', 'advisor', 'decision', 'settlementOption', 'settlementStatus', 'page'].includes(key)) ||
    Object.values(query).some(value => typeof value !== 'string')) fail('Invalid extra-hours request filters.');
  const result = Object.fromEntries(Object.entries(query).map(([key, value]) => [key, value.trim()]));
  result.page = Number(result.page || 1);
  if (!Number.isSafeInteger(result.page) || result.page < 1 || result.page > 10000) fail('Invalid results page.');
  if ((result.search || '').length > 100) fail('Student ID search is limited to 100 characters.');
  if (result.advisor && !mongoose.isObjectIdOrHexString(result.advisor)) fail('Select a valid requesting Advisor.');
  if (result.decision && !decisions.includes(result.decision)) fail('Select a valid Coordinator decision.');
  if (result.settlementOption && !['None', 'Wallet', 'Gateway', 'Deferred'].includes(result.settlementOption)) fail('Select a valid settlement option.');
  if (result.settlementStatus && !settlementStates.includes(result.settlementStatus)) fail('Select a valid settlement status.');
  return result;
}
function pipelineFor(filter, query) {
  // Cast IDs explicitly: Mongoose does not cast aggregation match stages.
  const match = { requestType: 'ExtraHour', ...filter };
  for (const key of ['student', 'submittedBy']) if (typeof match[key] === 'string') match[key] = new mongoose.Types.ObjectId(match[key]);
  const derived = {};
  if (query.decision) derived.coordinatorDecision = query.decision;
  if (query.settlementStatus) derived.settlementStage = query.settlementStatus;
  if (query.settlementOption === 'None') derived.$or = [{ settlementOption: { $exists: false } }, { settlementOption: null }];
  else if (query.settlementOption) derived.settlementOption = query.settlementOption;
  return [
    { $match: match },
    { $lookup: { from: Payment.collection.collectionName, let: { requestId: '$_id' }, as: 'latestPayment', pipeline: [
      { $match: { $expr: { $eq: ['$request', '$$requestId'] } } }, { $sort: { createdAt: -1, _id: -1 } }, { $limit: 1 }, { $project: { status: 1 } }
    ] } },
    { $set: { coordinatorDecision: { $switch: { branches: [
      { case: { $eq: ['$status', 'Withdrawn'] }, then: 'Withdrawn' }, { case: { $eq: ['$status', 'Pending'] }, then: 'Pending' }, { case: { $eq: ['$status', 'Rejected'] }, then: 'Rejected' },
      { case: { $in: ['$status', approvedStatuses] }, then: 'Approved' }
    ], default: { $ifNull: ['$decision', 'Pending'] } } } } },
    { $set: { settlementStage: { $switch: { branches: [
      ...['Paid', 'Deferred', 'Refunded', 'Cancelled'].map(status => ({ case: { $eq: ['$status', status] }, then: status })),
      ...['Refunded', 'Cancelled'].map(status => ({ case: { $eq: ['$settlementStatus', status] }, then: status })),
      ...['Failed', 'Cancelled'].map(status => ({ case: { $eq: [{ $arrayElemAt: ['$latestPayment.status', 0] }, status] }, then: status })),
      { case: { $eq: ['$settlementStatus', 'Processing'] }, then: 'Processing' },
      { case: { $eq: ['$coordinatorDecision', 'Approved'] }, then: 'AwaitingPaymentChoice' }
    ], default: 'NotApproved' } } } },
    { $match: derived }, { $sort: { submittedAt: -1, _id: -1 } },
    { $facet: { rows: [{ $skip: (query.page - 1) * 25 }, { $limit: 25 }, { $unset: 'latestPayment' }], total: [{ $count: 'count' }] } }
  ];
}
async function listExtraHours({ user, query = {} }) {
  const parsed = parseQuery(query);
  if (user.role !== 'Coordinator' && parsed.advisor) fail('Only Coordinators may filter by requesting Advisor.', 403);
  const filter = await scope(user);
  if (parsed.advisor) filter.submittedBy = new mongoose.Types.ObjectId(parsed.advisor);
  if (parsed.search) {
    const regex = new RegExp(parsed.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const students = await Student.find({ studentId: regex }).select('_id').lean();
    const ids = students.map(student => student._id);
    if (filter.student) { if (!ids.some(value => id(value) === id(filter.student))) filter.student = { $in: [] }; }
    else filter.student = { $in: ids };
  }
  const [page] = await ExtraHourRequest.aggregate(pipelineFor(filter, parsed));
  const rows = await ExtraHourRequest.populate(page?.rows || [], populate);
  const advisors = user.role === 'Coordinator' ? await User.find({ role: 'Advisor' }).select('fullName email').sort({ fullName: 1, _id: 1 }).lean() : [];
  const total = page?.total?.[0]?.count || 0;
  return { requests: rows, total, page: parsed.page, pageSize: 25, hasMore: parsed.page * 25 < total, advisors,
    filters: { decisions, settlementStatuses: settlementStates }, message: total ? null : 'No extra-hours requests match these filters.' };
}
async function contextFor(request, session = null) {
  const student = await Student.findById(request.student).session(session).lean();
  const term = await Term.findById(request.term).session(session).lean();
  if (!student || student.studentType !== 'Advising' || !term) fail('The student or request term is no longer available.', 409);
  const schedule = await Schedule.findOne({ student: student._id, term: term._id }).session(session).lean();
  return { student, term, schedule, session, rules: await loadRules(student, term, schedule, session) };
}
async function currentQuote(request, session = null) {
  const ctx = await contextFor(request, session);
  const current = await getCurrentTerm();
  if (!current || id(current) !== id(ctx.term)) fail('This request is not in the current academic term.', 409);
  const options = await extraHourOptions(ctx, { ignoreRequestId: id(request), allowReview: true });
  const input = parseExtraRequest({ items: (request.items || []).map(item => ({ course: id(item.course), hours: item.hours })), bachelorCompanions: request.bachelorCompanions === true }, ctx.rules.catalogue);
  return quoteExtraRequest(ctx, options, input);
}
async function getExtraHourDetail({ requestId, user }) {
  if (!mongoose.isObjectIdOrHexString(requestId)) fail('Invalid extra-hours request ID.');
  const filter = await scope(user);
  const request = await ExtraHourRequest.findOne({ _id: requestId, ...filter }).lean();
  if (!request) fail('Extra-hours request not found.', 404);
  const payment = await Payment.findOne({ request: request._id }).sort({ createdAt: -1, _id: -1 }).select('status').lean();
  let review = null;
  if (user.role === 'Coordinator' && request.status === 'Pending') {
    try { review = { canApprove: true, quote: await currentQuote(request), issues: [] }; }
    catch (error) { if (!error.status) throw error; review = { canApprove: false, issues: [error.message], quote: null }; }
  }
  const [row] = await ExtraHourRequest.populate([request], populate);
  return { request: { ...row, coordinatorDecision: decisionOf(request), settlementStage: settlementOf(request, payment) }, review };
}
async function decideExtraHours({ requestId, user, body }) {
  if (user.role !== 'Coordinator') fail('Only Coordinators may decide extra-hours requests.', 403);
  if (!mongoose.isObjectIdOrHexString(requestId) || !body || Object.keys(body).some(key => !['status', 'responseNote', 'expectedVersion', 'expectedTotalCost'].includes(key)) ||
    !['Approved', 'Rejected'].includes(body.status) || typeof body.responseNote !== 'string' || !body.responseNote.trim() || body.responseNote.length > 2000 ||
    (body.expectedVersion !== undefined && (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0))) fail('Choose approve or reject and provide a response note of up to 2,000 characters.');
  return transaction(async session => {
    let request = await ExtraHourRequest.findById(requestId).session(session).lean();
    if (!request) fail('Extra-hours request not found.', 404);
    await lock([request.term], session);
    request = await ExtraHourRequest.findById(requestId).session(session).lean();
    if (!request) fail('Extra-hours request not found.', 404);
    if (request.status !== 'Pending') fail('This request has already been decided. Refresh the request details.', 409);
    if (body.expectedVersion !== undefined && (request.__v || 0) !== body.expectedVersion) fail('The request changed. Refresh the details before deciding.', 409);
    let quote;
    if (body.status === 'Approved') {
      quote = await currentQuote(request, session);
      if ((body.expectedTotalCost ?? request.totalCost) !== quote.totalCost) fail('The itemized cost changed. Refresh the details and review the new cost.', 409);
    }
    const update = { status: body.status, decision: body.status, responseNote: body.responseNote.trim(), resolvedAt: new Date(), resolvedBy: user._id,
      ...(quote ? { items: quote.items, totalHours: quote.totalHours, additionalHours: quote.additionalHours, totalCost: quote.totalCost, eligibility: quote.eligibility, settlementStatus: 'Pending' } : {}) };
    const saved = await ExtraHourRequest.findOneAndUpdate({ _id: request._id, status: 'Pending', ...(request.__v !== undefined ? { __v: request.__v } : {}) },
      { $set: update, $inc: { __v: 1 } }, { session, returnDocument: 'after', runValidators: true }).lean();
    if (!saved) fail('This request was decided by another user. Refresh the details.', 409);
    await History.create([{ request: request._id, action: `ExtraHour${body.status}`, oldStatus: 'Pending', newStatus: body.status,
      performedBy: user._id, note: body.responseNote.trim() }], { session });
    await notifications.notifyAdvisingStudent(request.student, {
      type: `ExtraHour${body.status}`, title: `Extra-hours request ${body.status.toLowerCase()}`,
      message: body.status === 'Approved'
        ? 'Your extra-hours request was approved. Open Advising requests to pay or confirm next-installment deferral.'
        : `Your extra-hours request was rejected. Coordinator response: ${update.responseNote}`,
      relatedEntityType: 'Request', relatedEntityId: request._id
    }, session);
    return { message: body.status === 'Approved' ? 'Request approved. The student must settle it before the hours and courses become usable.' : 'Extra-hours request rejected.', request: saved };
  });
}
module.exports = { listExtraHours, getExtraHourDetail, decideExtraHours, parseQuery, pipelineFor, decisionOf, settlementOf, currentQuote };
