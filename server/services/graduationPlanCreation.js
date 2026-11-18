const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const AcademicHistory = require('../models/AcademicHistory');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const GraduationPlan = require('../models/GraduationPlan');
const { Request } = require('../models/Request');
const { calculate, id } = require('./advisingRules');
const currentTerm = require('../utils/currentTerm');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const fail = (message, status = 400, errors = []) => { throw Object.assign(new Error(message), { status, errors }); };
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const programKey = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { csen: 'cs', 'computer science': 'cs', 'media engineering & technology': 'met',
    'media engineering and technology': 'met' }[key] || key;
};

function nextTerms(terms, now = new Date()) {
  const nextYear = new Date(now); nextYear.setUTCFullYear(nextYear.getUTCFullYear() + 1);
  const selected = new Set();
  return [...terms].filter(term => new Date(term.termStart) >= now && new Date(term.termStart) < nextYear)
    .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))
    .filter(term => !selected.has(term.season) && selected.add(term.season));
}

function buildContext({ student, history, catalogue, terms, offerings, requests = [], schedule = null, term = null }) {
  const rules = calculate(student, history, catalogue);
  // Match REQ54: processed current registrations are separate from remaining
  // courses. A draft schedule never removes a course from the remaining list.
  const registered = new Set(schedule?.status === 'Processed' ? schedule.courses.map(entry => id(entry.course)) : []);
  const taken = new Set([...rules.passed, ...registered]);
  const program = new Set([programKey(student.major), programKey(student.faculty)].filter(Boolean));
  const remaining = catalogue.filter(course => program.has(programKey(course.major)) && !taken.has(id(course)))
    .sort((a, b) => (a.recommendedSemester ?? Infinity) - (b.recommendedSemester ?? Infinity) || a.courseCode.localeCompare(b.courseCode));
  return { student, rules, remaining, catalogue, terms, offerings, requests, registered, currentTerm: term };
}

async function loadContext(studentId, session = null, now = new Date()) {
  if (!validId(studentId)) fail('Invalid advising student ID.');
  const student = await Student.findById(studentId).session(session).populate('user', 'fullName').lean();
  if (!student || student.studentType !== 'Advising') fail('Advising student not found.', 404);
  // Sequential queries are safe inside a MongoDB transaction.
  const history = await AcademicHistory.findOne({ student: student._id }).session(session).lean();
  const catalogue = await Course.find({}).session(session).lean();
  const term = await currentTerm.getCurrentTerm(session);
  const schedule = term ? await Schedule.findOne({ student: student._id, term: term._id }).session(session).lean() : null;
  const terms = nextTerms(await AcademicTerm.find({ termStart: { $gte: now } }).session(session).lean(), now);
  const offerings = await CourseOffering.find({ term: { $in: terms.map(t => t._id) }, isPublished: true }).session(session).lean();
  const requests = await Request.find({ student: student._id }).session(session).lean();
  return buildContext({ student, history, catalogue, term, schedule, terms, offerings, requests });
}

function examApproval(ctx, courseId) {
  const failed = ctx.remaining.filter(course => ctx.rules.failed.includes(id(course)));
  if (failed.length !== 1 || id(failed[0]) !== courseId) return null;
  return ctx.requests.find(request => request.requestType === 'ExitExam' && request.status === 'Approved' && id(request.course) === courseId) || null;
}

function termLimit(ctx, termId, entries) {
  const selected = new Set(entries.filter(e => !e.isExitExam).map(e => id(e.course)));
  const extra = ctx.requests.filter(request => request.requestType === 'ExtraHour' && id(request.term) === termId &&
    ['Approved', 'AwaitingPayment', 'Paid', 'Deferred'].includes(request.status) &&
    (request.items || []).every(item => selected.has(id(item.course))))
    .reduce((sum, request) => sum + (request.additionalHours ?? request.totalHours ?? 0), 0);
  // Planning approval does not activate actual schedule hours or bypass payment.
  return ctx.rules.probation ? ctx.rules.allowed : Math.min(34, ctx.rules.allowed + extra);
}

