const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const ScheduleAssessment = require('../models/ScheduleAssessment');
const SchedulingPreference = require('../models/SchedulingPreference');
const QualityCriteria = require('../models/QualityCriteria');
const transaction = require('./transactions');
const { OfferingError } = require('./courseOfferings');
const { resolveCalendar, reviewStatuses } = require('./scheduleView');
const { validatePolicy } = require('./qualityPolicy');
const { matchesAssessmentInputs } = require('./studentScheduleQuality');
const { scheduleRevisionFor } = require('./scheduleQualityAssessment');

const id = value => String(value?._id || value || '');
const fail = (message, status = 400) => { throw new OfferingError(message, status); };
const pageSize = 20;
const openStatuses = ['Draft', 'Reopened', ...reviewStatuses];
const round = value => Math.round(value * 100) / 100;

function currentAssessmentMatches(sourceType, source, calendar, record, preferences) {
  if (!matchesAssessmentInputs(record, source, calendar, preferences)) return false;
  const snapshot = { events: calendar.events, courses: source.courses.map(entry => ({
    course: id(entry.course), offering: id(entry.offering), lectureSlotId: entry.lectureSlotId || null,
    tutorialSlotId: entry.tutorialSlotId || null, labSlotId: entry.labSlotId || null
  })), bachelorSeason: source.bachelorSeason || null };
  if (record.scheduleRevision === scheduleRevisionFor(source, snapshot) &&
      (sourceType === 'NormalTemplate' || record.scheduleVersion === source.version) &&
      new Date(record.sourceUpdatedAt).getTime() === new Date(source.updatedAt).getTime()) return true;
  // Open sources require the exact revision. Processing/publication may change
  // version/status/time without changing teaching inputs. Verify the original hash
  // against current metadata and inputs, retaining both revision labels in output.
  if (sourceType === 'AdvisingDraft' && source.status !== 'Processed') return false;
  if (sourceType === 'NormalTemplate' && source.status !== 'Published') return false;
  if (!record.sourceUpdatedAt || !source.updatedAt || !Number.isFinite(new Date(record.sourceUpdatedAt).getTime()) ||
      new Date(record.sourceUpdatedAt) > new Date(source.updatedAt)) return false;
  if (sourceType === 'AdvisingDraft' && (!Number.isSafeInteger(record.scheduleVersion) ||
      record.scheduleVersion < 1 || record.scheduleVersion > source.version)) return false;
  const statuses = sourceType === 'AdvisingDraft' ? [...openStatuses, 'Processed'] : ['Draft', 'Published'];
  return statuses.some(status => record.scheduleRevision === scheduleRevisionFor({ ...source, status,
    version: sourceType === 'AdvisingDraft' ? record.scheduleVersion : source.version,
    updatedAt: new Date(record.sourceUpdatedAt) }, snapshot));
}

function majorOf(value) {
  const label = String(value || '').trim().replace(/\s+/g, ' ');
  const key = label.toLowerCase();
  return ['cs', 'csen', 'computer science'].includes(key) ? { key: 'cs', label: 'CS' } : { key, label: label || null };
}

function summary(entries, threshold) {
  const scores = entries.filter(entry => entry.assessment).map(entry => entry.assessment.overallScore);
  return { sourceCount: entries.length, assessedCount: scores.length, unassessedCount: entries.length - scores.length,
    lowCount: scores.filter(score => score < threshold).length,
    averageScore: scores.length ? round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null };
}

function grouped(entries, threshold, by) {
  const groups = new Map();
  for (const entry of entries) {
    const advisorKey = entry.advisor.id || entry.advisor.kind;
    const key = by === 'major' ? entry.majorKey : by === 'advisor' ? advisorKey : `${entry.majorKey}\u0000${advisorKey}`;
    if (!groups.has(key)) groups.set(key, { key, major: by === 'advisor' ? null : entry.major,
      advisor: by === 'major' ? null : entry.advisor, entries: [] });
    groups.get(key).entries.push(entry);
  }
  return [...groups.values()].map(({ entries, ...group }) => ({ ...group, ...summary(entries, threshold) }))
    .sort((a, b) => (a.major || '').localeCompare(b.major || '') ||
      (a.advisor?.fullName || a.advisor?.kind || '').localeCompare(b.advisor?.fullName || b.advisor?.kind || '') || a.key.localeCompare(b.key));
}

