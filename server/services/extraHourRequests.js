const mongoose = require('mongoose');
const GraduationPlan = require('../models/GraduationPlan');
const Offering = require('../models/CourseOffering');
const { id, isHumanity } = require('./advisingRules');
const { isBachelorProjectCourse } = require('../utils/bachelorProject');
const { matchesAdvisingGroup } = require('./advisingOfferingEligibility');

const committedStatuses = new Set(['Approved', 'AwaitingPayment', 'Paid', 'Deferred']);
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const hundredths = value => Math.round(value * 100);
const sum = values => values.reduce((n, value) => n + hundredths(value), 0) / 100;
const validHours = value => typeof value === 'number' && Number.isFinite(value) && value > 0 &&
  Number.isSafeInteger(hundredths(value)) && Math.abs(value * 100 - hundredths(value)) < 1e-7;

// An accepted plan alone is insufficient: every planned term must exist, and its
// final term must end in the coming calendar year. Never infer this from semester.
function graduationEvidence(plans, now = new Date()) {
  const horizon = new Date(now);
  horizon.setUTCFullYear(horizon.getUTCFullYear() + 1);
  for (const plan of plans) {
    if (plan.status !== 'Accepted' || plan.isPrivateDraft || !plan.terms?.length) continue;
    const ends = plan.terms.map(entry => entry.term?.termEnd && new Date(entry.term.termEnd));
    if (ends.some(end => !end || !Number.isFinite(end.getTime()))) continue;
    const completion = new Date(Math.max(...ends.map(end => end.getTime())));
    if (completion >= now && completion <= horizon) {
      return { withinOneYear: true, planId: id(plan), expectedCompletion: completion.toISOString(),
        explanation: 'An accepted graduation plan finishes within one year.' };
    }
  }
  return { withinOneYear: false, planId: null, expectedCompletion: null,
    explanation: 'No accepted graduation plan establishes completion within one year. The three-hour increase limit applies.' };
}

