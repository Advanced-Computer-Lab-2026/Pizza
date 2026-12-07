const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const Course = require('../models/Course');
const SchedulingPreference = require('../models/SchedulingPreference');
const QualityCriteria = require('../models/QualityCriteria');
const ScheduleAssessment = require('../models/ScheduleAssessment');
const transaction = require('./transactions');
const { collectValidation } = require('./advisingDraftSchedule');
const { resolveCalendar, reviewStatuses } = require('./scheduleView');
const { scoreSchedule } = require('./qualityScoring');
const { OfferingError } = require('./courseOfferings');
const id = value => String(value?._id || value || '');
const fields = [['lectureSlotId', 'Lecture', 'lectureHours'], ['tutorialSlotId', 'Tutorial', 'tutorialHours'], ['labSlotId', 'Lab', 'labHours']];
const fail = (message, status = 409) => { throw new OfferingError(message, status); };
const major = value => ({ 'computer science': 'cs', csen: 'cs' }[String(value || '').trim().toLowerCase()] || String(value || '').trim().toLowerCase());

function scheduleRevisionFor(source, inputSnapshot) {
  return createHash('sha256').update(JSON.stringify({ source: id(source), version: source.version,
    updatedAt: source.updatedAt, status: source.status, major: source.major, semester: source.semester,
    groupNumber: source.groupNumber, events: inputSnapshot.events, courses: inputSnapshot.courses,
    bachelorSeason: inputSnapshot.bachelorSeason })).digest('hex');
}

function validateRequest(sourceType, sourceId, actor, body) {
  if (!['Advisor', 'Coordinator'].includes(actor.role) || (sourceType === 'NormalTemplate' && actor.role !== 'Coordinator')) fail('You do not have permission to assess this schedule.', 403);
  if (typeof sourceId !== 'string' || !mongoose.isObjectIdOrHexString(sourceId)) fail('Select a valid saved schedule.', 400);
  const field = sourceType === 'AdvisingDraft' ? 'expectedVersion' : 'expectedUpdatedAt';
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== field) || !Object.hasOwn(body, field)) fail('Send only the saved schedule revision.', 400);
  if (field === 'expectedVersion' && (!Number.isSafeInteger(body[field]) || body[field] < 1)) fail('A valid saved draft version is required.', 400);
  if (field === 'expectedUpdatedAt' && (typeof body[field] !== 'string' || !Number.isFinite(Date.parse(body[field])))) fail('Reload the saved template before assessing it.', 400);
}

async function generateAssessment(sourceType, sourceId, actor, body) {
  validateRequest(sourceType, sourceId, actor, body);
  await ScheduleAssessment.init();
  // Snapshot reads bind all scores to the same saved schedule, policy and preferences.
  // Only the assessment is written: no term locks, seat reservations or assignments.
  return transaction(session => generateAssessmentInSession(sourceType, sourceId, actor, body, session));
}