async function aggregateScheduleQuality(user, query = {}) {
  if (user.role !== 'Coordinator') fail('Only Coordinators may view aggregate schedule quality.', 403);
  if (Object.keys(query).some(key => !['term', 'page'].includes(key))) fail('Unsupported aggregate quality filter.');
  if (typeof query.term !== 'string' || !mongoose.isObjectIdOrHexString(query.term)) fail('Select a valid academic term.');
  const pageValue = query.page ?? '1';
  if (typeof pageValue !== 'string' || !/^[1-9]\d{0,5}$/.test(pageValue) || Number(pageValue) > 100000) fail('Select a valid low-scoring schedules page.');
  const page = Number(pageValue);
  return transaction(async session => {
    const term = await AcademicTerm.findById(query.term).session(session).lean();
    if (!term) fail('Academic term not found.', 404);
    const policy = await QualityCriteria.findOne({ term: term._id }).session(session).lean();
    const published = policy?.versions?.find(version => version.version === policy.version && version.publishedAt);
    if (!published) fail('Publish a quality policy for this academic term before viewing aggregate results.', 409);
    validatePolicy({ weights: published.weights, targets: published.targets, threshold: published.threshold, expectedVersion: published.version });
    const populations = [
      { path: 'courses.course', select: 'courseCode title credits components', ordered: true },
      { path: 'courses.offering', select: 'course term isPublished slots', ordered: true }
    ];
    // Read sequentially on the shared transaction session.
    const schedules = await Schedule.find({ term: term._id, scheduleType: 'Advising', status: { $in: [...openStatuses, 'Processed'] } })
      .session(session).populate([...populations, { path: 'student', select: 'studentId studentType major assignedAdvisor', ordered: true,
        populate: { path: 'assignedAdvisor', select: 'fullName', ordered: true } }]).sort({ _id: 1 }).lean();
    const templates = await ScheduleTemplate.find({ term: term._id, status: { $in: ['Draft', 'Published'] } })
      .session(session).populate(populations).sort({ _id: 1 }).lean();
    const preferences = schedules.length ? await SchedulingPreference.find({ term: term._id,
      student: { $in: schedules.filter(source => source.student?.studentType === 'Advising').map(source => source.student._id) } })
      .session(session).select('student preferences').lean() : [];
    const preferencesByStudent = new Map(preferences.map(row => [id(row.student), row.preferences || []]));
    const sources = new Map();
    let excludedSourceCount = 0;
    for (const [sourceType, rows] of [['AdvisingDraft', schedules], ['NormalTemplate', templates]]) for (const source of rows) {
      if (sourceType === 'AdvisingDraft' && source.student?.studentType !== 'Advising') { excludedSourceCount++; continue; }
      const major = majorOf(sourceType === 'AdvisingDraft' ? source.student.major : source.major);
      const advisor = sourceType === 'NormalTemplate' ? { id: null, fullName: null, kind: 'NotApplicable' }
        : source.student.assignedAdvisor ? { id: id(source.student.assignedAdvisor), fullName: source.student.assignedAdvisor.fullName || null, kind: 'Advisor' }
          : { id: null, fullName: null, kind: 'Unassigned' };
      const calendar = resolveCalendar(source);
      const missingRequiredComponent = (source.courses || []).some(entry => [
        ['lectureSlotId', 'lectureHours'], ['tutorialSlotId', 'tutorialHours'], ['labSlotId', 'labHours']
      ].some(([field, hours]) => entry.course?.components?.[hours] > 0 && !entry[field]));
      sources.set(`${sourceType}:${id(source)}`, { source, sourceType, calendar,
        verifiable: !calendar.issues.length && calendar.events.length > 0 && !missingRequiredComponent,
        preferences: sourceType === 'AdvisingDraft' ? preferencesByStudent.get(id(source.student)) || [] : [],
        majorKey: major.key, major: major.label, advisor, assessment: null });
    }
    if (sources.size) {
      const cursor = ScheduleAssessment.find({ term: term._id, policy: policy._id, policyVersion: published.version, $or: [
        { sourceType: 'AdvisingDraft', schedule: { $in: schedules.map(source => source._id) } },
        { sourceType: 'NormalTemplate', template: { $in: templates.map(source => source._id) } }
      ] }).session(session).select('_id sourceType schedule template student policy policyVersion scheduleRevision scheduleVersion sourceUpdatedAt createdAt overallScore issues inputSnapshot')
        .sort({ createdAt: -1, _id: -1 }).lean().cursor();
      try {
        for await (const record of cursor) {
          const entry = sources.get(`${record.sourceType}:${id(record.sourceType === 'AdvisingDraft' ? record.schedule : record.template)}`);
          if (!entry || entry.assessment || !entry.verifiable || !Number.isFinite(record.overallScore) || record.overallScore < 0 || record.overallScore > 100) continue;
          if (record.sourceType === 'AdvisingDraft' && id(record.student) !== id(entry.source.student)) continue;
          if (currentAssessmentMatches(entry.sourceType, entry.source, entry.calendar, record, entry.preferences)) entry.assessment = record;
        }
      } finally { await cursor.close(); }
    }
    const entries = [...sources.values()];
    const low = entries.filter(entry => entry.assessment && entry.assessment.overallScore < published.threshold)
      .sort((a, b) => a.assessment.overallScore - b.assessment.overallScore || a.sourceType.localeCompare(b.sourceType) || id(a.source).localeCompare(id(b.source)));
    return { term: { id: id(term), termCode: term.termCode, year: term.year, season: term.season },
      policy: { version: published.version, threshold: published.threshold, publishedAt: published.publishedAt },
      summary: { ...summary(entries, published.threshold), excludedSourceCount },
      groups: { major: grouped(entries, published.threshold, 'major'), advisor: grouped(entries, published.threshold, 'advisor'),
        majorAdvisor: grouped(entries, published.threshold, 'majorAdvisor') },
      lowScoring: low.slice((page - 1) * pageSize, page * pageSize).map(entry => ({
        sourceType: entry.sourceType, sourceId: id(entry.source), major: entry.major, advisor: entry.advisor,
        studentId: entry.sourceType === 'AdvisingDraft' ? entry.source.student.studentId : null,
        semester: entry.sourceType === 'NormalTemplate' ? entry.source.semester : null, groupNumber: entry.source.groupNumber,
        currentVersion: entry.source.version, currentUpdatedAt: entry.source.updatedAt,
        assessment: { id: id(entry.assessment), score: entry.assessment.overallScore, policyVersion: entry.assessment.policyVersion,
          scheduleRevision: entry.assessment.scheduleRevision, scheduleVersion: entry.assessment.scheduleVersion,
          sourceUpdatedAt: entry.assessment.sourceUpdatedAt, assessedAt: entry.assessment.createdAt, issueCount: entry.assessment.issues?.length || 0 }
      })), page, hasMore: low.length > page * pageSize, generatedAt: new Date() };
  });
}

module.exports = { aggregateScheduleQuality, currentAssessmentMatches };