async function extraHourOptions(ctx, { ignoreRequestId, allowReview = false, now = new Date() } = {}) {
  const { rules, student, term, schedule, session = null } = ctx;
  // MongoDB operations on one transactional session must run sequentially.
  const plans = await GraduationPlan.find({ student: student._id, status: 'Accepted', isPrivateDraft: { $ne: true } })
    .session(session).populate({ path: 'terms.term', select: 'termEnd', ordered: true }).lean();
  const offerings = await Offering.find({ term: term._id, isPublished: true }).session(session).lean();
  const graduation = graduationEvidence(plans, now);
  const relevant = rules.requests.filter(request => request.requestType === 'ExtraHour' && id(request) !== ignoreRequestId);
  const committed = relevant.filter(request => committedStatuses.has(request.status));
  const committedHours = sum(committed.map(request => request.additionalHours ?? request.totalHours ?? 0));
  const committedCourses = new Set(committed.flatMap(request => (request.items || []).map(item => id(item.course))));
  const eligible = rules.catalogue.filter(course => !isBachelorProjectCourse(course) && !rules.passed.includes(id(course)) &&
    !(course.prerequisites || []).some(prerequisite => !rules.passed.includes(id(prerequisite))) &&
    (!course.recommendedSemester || course.recommendedSemester <= student.currentSemester) &&
    (!course.offeringSeason || course.offeringSeason === term.season) &&
    offerings.some(offering => id(offering.course) === id(course) && matchesAdvisingGroup(offering, course, student)));
  const maximumTotalHours = rules.probation ? rules.allowed : Math.min(34, rules.allowed + (graduation.withinOneYear ? 34 : 3));
  const bachelorSeason = schedule?.bachelorSeason || null;
  const plannedCourses = [...new Set([...(schedule?.courses || []).filter(entry => entry.category !== 'BachelorProject').map(entry => id(entry.course)),
    ...committedCourses])]
    .map(courseId => rules.catalogue.find(course => id(course) === courseId))
    .filter(course => course && !isBachelorProjectCourse(course))
    .map(course => ({ course: id(course), credits: course.credits }));
  const pending = relevant.find(request => request.status === 'Pending');
  let blockedReason = null;
  if (rules.probation) blockedReason = 'Probation students cannot receive extra hours.';
  else if (!rules.history || !Number.isFinite(rules.history.cumulativeGPA)) blockedReason = 'An academic history with a recorded GPA is required to establish extra-hours eligibility.';
  else if (term.advisingDeadline && now > new Date(term.advisingDeadline)) blockedReason = 'The advising deadline has passed.';
  else if (schedule && !['Draft', 'Reopened'].includes(schedule.status) && !(allowReview && schedule.status === 'ReadyForReview')) blockedReason = 'Only an unprocessed draft can be changed.';
  else if (pending) blockedReason = 'Resolve the existing pending extra-hours request before submitting another.';
  const available = baseline => Math.max(0, hundredths(maximumTotalHours - baseline - committedHours)) / 100;
  return {
    term: { termCode: term.termCode, season: term.season }, standardHours: rules.standard, allowedHours: rules.allowed,
    probation: rules.probation, maximumTotalHours, committedHours, availableHours: available(rules.allowed),
    graduation, blockedReason, pendingRequestId: pending ? id(pending) : null,
    bachelorEligible: rules.bachelorEligible, bachelorSeason,
    bachelorAvailableHours: bachelorSeason ? Math.max(0, sum([maximumTotalHours, ...plannedCourses.map(course => -course.credits)])) : 0,
    plannedCourses,
    courses: eligible.map(course => {
      const repeated = (rules.history?.records || []).some(record => id(record.course) === id(course));
      return { course: id(course), courseCode: course.courseCode, title: course.title, credits: course.credits,
        courseCategory: repeated ? 'Repeated' : 'New', pricePerHour: repeated ? 1000 : 800,
        humanities: isHumanity(course), core: course.courseType === 'Core',
        blockedReason: committedCourses.has(id(course)) ? 'Extra hours for this course are already approved.' : null };
    }).sort((a, b) => a.courseCode.localeCompare(b.courseCode))
  };
}

function parseExtraRequest(body, catalogue) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some(key => !['items', 'courses', 'hours', 'bachelorCompanions', 'expectedTotalCost'].includes(key)) ||
    (body.expectedTotalCost !== undefined && (!validHours(body.expectedTotalCost))) ||
    (body.bachelorCompanions !== undefined && typeof body.bachelorCompanions !== 'boolean')) {
    fail('Enter valid extra-hours request details.', 400);
  }
  let items = body.items;
  // Preserve existing integrations; new forms specify the hours for each course explicitly.
  if (items === undefined && Array.isArray(body.courses) && validHours(body.hours)) {
    let remaining = hundredths(body.hours);
    items = body.courses.map(course => {
      const credits = catalogue.find(item => id(item) === course)?.credits || 0;
      const hours = Math.min(remaining, hundredths(credits));
      remaining -= hours;
      return { course, hours: hours / 100 };
    });
    if (remaining) fail('Requested hours exceed the selected courses’ credit hours.', 400);
  } else if (items !== undefined && (body.courses !== undefined || body.hours !== undefined)) {
    fail('Specify course hours once, using the itemized request.', 400);
  }
  if (!Array.isArray(items) || !items.length || items.length > 100 || items.some(item =>
    !item || typeof item !== 'object' || Array.isArray(item) ||
    Object.keys(item).some(key => !['course', 'hours'].includes(key)) ||
    typeof item.course !== 'string' || !mongoose.isObjectIdOrHexString(item.course) || !validHours(item.hours))) {
    fail('Select courses and enter positive hours with at most two decimal places for every course.', 400);
  }
  const normalized = items.map(item => ({ course: item.course.toLowerCase(), hours: item.hours }));
  if (new Set(normalized.map(item => item.course)).size !== normalized.length) fail('Select each course only once.', 400);
  return { items: normalized, bachelorCompanions: body.bachelorCompanions === true, expectedTotalCost: body.expectedTotalCost };
}