// Review reassessments share the caller's transaction so a failed review
// transition rolls back the newly generated assessment as well.
async function generateAssessmentInSession(sourceType, sourceId, actor, body, session, { allowProcessed = false, persist = true } = {}) {
    validateRequest(sourceType, sourceId, actor, body);
    const source = await (sourceType === 'AdvisingDraft' ? Schedule : ScheduleTemplate).findById(sourceId).session(session).lean();
    if (!source) fail('Saved schedule not found.', 404);
    let student;
    if (sourceType === 'AdvisingDraft') {
      student = await StudentProfile.findById(source.student).session(session).lean();
      if (student?.studentType !== 'Advising' || source.scheduleType !== 'Advising') fail('Advising draft not found.', 404);
      if (actor.role === 'Advisor' && id(student.assignedAdvisor) !== id(actor)) fail('Only the assigned Advisor or a Coordinator may assess this advising draft.', 403);
      if (!['Draft', 'Reopened', ...reviewStatuses, ...(allowProcessed ? ['Processed'] : [])].includes(source.status)) fail('Only completed advising drafts can be assessed.');
      if (source.version !== body.expectedVersion) fail('The draft changed. Reload the saved draft before assessing it.');
    } else {
      if (!['Draft', 'Published'].includes(source.status)) fail('Only completed normal-student templates can be assessed.');
      if (!source.updatedAt || new Date(source.updatedAt).getTime() !== Date.parse(body.expectedUpdatedAt)) fail('The template changed. Reload the saved template before assessing it.');
    }
    const term = await AcademicTerm.findById(source.term).session(session).lean();
    if (!term) fail('Academic term not found.', 404);
    const policyDocument = await QualityCriteria.findOne({ term: source.term }).session(session).lean();
    const policy = policyDocument?.versions?.find(version => version.version === policyDocument.version);
    if (!policy?.publishedAt) fail('Publish a schedule quality policy for this academic term before generating assessments.');
    if (!source.courses?.length) fail('Complete and save the timetable before generating a quality assessment.');
    const offerings = await CourseOffering.find({ _id: { $in: source.courses.map(entry => entry.offering) } }).session(session).lean();
    const courses = await Course.find({ _id: { $in: source.courses.map(entry => entry.course) } }).session(session).lean();
    const courseMap = new Map(courses.map(course => [id(course), course]));
    const offeringMap = new Map(offerings.map(offering => [id(offering), offering]));
    const populated = { ...source, courses: source.courses.map(entry => ({ ...entry, course: courseMap.get(id(entry.course)), offering: offeringMap.get(id(entry.offering)) })) };
    const calendar = resolveCalendar(populated);
    const issues = [...calendar.issues];
    for (const entry of populated.courses) for (const [field, type, hours] of fields) {
      if (entry.course?.components?.[hours] > 0 && !entry[field]) issues.push(`${entry.course.courseCode}: select the required ${type.toLowerCase()} group.`);
    }
    if (sourceType === 'NormalTemplate') for (const entry of populated.courses) {
      if (!entry.offering?.eligibleGroups?.some(group => major(group.major) === major(source.major) && group.semester === source.semester)) {
        issues.push('A selected offering is no longer eligible for this template major and semester.');
      }
    }
    if (sourceType === 'AdvisingDraft' && !issues.length) {
      const result = await collectValidation({ student, term, schedule: source, session, availableOfferings: offerings,
        bachelorSeason: source.bachelorSeason,
        courses: source.courses.map(entry => ({ course: id(entry.course), offering: id(entry.offering),
          ...Object.fromEntries(fields.map(([field]) => [field, entry[field]])) })) });
      issues.push(...result.issues);
    }
    if (issues.length) throw Object.assign(new OfferingError('Complete the saved schedule and resolve validation issues before assessing it.', 409), { issues: [...new Set(issues)] });
    const preferencesDocument = student ? await SchedulingPreference.findOne({ student: student._id, term: source.term }).session(session).lean() : null;
    const preferences = (preferencesDocument?.preferences || []).map(({ type, day, startTime, endTime, groupNumber, priority }) => ({ type, day, startTime, endTime, groupNumber, priority }));
    const inputSnapshot = { events: calendar.events, preferences,
      preferencesUpdatedAt: preferencesDocument?.updatedAt || preferencesDocument?.lastUpdatedAt || null,
      bachelorSeason: source.bachelorSeason || null,
      courses: source.courses.map(entry => ({ course: id(entry.course), offering: id(entry.offering),
        ...Object.fromEntries(fields.map(([field]) => [field, entry[field] || null])) })) };
    const scheduleRevision = scheduleRevisionFor(source, inputSnapshot);
    const result = scoreSchedule(calendar.events, preferences, policy);
    const record = {
      sourceType, ...(student ? { schedule: source._id, student: student._id, scheduleVersion: source.version } : { template: source._id }),
      term: source.term, scheduleRevision, sourceUpdatedAt: source.updatedAt,
      policy: policyDocument._id, policyVersion: policy.version, generatedBy: actor._id,
      inputSnapshot, ...result
    };
    // Certification reuses all current hard-rule and scoring checks without
    // creating another assessment or modifying the submitted evidence.
    if (!persist) return { assessment: record, threshold: policy.threshold };
    const [assessment] = await ScheduleAssessment.create([record], { session });
    return { assessment: assessment.toObject(), message: 'Schedule quality assessment generated and saved.' };
}

module.exports = { generateAssessment, generateAssessmentInSession, scheduleRevisionFor };