function validate(ctx, terms) {
  const errors = [], placements = new Map(), totals = [];
  const courseMap = new Map(ctx.remaining.map(course => [id(course), course]));
  const selectedTerms = new Set();
  if (ctx.terms.length !== 3) errors.push('An Administrator must configure the next Winter, Spring and Summer terms before you create a plan.');
  for (const group of terms) {
    const term = ctx.terms.find(t => id(t) === id(group.term));
    if (!term) { errors.push('Use only the next Winter, Spring and Summer terms shown in the form.'); continue; }
    if (selectedTerms.has(id(term))) errors.push('Each academic term can appear only once.');
    selectedTerms.add(id(term));
    let hours = 0;
    for (const entry of group.courses) {
      const courseId = id(entry.course), course = courseMap.get(courseId);
      if (!course) { errors.push('A selected course is not in this student’s remaining curriculum.'); continue; }
      if (placements.has(courseId)) errors.push(`${course.courseCode}: assign this course exactly once.`);
      placements.set(courseId, { term, isExitExam: entry.isExitExam });
      if (entry.isExitExam) {
        if (!examApproval(ctx, courseId)) errors.push(`${course.courseCode}: an approved exit exam for the single remaining failed course is required.`);
      } else {
        if (!Number.isFinite(course.credits) || course.credits < 0) errors.push(`${course.courseCode}: valid credit hours must be configured.`);
        else hours += course.credits;
        if (course.offeringSeason !== term.season || !ctx.offerings.some(o => o.isPublished && id(o.course) === courseId && id(o.term) === id(term))) {
          errors.push(`${course.courseCode}: ${term.termCode} needs a published offering in the course’s offering season.`);
        }
      }
    }
    const limit = termLimit(ctx, id(term), group.courses);
    totals.push({ term: id(term), hours, limit });
    if (hours > limit) errors.push(`${term.termCode}: ${hours} hours exceed the permitted ${limit} hours.`);
  }
  for (const course of ctx.remaining) {
    const placement = placements.get(id(course));
    if (!placement) { errors.push(`${course.courseCode}: assign the remaining course to a term.`); continue; }
    if (placement.isExitExam) continue;
    for (const prerequisite of course.prerequisites || []) {
      if (ctx.rules.passed.includes(id(prerequisite))) continue;
      // Current registrations remain conditional on completion before the
      // dependent course starts; they are not recorded as passed by this feature.
      const completion = ctx.registered.has(id(prerequisite)) ? ctx.currentTerm?.termEnd
        : placements.get(id(prerequisite))?.term.termEnd;
      if (!completion || new Date(completion) >= new Date(placement.term.termStart)) {
        errors.push(`${course.courseCode}: every prerequisite must finish in an earlier term.`);
      }
    }
  }
  return { errors: [...new Set(errors)], totals };
}

function parseTerms(body) {
  if (!body || Array.isArray(body) || typeof body !== 'object' || Object.keys(body).some(k => k !== 'terms') ||
      !Array.isArray(body.terms) || body.terms.length > 3) fail('Provide a plan containing up to three academic terms.');
  return body.terms.map(group => {
    if (!group || Array.isArray(group) || Object.keys(group).some(k => !['term', 'courses'].includes(k)) ||
        !validId(group.term) || !Array.isArray(group.courses) || group.courses.length > 500) fail('Select valid academic terms and course lists.');
    return { term: group.term.toLowerCase(), courses: group.courses.map(entry => {
      if (!entry || Array.isArray(entry) || Object.keys(entry).some(k => !['course', 'isExitExam'].includes(k)) ||
          !validId(entry.course) || (entry.isExitExam !== undefined && typeof entry.isExitExam !== 'boolean')) fail('Select valid course and exit-exam details.');
      return { course: entry.course.toLowerCase(), isExitExam: entry.isExitExam === true };
    }) };
  });
}

function options(ctx) {
  return {
    student: { id: id(ctx.student), studentId: ctx.student.studentId, fullName: ctx.student.user?.fullName },
    standardHours: ctx.rules.standard, allowedHours: ctx.rules.allowed, probation: ctx.rules.probation,
    currentRegistrationNote: ctx.registered.size ? 'Current processed registrations are excluded from remaining courses; their prerequisites must finish before a later planned course starts.' : null,
    terms: ctx.terms.map(t => ({ id: id(t), termCode: t.termCode, season: t.season, termStart: t.termStart, termEnd: t.termEnd })),
    courses: ctx.remaining.map(course => ({ id: id(course), courseCode: course.courseCode, title: course.title, credits: course.credits,
      offeringSeason: course.offeringSeason, prerequisites: (course.prerequisites || []).map(p => ctx.catalogue.find(c => id(c) === id(p))?.courseCode || id(p)),
      availableTerms: ctx.terms.filter(t => course.offeringSeason === t.season && ctx.offerings.some(o => o.isPublished && id(o.course) === id(course) && id(o.term) === id(t))).map(id),
      exitExamApproved: Boolean(examApproval(ctx, id(course))) })),
    // Only the hours and course conditions needed to display per-term limits.
    extraApprovals: ctx.requests.filter(r => r.requestType === 'ExtraHour' && ['Approved', 'AwaitingPayment', 'Paid', 'Deferred'].includes(r.status))
      .map(r => ({ term: id(r.term), courses: (r.items || []).map(item => id(item.course)), hours: r.additionalHours ?? r.totalHours ?? 0 }))
  };
}

async function create({ studentId, advisorId, body }) {
  const terms = parseTerms(body);
  return transaction(async session => {
    const ctx = await loadContext(studentId, session);
    await lockTerms(ctx.terms.map(t => t._id), session);
    const result = validate(ctx, terms);
    if (result.errors.length) fail('Correct the graduation-plan issues before creating it.', 409, result.errors);
    const exam = terms.flatMap(t => t.courses).find(e => e.isExitExam);
    const approval = exam && examApproval(ctx, exam.course);
    const [plan] = await GraduationPlan.create([{ student: studentId, advisor: advisorId, createdBy: advisorId,
      status: 'Draft', isPrivateDraft: true, terms, ...(approval && { exitExamRequest: approval._id }) }], { session });
    return { message: 'Graduation plan created successfully.', plan: { id: id(plan), status: plan.status, terms: plan.terms }, totals: result.totals };
  });
}

module.exports = { loadContext, buildContext, nextTerms, validate, parseTerms, termLimit, options, create };
