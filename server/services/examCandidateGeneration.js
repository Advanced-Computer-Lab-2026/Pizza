const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const ExamSchedule = require('../models/ExamSchedule');
const preparation = require('./examPreparation');
const { priorityContext } = require('./examSchedulingPriorities');
const engine = require('./examTimetableEngine');
const { calculateCandidateMetrics, METRIC_DEFINITIONS, TIME_ZONE } = require('./examCandidateMetrics');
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
  const blockers = [];
  if (!calculated.metricsAvailable) blockers.push('Metrics are unavailable.');
  else {
    if (!calculated.validation.complete) blockers.push('Required course coverage is incomplete.');
    if (calculated.metrics.studentClashes > 0) blockers.push('Student examinations overlap.');
    if (!calculated.validation.validSlots) blockers.push('Examinations do not fit the current period slots.');
  }
  return { id: String(candidate._id), candidateId: candidate.candidateId, status: candidate.status, label: candidate.label,
    strategy: candidate.strategy, entries: (Array.isArray(candidate.entries) ? candidate.entries : [])
      .filter(entry => entry && typeof entry === 'object').map(entry => ({ courseId: String(entry.courseId || ''),
      courseCode: entry.courseCode, title: entry.title, date: entry.date, startTime: entry.startTime, endTime: entry.endTime,
      duration: entry.duration })),
    ...calculated, weights: candidate.weights,
    localMoves: candidate.localMoves, searchLimitReached: candidate.searchLimitReached,
    publication: { status: blockers.length ? 'NotPublishable' : 'RequiresValidation', blockers } };
}

function response(data, drafts) {
  const priorities = priorityContext(data), first = drafts[0];
  const candidates = drafts.map(draft => candidateSummary(draft, data)).sort((a, b) => Number(b.metricsAvailable) - Number(a.metricsAvailable) ||
    (a.metrics && b.metrics ? a.metrics.unscheduledCourses - b.metrics.unscheduledCourses || a.metrics.studentClashes - b.metrics.studentClashes : 0));
  const isCurrent = Boolean(first && first.sourceFingerprint === fingerprint(data));
  const canGenerate = priorities.isCurrent && priorities.settings?.mode === 'AI' && data.courses.length > 0;
  return { periodVersion: data.period.version, priorityRevision: priorities.revision, generationRevision: data.generationRevision,
    priorityMode: priorities.settings?.mode || null, priorityModel: priorities.settings?.model || null,
    metricsInfo: { calculatedAt: data.retrievedAt || new Date().toISOString(), timeZone: TIME_ZONE, definitions: METRIC_DEFINITIONS },
    courseCount: data.courses.length, canGenerate,
    blockedReason: !data.courses.length ? 'No eligible examination courses are available.'
      : priorities.settings?.mode !== 'AI' ? 'Interpret your priorities with AI before generating candidates.'
        : !priorities.isCurrent ? 'Period settings or registrations changed. Review and save scheduling priorities again.' : '',
    generation: first ? { id: String(first.generationId), revision: first.revision, createdAt: first.createdAt,
      isCurrent, priorities: first.priorities,
      availableSlots: first.availableSlots, method: first.method, notice: first.notice, candidates } : null };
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
        message: 'Candidate timetables generated.' };
    });
  } finally { inFlight.delete(key); }
}

module.exports = { getCandidates, generate, fingerprint };
