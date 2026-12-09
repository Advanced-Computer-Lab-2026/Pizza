const Schedule = require('../models/Schedule');
const GraduationPlan = require('../models/GraduationPlan');
const PaymentTransaction = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const { Request } = require('../models/Request');
const { REFERENCE_TYPES } = require('../models/AdvisingMessage');
const { populateForView, resolveCalendar, studentCanView } = require('./scheduleView');
const { days } = require('../models/shared/meetings');

// Feature 4 — academic context in private conversations (REQ 159, 160). Owner: Zeyad.
//
// A card message stores only { entityType, entityId }. Every time a card is displayed, the record is
// loaded again, checked against the conversation's student and the VIEWER's own rights, and turned
// into a small live summary. Nothing sensitive is copied into the message store, and a record that
// is gone or no longer visible to the viewer is shown as unavailable without saying why.

const idOf = value => String(value?._id ?? value ?? '');
const sameId = (a, b) => a != null && b != null && idOf(a) === idOf(b);
const isObjectId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);

class ContextError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || ({ 400: 'INVALID_REQUEST', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT' }[status] || 'ERROR');
  }
}

const REQUEST_TYPES = {
  ExtraHourRequest: 'ExtraHour',
  SlotChangeRequest: 'SlotChange',
  MandatoryRemovalRequest: 'MandatoryRemoval',
  ExitExamRequest: 'ExitExam'
};

const TYPE_LABELS = {
  ExtraHourRequest: 'Extra-hours request',
  SlotChangeRequest: 'Slot-change request',
  MandatoryRemovalRequest: 'Mandatory-course removal',
  ExitExamRequest: 'Exit-exam request',
  GraduationPlan: 'Graduation plan',
  PaymentTransaction: 'Extra-hours payment',
  DeferredCharge: 'Deferred installment charge',
  Schedule: 'Draft schedule'
};

const STATUS_LABELS = {
  AwaitingPayment: 'Awaiting payment choice',
  Deferred: 'Deferred to next installment',
  Successful: 'Paid',
  'Not Started': 'Not started',
  ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice',
  ReadyToProcess: 'Ready to process'
};

const TONES = {
  success: ['Approved', 'Paid', 'Successful', 'Accepted', 'Completed', 'Processed', 'Settled', 'ReadyToProcess'],
  danger: ['Rejected', 'Failed', 'Cancelled', 'Expired'],
  neutral: ['Withdrawn', 'Refunded', 'Not Started']
};

const statusLabel = status => STATUS_LABELS[status] || status || 'Unknown';
const toneOf = status => Object.keys(TONES).find(tone => TONES[tone].includes(status)) || 'pending';
const money = amount => Number.isFinite(amount) ? `EGP ${amount.toLocaleString('en-US')}` : '—';
const courseLabel = course => course?.courseCode ? `${course.courseCode}${course.title ? ` · ${course.title}` : ''}` : 'Course unavailable';

// The thread category used when a discussion is opened about a record (REQ 161 / 167).
function categoryFor(entityType, doc) {
  if (entityType === 'MandatoryRemovalRequest' && ['FirstMakeup', 'SecondMakeup'].includes(doc?.reasonCode)) return 'Makeup';
  return ({
    ExtraHourRequest: 'ExtraHours', SlotChangeRequest: 'SlotChange', MandatoryRemovalRequest: 'MandatoryRemoval',
    ExitExamRequest: 'ExitExam', GraduationPlan: 'GraduationPlan', PaymentTransaction: 'Payment',
    DeferredCharge: 'Payment', Schedule: 'DraftSchedule'
  })[entityType] || 'General';
}

function normalizeReference(input) {
  const entityType = input?.entityType;
  const entityId = input?.entityId;
  if (!REFERENCE_TYPES.includes(entityType)) throw new ContextError(400, 'Choose a supported academic record to share.');
  if (!isObjectId(entityId)) throw new ContextError(400, 'Choose a valid academic record to share.');
  return { entityType, entityId };
}

// ---------- Loading (always scoped to the conversation's student) ----------

async function loadEntity(entityType, entityId, studentProfileId) {
  const scope = { _id: entityId, student: studentProfileId };
  if (REQUEST_TYPES[entityType]) {
    return Request.findOne({ ...scope, requestType: REQUEST_TYPES[entityType] })
      .populate([{ path: 'course', select: 'courseCode title credits' }, { path: 'items.course', select: 'courseCode title credits' }])
      .lean();
  }
  if (entityType === 'GraduationPlan') return GraduationPlan.findOne(scope).populate('terms.term', 'termCode').lean();
  if (entityType === 'PaymentTransaction') return PaymentTransaction.findOne(scope).lean();
  if (entityType === 'DeferredCharge') return DeferredCharge.findOne(scope).lean();
  if (entityType === 'Schedule') {
    return populateForView(Schedule.findOne({ ...scope, scheduleType: 'Advising' }))
      .populate('term', 'termCode').lean();
  }
  return null;
}

