const mongoose = require('mongoose');
const Plan = require('../models/GraduationPlan');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const AcademicTerm = require('../models/AcademicTerm');
const transaction = require('./transactions');
const notifications = require('./notificationService');

const SUBMITTED_STATUSES = ['Submitted', 'Accepted'];
const PAGE_SIZE = 25;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const literalRegex = value => new RegExp(String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

function parseDate(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${name} must use YYYY-MM-DD format.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) fail(`${name} must be a valid calendar date.`);
  return date;
}

async function parseListQuery(query, role) {
  const allowed = role === 'Coordinator'
    ? ['status', 'advisor', 'from', 'through', 'search', 'page']
    : ['page'];
  if (Object.keys(query).some(key => !allowed.includes(key))) fail('Unsupported submitted graduation-plan filter.');

  const pageValue = query.page === undefined ? '1' : query.page;
  if (typeof pageValue !== 'string' || !/^[1-9]\d{0,5}$/.test(pageValue) || Number(pageValue) > 100000) {
    fail('Select a valid submitted graduation-plan page.');
  }
  const page = Number(pageValue);
  const filter = { status: { $in: SUBMITTED_STATUSES }, isPrivateDraft: { $ne: true }, submittedAt: { $exists: true } };

  if (role === 'Coordinator') {
    if (query.status !== undefined) {
      if (typeof query.status !== 'string' || !SUBMITTED_STATUSES.includes(query.status)) fail('Select a valid submitted graduation-plan status.');
      filter.status = query.status;
    }
    if (query.advisor !== undefined) {
      if (!validId(query.advisor)) fail('Select a valid Advisor.');
      filter.createdBy = query.advisor;
    }
    if (query.from !== undefined || query.through !== undefined) {
      const from = query.from === undefined ? null : parseDate(query.from, 'Submission start date');
      const through = query.through === undefined ? null : parseDate(query.through, 'Submission end date');
      if (from && through && from > through) fail('Submission start date must be on or before the end date.');
      filter.submittedAt = {
        $exists: true,
        ...(from && { $gte: from }),
        ...(through && { $lt: new Date(through.getTime() + 86400000) })
      };
    }
    if (query.search !== undefined) {
      if (typeof query.search !== 'string' || query.search.length > 100) fail('Search must be 100 characters or fewer.');
      const search = query.search.trim();
      if (search) {
        const regex = literalRegex(search);
        const [students, advisors] = await Promise.all([
          Student.find({ studentId: regex }).select('_id').lean(),
          User.find({ $or: [{ fullName: regex }, { email: regex }] }).select('_id').lean()
        ]);
        filter.$or = [
          { student: { $in: students.map(student => student._id) } },
          { createdBy: { $in: advisors.map(advisor => advisor._id) } }
        ];
      }
    }
  }

  return { filter, page };
}

function refSummary(value) {
  if (!value) return null;
  return { id: String(value._id || value), ...(value.fullName && { fullName: value.fullName }),
    ...(value.email && { email: value.email }), ...(value.studentId && { studentId: value.studentId }) };
}

function planSummary(plan) {
  return {
    id: String(plan._id), status: plan.status, submittedAt: plan.submittedAt || null,
    responseNote: plan.responseNote || '', version: plan.__v || 0,
    student: refSummary(plan.student), advisor: refSummary(plan.createdBy),
    courseCount: (plan.terms || []).reduce((sum, term) => sum + (term.courses || []).length, 0)
  };
}

async function list({ user, query = {} }) {
  if (!['Advisor', 'Coordinator'].includes(user.role)) fail('You do not have permission to view submitted graduation plans.', 403);
  const { filter, page } = await parseListQuery(query, user.role);
  if (user.role === 'Advisor') filter.createdBy = user._id;
  const rows = await Plan.find(filter)
    .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } })
    .populate('createdBy', 'fullName email')
    .sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1).lean();
  return { plans: rows.slice(0, PAGE_SIZE).map(planSummary), page, hasMore: rows.length > PAGE_SIZE };
}

async function detail({ user, planId }) {
  if (!['Advisor', 'Coordinator'].includes(user.role)) fail('You do not have permission to view submitted graduation plans.', 403);
  if (!validId(planId)) fail('Invalid graduation-plan ID.');
  const filter = { _id: planId, status: { $in: SUBMITTED_STATUSES }, isPrivateDraft: { $ne: true }, submittedAt: { $exists: true } };
  if (user.role === 'Advisor') filter.createdBy = user._id;
  const plan = await Plan.findOne(filter)
    .populate({ path: 'student', select: 'studentId user', populate: { path: 'user', select: 'fullName' } })
    .populate('createdBy', 'fullName email')
    .populate('terms.term', 'termCode season year')
    .populate('terms.courses.course', 'courseCode title credits').lean();
  if (!plan) fail('Submitted graduation plan not found.', 404);
  return {
    plan: { ...planSummary(plan), terms: (plan.terms || []).map(group => ({
      term: group.term ? {
        termCode: group.term.termCode || null,
        season: group.term.season || null,
        year: group.term.year || null
      } : null,
      courses: (group.courses || []).map(entry => ({ course: entry.course ? {
        courseCode: entry.course.courseCode || null,
        title: entry.course.title || null,
        credits: Number.isFinite(entry.course.credits) ? entry.course.credits : null
      } : null, isExitExam: entry.isExitExam === true }))
    })), decisionHistory: (plan.decisionHistory || []).map(entry => ({
      status: entry.status, responseNote: entry.responseNote, decidedAt: entry.decidedAt || null,
      decidedBy: entry.decidedBy ? String(entry.decidedBy) : null
    })) }
  };
}

