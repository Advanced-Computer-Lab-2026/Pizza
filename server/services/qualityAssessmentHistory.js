const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const StudentProfile = require('../models/StudentProfile');
const ScheduleAssessment = require('../models/ScheduleAssessment');
const { OfferingError } = require('./courseOfferings');

const id = value => String(value?._id || value || '');
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const fail = (message, status = 400) => { throw new OfferingError(message, status); };
const summaryFields = '_id sourceType schedule template student term scheduleRevision scheduleVersion sourceUpdatedAt policy policyVersion generatedBy overallScore createdAt';
const detailFields = summaryFields + ' metrics issues';
const pageSize = 20;

async function authorizedScope(sourceType, sourceId, actor) {
  if (!['Advisor', 'Coordinator'].includes(actor.role) || (sourceType === 'NormalTemplate' && actor.role !== 'Coordinator')) {
    fail('You do not have permission to inspect these assessments.', 403);
  }
  if (!validId(sourceId)) fail('Select a valid saved schedule.');
  const source = await (sourceType === 'AdvisingDraft' ? Schedule : ScheduleTemplate).findById(sourceId).select('_id term student scheduleType').lean();
  if (!source) fail('Saved schedule not found.', 404);
  const filter = { sourceType, term: source.term };
  if (sourceType === 'AdvisingDraft') {
    const student = await StudentProfile.findById(source.student).select('_id studentType assignedAdvisor').lean();
    if (student?.studentType !== 'Advising' || source.scheduleType !== 'Advising') fail('Advising schedule not found.', 404);
    if (actor.role === 'Advisor' && id(student.assignedAdvisor) !== id(actor)) {
      fail('Only the assigned Advisor or a Coordinator may inspect this advising schedule’s assessments.', 403);
    }
    filter.schedule = source._id;
    filter.student = student._id;
  } else filter.template = source._id;
  // History remains readable after processing or subsequent edits. Completion rules
  // govern generation in REQ169, not inspection of immutable recorded results.
  return filter;
}

function onlyQuery(query, keys) {
  if (Object.keys(query).some(key => !keys.includes(key))) fail('Unsupported assessment query.');
}

async function listAssessments(sourceType, sourceId, actor, query = {}) {
  onlyQuery(query, ['page']);
  const value = query.page ?? '1';
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value) || Number(value) > 100000) fail('Select a valid assessment history page.');
  const page = Number(value);
  const filter = await authorizedScope(sourceType, sourceId, actor);
  const records = await ScheduleAssessment.find(filter).select(summaryFields).sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * pageSize).limit(pageSize + 1).lean();
  return { assessments: records.slice(0, pageSize), page, hasMore: records.length > pageSize };
}

async function inspectAssessment(sourceType, sourceId, assessmentId, actor, query = {}) {
  onlyQuery(query, []);
  if (!validId(assessmentId)) fail('Select a valid assessment.');
  const filter = await authorizedScope(sourceType, sourceId, actor);
  const assessment = await ScheduleAssessment.findOne({ ...filter, _id: assessmentId }).select(detailFields).lean();
  if (!assessment) fail('Assessment not found for this schedule and academic term.', 404);
  return { assessment };
}

function scoreChange(before, after) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return { delta: null, direction: 'Unavailable' };
  const delta = Math.round((after - before) * 100) / 100;
  return { delta: delta === 0 ? 0 : delta, direction: delta > 0 ? 'Improved' : delta < 0 ? 'Decreased' : 'Unchanged' };
}

function comparisonOf(before, after) {
  const beforeMetrics = new Map(before.metrics.map(metric => [metric.key, metric]));
  const afterMetrics = new Map(after.metrics.map(metric => [metric.key, metric]));
  const keys = [...new Set([...beforeMetrics.keys(), ...afterMetrics.keys()])];
  const policyChanged = id(before.policy) !== id(after.policy) || before.policyVersion !== after.policyVersion;
  const sameRevision = before.scheduleRevision === after.scheduleRevision;
  const warnings = [];
  if (policyChanged) warnings.push('Policy versions differ. Score changes may reflect different policy settings as well as schedule edits.');
  if (sameRevision) warnings.push('These assessments describe the same recorded schedule revision. Score differences do not establish an improvement from a schedule edit.');
  const metrics = keys.map(key => {
    const first = beforeMetrics.get(key), second = afterMetrics.get(key);
    const beforeScore = first?.applicable && Number.isFinite(first.score) ? first.score : null;
    const afterScore = second?.applicable && Number.isFinite(second.score) ? second.score : null;
    const settingsChanged = Boolean(first && second && (first.weight !== second.weight || first.target !== second.target || first.normalizedWeight !== second.normalizedWeight));
    return { key, label: second?.label || first.label, beforeScore, afterScore,
      ...scoreChange(beforeScore, afterScore), settingsChanged };
  });
  const beforeIssues = new Set(before.issues), afterIssues = new Set(after.issues);
  return { before, after, overall: { beforeScore: before.overallScore, afterScore: after.overallScore,
    ...scoreChange(before.overallScore, after.overallScore) }, metrics, policyChanged, sameRevision, warnings,
    concerns: { beforeOnly: [...beforeIssues].filter(issue => !afterIssues.has(issue)),
      afterOnly: [...afterIssues].filter(issue => !beforeIssues.has(issue)),
      shared: [...beforeIssues].filter(issue => afterIssues.has(issue)) } };
}

async function compareAssessments(sourceType, sourceId, actor, query = {}) {
  onlyQuery(query, ['before', 'after']);
  if (!validId(query.before) || !validId(query.after) || query.before.toLowerCase() === query.after.toLowerCase()) {
    fail('Select two different assessments to compare.');
  }
  const filter = await authorizedScope(sourceType, sourceId, actor);
  const records = await ScheduleAssessment.find({ ...filter, _id: { $in: [query.before, query.after] } }).select(detailFields).lean();
  const before = records.find(record => id(record) === query.before.toLowerCase());
  const after = records.find(record => id(record) === query.after.toLowerCase());
  if (!before || !after) fail('Both assessments must belong to this schedule and academic term.', 404);
  if (new Date(before.createdAt).getTime() > new Date(after.createdAt).getTime()) {
    fail('The before assessment must have been recorded no later than the after assessment.');
  }
  return { comparison: comparisonOf(before, after) };
}

module.exports = { listAssessments, inspectAssessment, compareAssessments, comparisonOf };
