const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const idOf = value => String(value?._id || value).toLowerCase();
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const fail = (status, message) => Object.assign(new Error(message), { status });

async function findPeriod(periodId, session = null) {
  if (!validId(periodId)) throw fail(400, 'Invalid examination period ID.');
  const period = await ExamPeriod.findById(periodId).session(session);
  if (!period) throw fail(404, 'Examination period not found.');
  return period;
}

async function publishedCourses(termId, session = null) {
  const offerings = await CourseOffering.find({ term: termId, isPublished: true })
    .select('course').populate('course', 'courseCode title').session(session).lean();
  const unique = new Map();
  for (const offering of offerings) {
    const course = offering.course;
    if (!course || !validId(idOf(course._id))) {
      throw fail(409, 'A published offering has no valid course record. Correct the course offerings before managing examinations.');
    }
    const id = idOf(course);
    const entry = unique.get(id) || { id, courseCode: course.courseCode, title: course.title, offeringIds: [] };
    if (validId(idOf(offering._id)) && !entry.offeringIds.includes(idOf(offering._id))) entry.offeringIds.push(idOf(offering._id));
    unique.set(id, entry);
  }
  // Include courses with no registrations; eligibility comes from publication.
  return [...unique.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.id.localeCompare(b.id));
}

async function periodCourses(period, courses, session = null) {
  const term = await AcademicTerm.findById(period.term).select('termCode year season').session(session).lean();
  if (!term) throw fail(404, 'The examination period academic term no longer exists.');
  const eligibleIds = new Set(courses.map(course => course.id));
  const excludedCourseIds = [...new Set((period.excludedCourses || []).map(idOf))];
  const excluded = new Set(excludedCourseIds);
  const unavailableIds = excludedCourseIds.filter(id => !eligibleIds.has(id));
  const unavailable = unavailableIds.length ? await Course.find({ _id: { $in: unavailableIds } })
    .select('courseCode title').session(session).lean() : [];
  const unavailableById = new Map(unavailable.map(course => [idOf(course), course]));
  const requiredCourseIds = courses.filter(course => !excluded.has(course.id)).map(course => course.id);
  return {
    period: { ...period.toObject(), term },
    courses: courses.map(course => ({ id: course.id, courseCode: course.courseCode, title: course.title, exempt: excluded.has(course.id) })),
    excludedCourseIds, requiredCourseIds,
    unavailableExclusions: unavailableIds.map(id => ({ id,
      courseCode: unavailableById.get(id)?.courseCode || id,
      title: unavailableById.get(id)?.title || 'Unavailable course' })),
    totals: { eligible: courses.length, exempt: courses.length - requiredCourseIds.length, required: requiredCourseIds.length }
  };
}

async function getPeriodCourses(periodId) {
  return (await getPeriodCourseSources(periodId)).data;
}

// Shared internal source for exam preparation; offering IDs never depend on
// student registrations, so a published course with no students remains eligible.
async function getPeriodCourseSources(periodId, session = null) {
  const period = await findPeriod(periodId, session);
  const courses = await publishedCourses(period.term, session);
  return { period, courses, data: await periodCourses(period, courses, session) };
}

function exclusionInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['excludedCourses', 'expectedVersion'].includes(key)) ||
      !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 ||
      !Array.isArray(body.excludedCourses) || !body.excludedCourses.every(validId)) {
    throw fail(400, 'Provide course IDs and the saved examination period version.');
  }
  const ids = body.excludedCourses.map(idOf);
  if (new Set(ids).size !== ids.length) throw fail(400, 'Course exemptions must not contain duplicates.');
  return ids;
}

async function saveExclusions(periodId, body) {
  const ids = exclusionInput(body);
  if (!validId(periodId)) throw fail(400, 'Invalid examination period ID.');
  return transaction(async session => {
    const period = await findPeriod(periodId, session);
    if ((period.__v || 0) !== body.expectedVersion) {
      throw fail(409, 'This examination period changed. Reload its courses before saving exemptions.');
    }
    // Publication, offering edits and exemption saves share this term lock.
    // A concurrent eligibility change retries the transaction and is rechecked.
    await lockTerms([period.term], session);
    const courses = await publishedCourses(period.term, session);
    const eligible = new Set(courses.map(course => course.id));
    if (ids.some(id => !eligible.has(id))) {
      throw fail(400, 'Only published course offerings in this examination period\'s academic term can be exempt. Reload the courses and review your selection.');
    }
    period.excludedCourses = ids;
    await period.save({ session });
    return { ...await periodCourses(period, courses, session), message: 'Course exemptions saved.' };
  });
}

function validateCourseCoverage(data, courseIds) {
  if (!Array.isArray(courseIds) || !courseIds.every(validId)) throw fail(400, 'Provide timetable course IDs as an array of valid course IDs.');
  const counts = new Map();
  courseIds.map(idOf).forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
  const eligible = new Set(data.courses.map(course => course.id));
  const excluded = new Set(data.courses.filter(course => course.exempt).map(course => course.id));
  const missingCourseIds = data.requiredCourseIds.filter(id => !counts.has(id));
  const duplicateCourseIds = [...counts].filter(([, count]) => count > 1).map(([id]) => id);
  const exemptCourseIds = [...counts.keys()].filter(id => excluded.has(id));
  const unexpectedCourseIds = [...counts.keys()].filter(id => !eligible.has(id));
  const unavailableExclusionIds = data.unavailableExclusions.map(course => course.id);
  return {
    valid: ![missingCourseIds, duplicateCourseIds, exemptCourseIds, unexpectedCourseIds, unavailableExclusionIds].some(ids => ids.length),
    requiredCourseIds: data.requiredCourseIds,
    missingCourseIds, duplicateCourseIds, exemptCourseIds, unexpectedCourseIds, unavailableExclusionIds
  };
}

async function checkPeriodCourseCoverage(periodId, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'courseIds')) {
    throw fail(400, 'Provide the timetable course IDs.');
  }
  return validateCourseCoverage(await getPeriodCourses(periodId), body.courseIds);
}

module.exports = { getPeriodCourses, getPeriodCourseSources, saveExclusions, checkPeriodCourseCoverage, validateCourseCoverage };