function parseDecision(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['status', 'responseNote', 'expectedVersion'].includes(key)) ||
      !['Accepted', 'Rejected'].includes(body.status)) {
    fail('Provide a valid graduation-plan decision.');
  }
  if (typeof body.responseNote !== 'string' || !body.responseNote.trim() || body.responseNote.trim().length > 2000) {
    fail('Enter a response note of 1 to 2,000 characters.');
  }
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    fail('Refresh the submitted graduation plan before deciding.');
  }
  return { status: body.status, responseNote: body.responseNote.trim(), expectedVersion: body.expectedVersion };
}

function versionFilter(plan) {
  return plan.__v === undefined ? { $exists: false } : plan.__v;
}

async function canCompleteWithinOneYear(plan) {
  const submittedAt = plan.submittedAt && new Date(plan.submittedAt);
  if (!submittedAt || Number.isNaN(submittedAt.getTime())) return false;
  const deadline = new Date(submittedAt);
  deadline.setUTCFullYear(deadline.getUTCFullYear() + 1);
  const termIds = [...new Set((plan.terms || []).map(group => String(group.term)))];
  if (!termIds.length) return (plan.terms || []).length === 0;
  const terms = await AcademicTerm.find({ _id: { $in: termIds } }).select('_id termEnd').lean();
  if (terms.length !== termIds.length) return false;
  const termById = new Map(terms.map(term => [String(term._id), term]));
  return (plan.terms || []).every(group => {
    const term = termById.get(String(group.term));
    return term?.termEnd && new Date(term.termEnd) <= deadline;
  });
}

async function decide({ user, planId, body }) {
  if (user.role !== 'Coordinator') fail('Only Coordinators may decide submitted graduation plans.', 403);
  if (!validId(planId)) fail('Invalid graduation-plan ID.');
  const decision = parseDecision(body);
  const plan = await Plan.findOne({ _id: planId }).lean();
  if (!plan) fail('Graduation plan not found.', 404);
  if (plan.status !== 'Submitted' || plan.isPrivateDraft === true || !plan.submittedAt) {
    fail('Only a submitted graduation plan awaiting review can be decided.', 409);
  }
  if ((plan.__v || 0) !== decision.expectedVersion) fail('This graduation plan changed. Refresh it before deciding.', 409);
  if (decision.status === 'Accepted' && !await canCompleteWithinOneYear(plan)) {
    fail('The plan does not show completion of the remaining requirements within one year of submission.', 409);
  }

  const decidedAt = new Date();
  const nextStatus = decision.status === 'Rejected' ? 'Draft' : 'Accepted';
  const filter = { _id: plan._id, status: 'Submitted', isPrivateDraft: { $ne: true }, submittedAt: { $exists: true }, __v: versionFilter(plan) };
  const updated = await transaction(async session => {
    const saved = await Plan.findOneAndUpdate(filter, {
      $set: { status: nextStatus, isPrivateDraft: decision.status === 'Rejected', responseNote: decision.responseNote,
        decidedBy: user._id, decidedAt },
      $push: { decisionHistory: { status: decision.status, responseNote: decision.responseNote, decidedBy: user._id, decidedAt } },
      $inc: { __v: 1 }
    }, { session, returnDocument: 'after', runValidators: true }).lean();
    if (!saved) fail('This graduation plan changed. Refresh it before deciding.', 409);
    const accepted = decision.status === 'Accepted';
    await notifications.notifyAdvisingStudent(plan.student, {
      type: 'GraduationPlanDecision', title: `Graduation plan ${decision.status.toLowerCase()}`,
      message: accepted ? 'Your graduation plan was accepted. Open Graduation plan to see the approved plan.'
        : 'Your graduation plan was returned to your Advisor for changes. Contact your Advisor for the next steps.',
      relatedEntityType: 'GraduationPlan', relatedEntityId: plan._id
    }, session);
    return saved;
  });
  return { message: decision.status === 'Rejected'
    ? 'Graduation plan rejected and returned to its creating Advisor as a private draft.'
    : 'Graduation plan accepted.', plan: planSummary(updated), decision: {
    status: decision.status, responseNote: decision.responseNote, decidedBy: String(user._id), decidedAt,
    history: (updated.decisionHistory || []).map(entry => ({ status: entry.status, responseNote: entry.responseNote,
      decidedBy: String(entry.decidedBy), decidedAt: entry.decidedAt }))
  } };
}

module.exports = { list, detail, decide, parseListQuery, parseDecision, canCompleteWithinOneYear, PAGE_SIZE };
