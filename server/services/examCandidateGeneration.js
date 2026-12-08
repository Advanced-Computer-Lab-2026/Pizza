const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const ExamSchedule = require('../models/ExamSchedule');
const preparation = require('./examPreparation');
const { priorityContext } = require('./examSchedulingPriorities');
const engine = require('./examTimetableEngine');
const { calculateCandidateMetrics, METRIC_DEFINITIONS, TIME_ZONE } = require('./examCandidateMetrics');
const recommendationModel = require('./ollamaExamRecommendation');
const { eligibleIds, validateRecommendation, publicationStatus, nonAiSelection } = require('./examRecommendationRules');
const { FIELDS, MODEL, validateChoices } = require('./examPriorityRules');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const inFlight = new Set();
const fail = (status, message) => Object.assign(new Error(message), { status });

function fingerprint(data) {
  return createHash('sha256').update(JSON.stringify({ configuration: data.configuration, version: data.period.version,
    courses: data.courses, priorities: data.prioritySettings,
    registrations: [...new Set(data.registrations.map(row => row.studentId + ':' + row.courseId))].sort() })).digest('hex');
}

function candidateSummary(doc, data) {
  const candidate = doc.toObject ? doc.toObject() : doc;
  let calculated;
  try { calculated = calculateCandidateMetrics(data, candidate.entries); }
  catch (error) {
    calculated = { metricsAvailable: false, metrics: null, metricsError: error.message,
      validation: { complete: false, zeroStudentClashes: false, validSlots: false },
      unresolvedClashes: [], unscheduledCourseIds: [], unscheduledCourses: [] };
  }
  const summary = { id: String(candidate._id), candidateId: candidate.candidateId, status: candidate.status, label: candidate.label,
    strategy: candidate.strategy, entries: (Array.isArray(candidate.entries) ? candidate.entries : [])
      .filter(entry => entry && typeof entry === 'object').map(entry => ({ courseId: String(entry.courseId || ''),
      courseCode: entry.courseCode, title: entry.title, date: entry.date, startTime: entry.startTime, endTime: entry.endTime,
      duration: entry.duration, location: entry.location })),
    ...calculated, weights: candidate.weights,
    localMoves: candidate.localMoves, searchLimitReached: candidate.searchLimitReached };
  return { ...summary, publication: publicationStatus(summary) };
}

function candidatesFingerprint(candidates) {
  return createHash('sha256').update(JSON.stringify([...candidates].sort((a, b) => a.candidateId.localeCompare(b.candidateId))
    .map(candidate => ({ id: candidate.id, candidateId: candidate.candidateId, status: candidate.status,
      entries: candidate.entries, metrics: candidate.metrics, validation: candidate.validation })))).digest('hex');
}

function recommendationSummary(data, first, candidates) {
  const saved = data.recommendationSettings;
  if (!saved || !first || String(saved.generationId) !== String(first.generationId)) return null;
  const summary = { revision: saved.revision, candidateId: saved.candidateId, mode: saved.mode, model: saved.mode === 'AI' && saved.model === MODEL ? MODEL : null,
    createdAt: saved.createdAt, attempts: saved.attempts, isCurrent: false };
  const provenanceValid = saved.mode === 'AI' ? saved.model === MODEL && [1, 2].includes(saved.attempts)
    : ['Manual', 'Fallback'].includes(saved.mode) && saved.model === null && saved.attempts === 0;
  if (!provenanceValid || saved.rationaleVersion !== 1 || saved.sourceFingerprint !== fingerprint(data) ||
      saved.candidatesFingerprint !== candidatesFingerprint(candidates) || saved.generationRevision !== data.generationRevision) return summary;
  try {
    const validated = validateRecommendation({ candidateId: saved.candidateId, reasons: saved.reasonCodes, evidence: saved.evidence }, candidates);
    return { ...summary, ...validated, isCurrent: true,
      publication: candidates.find(candidate => candidate.candidateId === saved.candidateId).publication };
  } catch { return summary; }
}

function response(data, drafts) {
  const priorities = priorityContext(data), first = drafts[0];
  const candidates = drafts.map(draft => candidateSummary(draft, data)).sort((a, b) => Number(b.metricsAvailable) - Number(a.metricsAvailable) ||
    (a.metrics && b.metrics ? a.metrics.unscheduledCourses - b.metrics.unscheduledCourses || a.metrics.studentClashes - b.metrics.studentClashes : 0));
  const isCurrent = Boolean(first && first.sourceFingerprint === fingerprint(data));
  const selectable = isCurrent && priorities.isCurrent && data.courses.length > 0 && candidates.every(candidate => candidate.metricsAvailable) && eligibleIds(candidates).length > 0;
  return { periodVersion: data.period.version, priorityRevision: priorities.revision, generationRevision: data.generationRevision,
    recommendationRevision: data.recommendationSettings?.revision || 0,
    canRecommend: selectable, canSelectNonAi: selectable, nonAiSelectionIds: selectable ? eligibleIds(candidates) : [],
    priorityMode: priorities.settings?.mode || null, priorityModel: priorities.settings?.model || null,
    metricsInfo: { calculatedAt: data.retrievedAt || new Date().toISOString(), timeZone: TIME_ZONE, definitions: METRIC_DEFINITIONS },
    courseCount: data.courses.length, canGenerate: priorities.isCurrent && data.courses.length > 0,
    blockedReason: !data.courses.length ? 'No eligible examination courses are available.'
      : !priorities.settings ? 'Save scheduling priorities before generating candidate timetables.'
        : !priorities.isCurrent ? 'Period settings or registrations changed. Review and save scheduling priorities again.' : '',
    generation: first ? { id: String(first.generationId), revision: first.revision, createdAt: first.createdAt,
      isCurrent, priorities: first.priorities,
      availableSlots: first.availableSlots, method: first.method, notice: first.notice,
      recommendation: recommendationSummary(data, first, candidates), candidates } : null };
}