// ---------- Visibility (per viewer, re-checked on every read) ----------

function scheduleCalendar(schedule) {
  return resolveCalendar({ ...schedule, term: schedule.term?._id || schedule.term });
}

function canView(viewer, entityType, doc, context) {
  if (!doc || !sameId(doc.student, context.profile._id)) return false;
  const isStudent = viewer.role === 'Student';
  switch (entityType) {
    case 'GraduationPlan':
      // REQ 106/110/114: private drafts belong to their creator; students only see an accepted plan.
      if (isStudent) return doc.status === 'Accepted';
      return doc.status === 'Accepted' || sameId(doc.createdBy || doc.advisor, viewer._id);
    case 'Schedule':
      // REQ 31: an advising student sees only a validated review-ready or processed schedule.
      return isStudent ? studentCanView(context.profile, doc, scheduleCalendar(doc)) : true;
    default:
      // Requests and payments concern the student's own record; the assigned advisor may review them (REQ 43, 95).
      return true;
  }
}

// ---------- Card views ----------

function requestCard(entityType, doc) {
  const facts = [];
  let title = TYPE_LABELS[entityType];
  if (entityType === 'ExtraHourRequest') {
    const courses = (doc.items || []).map(item => item.course?.courseCode).filter(Boolean);
    facts.push({ label: 'Requested hours', value: String(doc.additionalHours ?? (doc.items || []).reduce((sum, item) => sum + (item.hours || 0), 0)) });
    if (courses.length) facts.push({ label: 'Courses', value: courses.join(', ') });
    if (Number.isFinite(doc.totalCost)) facts.push({ label: 'Total cost', value: money(doc.totalCost) });
    if (doc.decision) facts.push({ label: 'Coordinator decision', value: doc.decision });
  } else if (entityType === 'SlotChangeRequest') {
    title = `${TYPE_LABELS[entityType]} · ${doc.course?.courseCode || 'course'}`;
    facts.push({ label: 'Course', value: courseLabel(doc.course) });
    if (doc.componentType) facts.push({ label: 'Component', value: doc.componentType });
    if (doc.approvedSlotId) facts.push({ label: 'Approved slot', value: doc.approvedSlotId });
  } else if (entityType === 'MandatoryRemovalRequest') {
    const makeup = ['FirstMakeup', 'SecondMakeup'].includes(doc.reasonCode);
    title = `${makeup ? 'Makeup request' : TYPE_LABELS[entityType]} · ${doc.course?.courseCode || 'course'}`;
    facts.push({ label: 'Course', value: courseLabel(doc.course) });
    if (doc.reasonCode) facts.push({ label: 'Reason', value: ({ FirstMakeup: 'First makeup', SecondMakeup: 'Second makeup', Completed157Hours: 'More than 157 hours completed', RestrictedPair: 'Restricted course pair' })[doc.reasonCode] || doc.reasonCode });
  } else if (entityType === 'ExitExamRequest') {
    title = `${TYPE_LABELS[entityType]} · ${doc.course?.courseCode || 'course'}`;
    facts.push({ label: 'Course', value: courseLabel(doc.course) });
  }
  facts.push({ label: 'Submitted', value: doc.submittedAt ? new Date(doc.submittedAt).toISOString() : '—', type: 'date' });
  return { title, status: doc.status, facts, updatedAt: doc.updatedAt || doc.submittedAt };
}

function planCard(doc) {
  const remaining = (doc.terms || []).reduce((sum, term) => sum + (term.courses?.length || 0), 0);
  const exitExams = (doc.terms || []).reduce((sum, term) => sum + (term.courses || []).filter(course => course.isExitExam).length, 0);
  const status = doc.isPrivateDraft && doc.status === 'Draft' ? 'Draft' : doc.status;
  return {
    title: TYPE_LABELS.GraduationPlan,
    status,
    facts: [
      { label: 'Planned terms', value: (doc.terms || []).map(term => term.term?.termCode).filter(Boolean).join(', ') || '—' },
      { label: 'Courses planned', value: String(remaining) },
      ...(exitExams ? [{ label: 'Exit exams', value: String(exitExams) }] : [])
    ],
    updatedAt: doc.updatedAt
  };
}

