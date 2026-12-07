const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const ScheduleAssessment = require('../models/ScheduleAssessment');
const SchedulingPreference = require('../models/SchedulingPreference');
const QualityCriteria = require('../models/QualityCriteria');
const { getCurrentTerm } = require('../utils/currentTerm');
const { populateForView, resolveCalendar, studentCanView } = require('./scheduleView');
const transaction = require('./transactions');
const { OfferingError } = require('./courseOfferings');
const { certificationForSource, notCertified, invalidated } = require('./currentCertification');

const id = value => String(value?._id || value || '');
const fail = (message, status = 400) => { throw new OfferingError(message, status); };
const ordered = rows => rows.map(row => JSON.stringify(row)).sort();
const courses = rows => ordered(rows.map(entry => [id(entry.course), id(entry.offering),
  entry.lectureSlotId || null, entry.tutorialSlotId || null, entry.labSlotId || null]));
const meetings = rows => ordered(rows.map(event => [event.id, event.type, event.groupNumber,
  event.day, event.startTime, event.endTime, event.room]));
const preferences = rows => ordered(rows.map(item => [item.type, item.day, item.startTime, item.endTime, item.groupNumber]));
const equal = (first, second) => JSON.stringify(first) === JSON.stringify(second);

function matchesAssessmentInputs(assessment, schedule, calendar, currentPreferences) {
  const snapshot = assessment.inputSnapshot;
  if (!snapshot || !Array.isArray(snapshot.courses) || !Array.isArray(snapshot.events) || !Array.isArray(snapshot.preferences)) return false;
  if ([snapshot.courses, snapshot.events, snapshot.preferences, currentPreferences].some(rows => rows.some(row => !row || typeof row !== 'object'))) return false;
  // Publication, processing and swap-status transitions change versions without
  // necessarily changing teaching inputs. Match the recorded inputs explicitly;
  // never relabel the recorded source revision as the student's later version.
  return equal(courses(snapshot.courses), courses(schedule.courses)) &&
    equal(meetings(snapshot.events), meetings(calendar.events)) &&
    equal(preferences(snapshot.preferences), preferences(currentPreferences)) &&
    (snapshot.bachelorSeason || null) === (schedule.bachelorSeason || null);
}

function studentAssessment(record) {
  // No staff identity, raw preferences, input evidence or other student's data.
  return {
    _id: id(record), sourceType: record.sourceType, scheduleRevision: record.scheduleRevision,
    scheduleVersion: record.scheduleVersion, sourceUpdatedAt: record.sourceUpdatedAt,
    policyVersion: record.policyVersion, createdAt: record.createdAt, overallScore: record.overallScore,
    metrics: record.metrics.filter(metric => metric.applicable && Number.isFinite(metric.score)).map(metric => ({
      key: metric.key, label: metric.label, applicable: metric.applicable, score: metric.score,
      weight: metric.weight, normalizedWeight: metric.normalizedWeight, target: metric.target, explanation: metric.explanation
    })),
    issues: record.issues,
    excludedMetrics: record.metrics.filter(metric => !metric.applicable || !Number.isFinite(metric.score))
      .map(metric => ({ key: metric.key, label: metric.label, explanation: metric.explanation }))
  };
}

function validateQuery(query) {
  if (Object.keys(query).some(key => !['expectedVersion', 'expectedUpdatedAt'].includes(key))) fail('Only your own current schedule quality can be requested.');
  if (query.expectedVersion !== undefined && (typeof query.expectedVersion !== 'string' || !/^[1-9]\d{0,15}$/.test(query.expectedVersion) || !Number.isSafeInteger(Number(query.expectedVersion)))) fail('A valid schedule version is required.');
  if (query.expectedUpdatedAt !== undefined && (typeof query.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(query.expectedUpdatedAt)))) fail('A valid schedule update time is required.');
}