function quoteExtraRequest(ctx, options, input) {
  if (options.blockedReason) fail(options.blockedReason);
  const items = input.items.map(item => {
    const course = options.courses.find(course => course.course === item.course);
    if (!course) fail('Every requested course must be uncompleted, meet prerequisites, and have an eligible published offering in this semester and season.');
    if (course.blockedReason) fail(`${course.courseCode}: ${course.blockedReason}`);
    if (item.hours !== course.credits) fail(`${course.courseCode} is a ${course.credits}-credit course. Request all ${course.credits} course hours; the allowance increase is calculated separately.`, 400);
    return { course: course.course, courseCode: course.courseCode, title: course.title,
      alreadyScheduled: (ctx.schedule?.courses || []).some(entry => id(entry.course) === item.course), hours: item.hours, courseCredits: course.credits, courseCategory: course.courseCategory, pricePerHour: course.pricePerHour,
      subtotal: hundredths(item.hours * course.pricePerHour) / 100 };
  });
  const totalHours = sum(items.map(item => item.hours));
  if (input.bachelorCompanions) {
    const courses = input.items.map(item => options.courses.find(course => course.course === item.course));
    if (!options.bachelorEligible || !options.bachelorSeason) fail('Save a bachelor project season for this eligible student before requesting companion courses.');
    const previous = ctx.rules.requests.filter(request => request.requestType === 'ExtraHour' && request.bachelorCompanions && committedStatuses.has(request.status));
    const all = [...new Set([...previous.flatMap(request => request.items.map(item => id(item.course))), ...input.items.map(item => item.course)])]
      .map(courseId => ctx.rules.catalogue.find(course => id(course) === courseId));
    if (all.some(course => !course || isBachelorProjectCourse(course)) || all.filter(isHumanity).length > 2 ||
      all.filter(course => !isHumanity(course)).length > 2 || all.some(course => !isHumanity(course) && course.courseType !== 'Core') ||
      items.some((item, index) => item.hours !== courses[index].credits)) {
      fail('Bachelor companions must be at most two core courses and two humanities in total; request all their credit hours.');
    }
  }
  const planned = new Map((options.plannedCourses || []).map(course => [course.course, course.credits]));
  const baseHours = sum([...planned.values()]);
  for (const item of items) planned.set(item.course, item.courseCredits);
  const projectedTotalHours = sum([...planned.values()]);
  if (projectedTotalHours > options.maximumTotalHours) {
    fail(`The request would authorize ${projectedTotalHours} total hours; at most ${options.maximumTotalHours} are permitted${options.graduation.withinOneYear ? ' (34-hour maximum)' : ' (at most three above the standard allowance)'}.`);
  }
  const increase = Math.max(0, hundredths(projectedTotalHours - options.allowedHours)) / 100;
  const additionalHours = Math.max(0, hundredths(increase - options.committedHours)) / 100;
  if (!input.bachelorCompanions && !additionalHours) fail('These courses fit within the current allowance. Add them through the draft schedule; no extra-hours request is needed.');
  const totalCost = sum(items.map(item => item.subtotal));
  if (input.expectedTotalCost !== undefined && input.expectedTotalCost !== totalCost) fail('The itemized cost changed. Review the request again before submitting.');
  return { items, totalHours, additionalHours, totalCost, bachelorCompanions: input.bachelorCompanions,
    eligibility: { standardHours: options.standardHours, allowedHours: options.allowedHours,
      gpa: ctx.rules.history?.cumulativeGPA, probation: options.probation, eligibleCourses: true, fullCourseHours: true,
      committedHours: options.committedHours, maximumTotalHours: options.maximumTotalHours,
      projectedTotalHours, baseHours, withinOneYear: options.graduation.withinOneYear,
      graduationPlan: options.graduation.planId || undefined, expectedCompletion: options.graduation.expectedCompletion || undefined,
      checkedAt: new Date() } };
}

module.exports = { graduationEvidence, extraHourOptions, parseExtraRequest, quoteExtraRequest };