function paymentCard(entityType, doc) {
  if (entityType === 'PaymentTransaction') {
    return {
      title: TYPE_LABELS.PaymentTransaction,
      status: doc.status,
      facts: [
        { label: 'Amount', value: money(doc.amount) },
        { label: 'Method', value: doc.method === 'Gateway' ? 'Online gateway' : 'Wallet' },
        ...(doc.paymentReference ? [{ label: 'Reference', value: doc.paymentReference }] : [])
      ],
      updatedAt: doc.updatedAt || doc.createdAt
    };
  }
  return {
    title: TYPE_LABELS.DeferredCharge,
    status: doc.status,
    facts: [
      { label: 'Amount', value: money(doc.amount) },
      { label: 'Installment', value: doc.installmentLabel || doc.installmentReference || '—' },
      ...(doc.installmentDueDate ? [{ label: 'Due', value: new Date(doc.installmentDueDate).toISOString(), type: 'date' }] : [])
    ],
    updatedAt: doc.updatedAt || doc.createdAt
  };
}

// REQ 160: summary + compact week overview; the full timetable is fetched separately (schedulePreview).
function scheduleCard(doc) {
  const calendar = scheduleCalendar(doc);
  const courses = (doc.courses || []).filter(entry => entry.course?.courseCode);
  const creditHours = courses.reduce((sum, entry) => sum + (Number(entry.course.credits) || 0), 0);
  return {
    title: `${TYPE_LABELS.Schedule}${doc.term?.termCode ? ` · ${doc.term.termCode}` : ''}`,
    status: doc.status,
    facts: [
      { label: 'Courses', value: String(courses.length) },
      { label: 'Credit hours', value: String(creditHours) },
      { label: 'Version', value: String(doc.version || 1) }
    ],
    schedule: {
      courseCount: courses.length,
      creditHours,
      days: days.map(day => ({ day, meetings: calendar.events.filter(event => event.day === day).length })),
      daysOff: calendar.daysOff.length,
      openIssues: calendar.issues.length
    },
    updatedAt: doc.updatedAt
  };
}

// Where "Open record" takes this viewer. The destination page re-checks access itself (REQ 134-style deep link).
function openTarget(viewer, entityType, context) {
  const student = viewer.role === 'Student';
  switch (entityType) {
    case 'ExtraHourRequest': return { page: 'advisingRequests', requestType: 'ExtraHour' };
    case 'SlotChangeRequest': return { page: 'advisingRequests', requestType: 'SlotChange' };
    case 'MandatoryRemovalRequest': return student ? null : { page: 'advisingRequests', requestType: 'MandatoryRemoval' };
    case 'ExitExamRequest': return { page: 'advisingRequests', requestType: 'ExitExam' };
    case 'GraduationPlan': return { page: 'advisingRequests', requestType: 'GraduationPlan' };
    case 'PaymentTransaction':
    case 'DeferredCharge': return student ? { page: 'financialRecords' } : { page: 'advisingRequests', requestType: 'ExtraHour' };
    case 'Schedule': return student ? { page: 'weeklySchedule' } : { page: 'advisingDraft', student: idOf(context.profile._id) };
    default: return null;
  }
}

function buildCard(viewer, entityType, doc, context) {
  const base = REQUEST_TYPES[entityType] ? requestCard(entityType, doc)
    : entityType === 'GraduationPlan' ? planCard(doc)
      : entityType === 'Schedule' ? scheduleCard(doc)
        : paymentCard(entityType, doc);
  return {
    entityType,
    entityId: idOf(doc._id),
    available: true,
    typeLabel: TYPE_LABELS[entityType],
    category: categoryFor(entityType, doc),
    ...base,
    statusLabel: statusLabel(base.status),
    tone: toneOf(base.status),
    open: openTarget(viewer, entityType, context)
  };
}

const unavailableCard = reference => ({
  entityType: reference.entityType,
  entityId: idOf(reference.entityId),
  available: false,
  typeLabel: TYPE_LABELS[reference.entityType] || 'Academic record',
  message: 'This record is no longer available to you. It may have been removed, reassigned or hidden until it is ready.'
});

// Resolves one reference for `viewer`. Missing, foreign and hidden records all look the same.
async function resolveReference(viewer, context, reference, cache = new Map()) {
  const key = `${reference.entityType}:${idOf(reference.entityId)}`;
  if (!cache.has(key)) cache.set(key, loadEntity(reference.entityType, idOf(reference.entityId), context.profile._id).catch(() => null));
  const doc = await cache.get(key);
  if (!canView(viewer, reference.entityType, doc, context)) return unavailableCard(reference);
  return buildCard(viewer, reference.entityType, doc, context);
}