async function ownScheduleQuality(user, query = {}) {
  if (user.role !== 'Student') fail('Only students may view their own schedule quality.', 403);
  validateQuery(query);
  return transaction(async session => {
    const student = await StudentProfile.findOne({ user: user._id }).session(session).lean();
    if (!student || !['Normal', 'Advising'].includes(student.studentType)) fail('Your student profile is unavailable.', 403);
    const response = { assessment: null, certification: notCertified() };
    const term = await getCurrentTerm(session);
    if (!term) return { ...response, state: 'Unavailable', message: 'No current academic term is available.' };
    const schedule = await populateForView(Schedule.findOne({ student: student._id, term: term._id }).session(session)).lean();
    if (!schedule) return { ...response, state: 'Unavailable', message: 'Your final schedule is not available yet.' };
    const calendar = resolveCalendar(schedule);
    if (!studentCanView(student, schedule, calendar) || (student.studentType === 'Advising' && schedule.status !== 'Processed')) {
      return { ...response, state: 'Unavailable', message: 'Quality assessments are available only for your published or processed schedule.' };
    }
    if ((query.expectedVersion !== undefined && Number(query.expectedVersion) !== schedule.version) ||
        (query.expectedUpdatedAt !== undefined && Date.parse(query.expectedUpdatedAt) !== new Date(schedule.updatedAt).getTime())) {
      fail('Your schedule changed. Refresh your schedule before viewing its quality assessment.', 409);
    }
    const context = { term: { termCode: term.termCode, year: term.year, season: term.season },
      schedule: { version: schedule.version, updatedAt: schedule.updatedAt, status: schedule.status } };
    if (student.studentType === 'Advising' || schedule.scheduleTemplate) {
      const result = await certificationForSource(student.studentType === 'Advising' ? 'AdvisingDraft' : 'NormalTemplate',
        student.studentType === 'Advising' ? schedule._id : schedule.scheduleTemplate, term._id, session);
      response.certification = result.certification;
      // A normal student's swap or individual change cannot inherit a template's
      // certification merely because the old template reference is retained.
      if (result.assessment && (calendar.issues.length || !matchesAssessmentInputs(result.assessment, schedule, calendar,
        student.studentType === 'Advising' ? result.assessment.inputSnapshot.preferences : []))) {
        response.certification = invalidated();
      }
    }
    if (calendar.issues.length || !calendar.events.length) return { ...response, ...context, state: 'Unavailable', message: 'The current timetable details cannot be verified for a quality assessment.' };
    const policy = await QualityCriteria.findOne({ term: term._id }).session(session).lean();
    const published = policy?.versions?.find(version => version.version === policy.version && version.publishedAt);
    if (!published) return { ...response, ...context, state: 'Unavailable', message: 'No published quality policy is available for your academic term.' };
    const currentPreferences = student.studentType === 'Advising'
      ? (await SchedulingPreference.findOne({ student: student._id, term: term._id }).session(session).lean())?.preferences || [] : [];
    const scope = student.studentType === 'Advising'
      ? { sourceType: 'AdvisingDraft', schedule: schedule._id, student: student._id, term: term._id }
      : { sourceType: 'NormalTemplate', template: schedule.scheduleTemplate, term: term._id };
    if (student.studentType === 'Normal' && !schedule.scheduleTemplate) return { ...response, ...context, state: 'NotAssessed', message: 'No assessed template is associated with your assigned schedule.' };
    const cursor = ScheduleAssessment.find(scope).select('_id sourceType scheduleRevision scheduleVersion sourceUpdatedAt policy policyVersion createdAt overallScore metrics issues inputSnapshot')
      .session(session).sort({ createdAt: -1, _id: -1 }).lean().cursor();
    let historical = null, current = null;
    try {
      for await (const record of cursor) {
        const recordedPolicy = id(record.policy) === id(policy) && policy.versions.some(version => version.version === record.policyVersion && version.publishedAt);
        if (!recordedPolicy || !matchesAssessmentInputs(record, schedule, calendar, currentPreferences)) continue;
        if (record.policyVersion === published.version) { current = record; break; }
        historical ??= record;
      }
    } finally { await cursor.close(); }
    const assessment = current || historical;
    if (!assessment) return { ...response, ...context, state: 'NotAssessed', publishedPolicyVersion: published.version,
      message: 'No quality assessment has been recorded for your current final timetable and preferences.' };
    return { ...response, ...context, state: current ? 'Current' : 'HistoricalPolicy', publishedPolicyVersion: published.version,
      message: current ? 'The recorded assessment matches your final timetable and the current published quality policy.'
        : 'This assessment matches your timetable but uses an earlier published policy. A new assessment is needed for the current policy.',
      assessment: studentAssessment(assessment) };
  });
}

module.exports = { ownScheduleQuality, matchesAssessmentInputs };