async function getCandidates(periodId) {
  return transaction(async session => {
    const data = await preparation.loadExamRegistrationData(periodId, session);
    const drafts = await ExamSchedule.find({ period: periodId, revision: data.generationRevision, status: 'Draft' }).session(session).lean();
    return response(data, drafts);
  }, { readConcern: { level: 'snapshot' } });
}

function assertRequest(data, body) {
  const allowed = ['expectedPeriodVersion', 'expectedPriorityRevision', 'expectedGenerationRevision'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key)) ||
      allowed.some(key => !Number.isSafeInteger(body[key]) || body[key] < 0)) {
    throw fail(400, 'Provide the saved period, priorities and candidate generation versions.');
  }
  if (body.expectedPeriodVersion !== data.period.version || body.expectedPriorityRevision !== (data.prioritySettings?.revision || 0) ||
      body.expectedGenerationRevision !== data.generationRevision) throw fail(409, 'The examination period, priorities or candidates changed. Reload candidates before generating again.');
  const context = response(data, []);
  if (!context.canGenerate) throw fail(409, context.blockedReason);
}

async function generate(periodId, body, actor) {
  if (typeof periodId !== 'string' || !mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  const key = periodId.toLowerCase();
  if (inFlight.has(key)) throw fail(409, 'Candidate generation is already running for this examination period.');
  inFlight.add(key);
  try {
    const data = await preparation.loadExamRegistrationData(periodId);
    assertRequest(data, body);
    const choices = validateChoices(Object.fromEntries(FIELDS.map(field => [field, data.prioritySettings[field]])));
    const result = engine.generateCandidates(data, choices);
    // No open transaction during the bounded optimization search. Recheck the
    // dataset under the shared term lock before atomically saving all drafts.
    return await transaction(async session => {
      await lockTerms([data.period.term.id], session);
      const current = await preparation.loadExamRegistrationData(periodId, session);
      assertRequest(current, body);
      if (fingerprint(current) !== fingerprint(data)) throw fail(409, 'Registrations changed during generation. Reload candidates and review priorities before trying again.');
      const revision = data.generationRevision + 1;
      const period = await ExamPeriod.findOneAndUpdate({ _id: periodId, __v: data.period.version,
        ...(data.generationRevision ? { examGenerationRevision: data.generationRevision }
          : { $or: [{ examGenerationRevision: 0 }, { examGenerationRevision: { $exists: false } }] }) },
      { $inc: { examGenerationRevision: 1 } }, { session, returnDocument: 'after', runValidators: true });
      if (!period) throw fail(409, 'The examination period or candidates changed. Reload candidates before generating again.');
      const generationId = new mongoose.Types.ObjectId();
      const priorities = { ...choices, revision: data.prioritySettings.revision, mode: data.prioritySettings.mode,
        model: data.prioritySettings.mode === 'AI' ? MODEL : null };
      const drafts = await ExamSchedule.create(result.candidates.map(candidate => ({ ...candidate, period: periodId, revision,
        generationId, sourceFingerprint: fingerprint(current), priorities, status: 'Draft', createdBy: actor._id,
        availableSlots: result.availableSlots, method: result.method, notice: result.notice })), { session, ordered: true });
      return { ...response({ ...current, generationRevision: revision }, drafts),
        message: data.prioritySettings.mode === 'AI' ? 'Candidate timetable drafts saved.' : 'Non-AI candidate timetable drafts saved.' };
    });
  } finally { inFlight.delete(key); }
}

async function recommendationSnapshot(periodId) {
  return transaction(async session => {
    const data = await preparation.loadExamRegistrationData(periodId, session);
    const drafts = await ExamSchedule.find({ period: periodId, revision: data.generationRevision, status: 'Draft' }).session(session).lean();
    return { data, drafts, context: response(data, drafts) };
  }, { readConcern: { level: 'snapshot' } });
}

function checkRecommendationVersions(context, body, mode = 'AI') {
  if (context.periodVersion !== body.expectedPeriodVersion || context.priorityRevision !== body.expectedPriorityRevision ||
      context.generationRevision !== body.expectedGenerationRevision || context.recommendationRevision !== body.expectedRecommendationRevision) {
    throw fail(409, 'The period, priorities, candidates or recommendation changed. Reload candidates before requesting a recommendation.');
  }
  if (!context.canSelectNonAi) throw fail(409, `Generate current candidates with validated metrics and saved priorities before saving ${mode === 'AI' ? 'an AI recommendation' : 'a non-AI selection'}.`);
}

async function persistSelection(periodId, body, actor, snapshot, result, mode) {
  return transaction(async session => {
    await lockTerms([snapshot.data.period.term.id], session);
    const data = await preparation.loadExamRegistrationData(periodId, session);
    const drafts = await ExamSchedule.find({ period: periodId, revision: data.generationRevision, status: 'Draft' }).session(session).lean();
    const context = response(data, drafts);
    checkRecommendationVersions(context, body, mode);
    if (fingerprint(data) !== fingerprint(snapshot.data) || candidatesFingerprint(context.generation.candidates) !== candidatesFingerprint(snapshot.context.generation.candidates)) {
      throw fail(409, 'Registrations or candidate entries changed during selection. Reload candidates and try again.');
    }
    const validated = validateRecommendation({ candidateId: result.candidateId, reasons: result.reasonCodes, evidence: result.evidence }, context.generation.candidates);
    const record = { revision: body.expectedRecommendationRevision + 1, generationRevision: data.generationRevision,
      generationId: context.generation.id, candidateId: validated.candidateId, mode, model: mode === 'AI' ? MODEL : null,
      reasonCodes: validated.reasonCodes, evidence: validated.evidence, sourceFingerprint: fingerprint(data),
      candidatesFingerprint: candidatesFingerprint(context.generation.candidates), rationaleVersion: 1,
      createdAt: new Date(), createdBy: actor._id, attempts: mode === 'AI' ? result.attempts : 0 };
    const period = await ExamPeriod.findOneAndUpdate({ _id: periodId, __v: body.expectedPeriodVersion, examGenerationRevision: body.expectedGenerationRevision,
      ...(body.expectedRecommendationRevision ? { 'examRecommendation.revision': body.expectedRecommendationRevision }
        : { $or: [{ examRecommendation: { $exists: false } }, { examRecommendation: null }] }) },
    { $set: { examRecommendation: record } }, { session, returnDocument: 'after', runValidators: true });
    if (!period) throw fail(409, 'The period or saved selection changed. Reload candidates before saving another selection.');
    return { ...response({ ...data, recommendationSettings: record }, drafts),
      message: mode === 'AI' ? 'Validated local AI recommendation saved.' : mode === 'Fallback' ? 'Deterministic fallback selection saved (non-AI).' : 'Manual draft selection saved (non-AI).' };
  });
}

async function recommend(periodId, body, actor) {
  const fields = ['expectedPeriodVersion', 'expectedPriorityRevision', 'expectedGenerationRevision', 'expectedRecommendationRevision'];
  if (typeof periodId !== 'string' || !mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(field => !fields.includes(field)) ||
      fields.some(field => !Number.isSafeInteger(body[field]) || body[field] < 0)) throw fail(400, 'Provide the saved period, priorities, candidates and recommendation versions.');
  const key = 'recommend:' + periodId.toLowerCase();
  if (inFlight.has(key)) throw fail(409, 'An AI recommendation is already running for this examination period.');
  inFlight.add(key);
  try {
    const snapshot = await recommendationSnapshot(periodId);
    checkRecommendationVersions(snapshot.context, body);
    const result = await recommendationModel.recommendLocally(snapshot.context.generation.candidates, snapshot.data.prioritySettings);
    return await persistSelection(periodId, body, actor, snapshot, result, 'AI');
  } finally { inFlight.delete(key); }
}

async function selectNonAi(periodId, body, actor) {
  const versions = ['expectedPeriodVersion', 'expectedPriorityRevision', 'expectedGenerationRevision', 'expectedRecommendationRevision'];
  const fields = [...versions, 'mode', ...(body?.mode === 'Manual' ? ['candidateId'] : [])];
  if (typeof periodId !== 'string' || !mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  if (!body || typeof body !== 'object' || Array.isArray(body) || !['Manual', 'Fallback'].includes(body.mode) ||
      Object.keys(body).some(field => !fields.includes(field)) || versions.some(field => !Number.isSafeInteger(body[field]) || body[field] < 0) ||
      body.mode === 'Manual' && typeof body.candidateId !== 'string') throw fail(400, 'Choose an explicit non-AI selection mode and provide the saved versions.');
  const key = 'recommend:' + periodId.toLowerCase();
  if (inFlight.has(key)) throw fail(409, 'A selection request is already running for this examination period.');
  inFlight.add(key);
  try {
    const snapshot = await recommendationSnapshot(periodId);
    checkRecommendationVersions(snapshot.context, body, body.mode);
    const result = nonAiSelection(snapshot.context.generation.candidates, snapshot.data.prioritySettings, body.mode, body.candidateId);
    return await persistSelection(periodId, body, actor, snapshot, result, body.mode);
  } finally { inFlight.delete(key); }
}
module.exports = { getCandidates, generate, recommend, selectNonAi, fingerprint };