// Loads a record that is about to be shared, requiring that BOTH participants may see it, so a card
// never exposes a record to the counterpart that they could not open in the portal themselves.
async function loadShareable(context, sender, reference) {
  const doc = await loadEntity(reference.entityType, reference.entityId, context.profile._id);
  const counterpart = sender.role === 'Student' ? context.advisorUser : context.studentUser;
  if (!canView(sender, reference.entityType, doc, context)) {
    throw new ContextError(404, 'This record is not available to share.', 'NOT_FOUND');
  }
  if (!canView(counterpart, reference.entityType, doc, context)) {
    throw new ContextError(409, reference.entityType === 'Schedule'
      ? 'The student cannot see this schedule yet. Share it after it is marked Ready for Student Review.'
      : 'The other participant cannot view this record yet, so it cannot be shared.', 'NOT_VISIBLE_TO_COUNTERPART');
  }
  return doc;
}

// REQ 159/160: the records of THIS conversation's student that the viewer could share right now.
async function listShareable(viewer, context) {
  const student = context.profile._id;
  const [requests, plans, payments, deferred, schedules] = await Promise.all([
    Request.find({ student, requestType: { $in: Object.values(REQUEST_TYPES) } }).sort({ submittedAt: -1 }).limit(40)
      .populate([{ path: 'course', select: 'courseCode title credits' }, { path: 'items.course', select: 'courseCode title credits' }]).lean(),
    GraduationPlan.find({ student }).sort({ updatedAt: -1 }).limit(5).populate('terms.term', 'termCode').lean(),
    PaymentTransaction.find({ student }).sort({ createdAt: -1 }).limit(10).lean(),
    DeferredCharge.find({ student }).sort({ createdAt: -1 }).limit(10).lean(),
    populateForView(Schedule.find({ student, scheduleType: 'Advising' }).sort({ updatedAt: -1 }).limit(3)).populate('term', 'termCode').lean()
  ]);
  const typeOfRequest = Object.fromEntries(Object.entries(REQUEST_TYPES).map(([entityType, requestType]) => [requestType, entityType]));
  const candidates = [
    ...schedules.map(doc => ['Schedule', doc]),
    ...requests.map(doc => [typeOfRequest[doc.requestType], doc]),
    ...plans.map(doc => ['GraduationPlan', doc]),
    ...payments.map(doc => ['PaymentTransaction', doc]),
    ...deferred.map(doc => ['DeferredCharge', doc])
  ];
  const counterpart = viewer.role === 'Student' ? context.advisorUser : context.studentUser;
  return candidates
    .filter(([entityType, doc]) => canView(viewer, entityType, doc, context))
    .map(([entityType, doc]) => ({
      ...buildCard(viewer, entityType, doc, context),
      shareable: canView(counterpart, entityType, doc, context)
    }));
}

// REQ 160: the authorized full timetable behind a schedule card (read-only; never changes or approves it).
async function schedulePreview(viewer, context, scheduleId) {
  if (!isObjectId(scheduleId)) throw new ContextError(404, 'This schedule is not available.', 'NOT_FOUND');
  const doc = await loadEntity('Schedule', scheduleId, context.profile._id);
  if (!canView(viewer, 'Schedule', doc, context)) throw new ContextError(404, 'This schedule is not available.', 'NOT_FOUND');
  const calendar = scheduleCalendar(doc);
  const card = scheduleCard(doc);
  return {
    schedule: {
      id: idOf(doc._id),
      term: doc.term?.termCode || null,
      status: doc.status,
      statusLabel: statusLabel(doc.status),
      version: doc.version || 1,
      courseCount: card.schedule.courseCount,
      creditHours: card.schedule.creditHours,
      courses: (doc.courses || []).filter(entry => entry.course?.courseCode).map(entry => ({
        courseCode: entry.course.courseCode, title: entry.course.title, credits: entry.course.credits, category: entry.category
      })),
      events: calendar.events,
      daysOff: calendar.daysOff,
      issues: viewer.role === 'Student' ? [] : calendar.issues
    }
  };
}

module.exports = {
  ContextError,
  TYPE_LABELS,
  categoryFor,
  normalizeReference,
  loadEntity,
  canView,
  buildCard,
  resolveReference,
  loadShareable,
  listShareable,
  schedulePreview,
  statusLabel,
  toneOf
};
