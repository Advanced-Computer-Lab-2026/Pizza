const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const preparation = require('./examPreparation');
const { interpretLocally } = require('./ollamaExamPriorities');
const { MODEL, FIELDS, BALANCED, MANDATORY, validateChoices, softWeights } = require('./examPriorityRules');
const inFlight = new Set();
const fail = (status, message) => Object.assign(new Error(message), { status });

function fingerprint(data) {
  return createHash('sha256').update(JSON.stringify({ period: { id: data.period.id, term: data.period.term.id,
    type: data.period.type, startDate: data.period.startDate, endDate: data.period.endDate, duration: data.period.defaultDuration },
    courses: data.courses.map(course => [course.id, course.registrations, course.normalRegistrations, course.advisingRegistrations]),
    edges: data.conflictEdges, totals: data.totals })).digest('hex');
}

function settingsSummary(settings) {
  if (!settings) return null;
  return { revision: settings.revision, instructions: settings.instructions, mode: settings.mode,
    model: settings.model, ...Object.fromEntries(FIELDS.map(field => [field, settings[field]])),
    weights: { ...softWeights(Object.fromEntries(FIELDS.map(field => [field, settings[field]]))) },
    interpretedAt: settings.interpretedAt, attempts: settings.attempts };
}

function contextSummary(data) {
  return { periodVersion: data.period.version, revision: data.prioritySettings?.revision || 0,
    settings: settingsSummary(data.prioritySettings), courseCount: data.totals.courses,
    isCurrent: Boolean(data.prioritySettings && data.prioritySettings.periodVersion === data.period.version &&
      data.prioritySettings.datasetFingerprint === fingerprint(data)),
    mandatoryConstraints: { ...MANDATORY } };
}

function inputBody(body, ai) {
  const common = ['instructions', 'expectedRevision', 'expectedPeriodVersion'];
  const mode = ai ? 'AI' : body?.mode;
  const allowed = ai ? common : [...common, 'mode', ...(mode === 'Manual' ? FIELDS : [])];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(field => !allowed.includes(field)) ||
      (!ai && !['Manual', 'Fallback'].includes(mode)) ||
      !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0 ||
      !Number.isSafeInteger(body.expectedPeriodVersion) || body.expectedPeriodVersion < 0) {
    throw fail(400, 'Provide scheduling preferences and the saved period and priority versions.');
  }
  const instructions = body.instructions === undefined && !ai ? '' : body.instructions;
  if (typeof instructions !== 'string' || instructions.trim().length > 1000 || (ai && !instructions.trim())) {
    throw fail(400, 'Enter scheduling preferences using 1 to 1000 characters.');
  }
  if (/[^\s@]+@[^\s@]+|\b\d{2}-\d{5}\b|\b[a-f\d]{24}\b|\b\d{8,}\b/i.test(instructions)) {
    throw fail(400, 'Use general scheduling preferences without student IDs or contact details.');
  }
  let choices;
  if (!ai) {
    try { choices = mode === 'Fallback' ? { ...BALANCED } : validateChoices(Object.fromEntries(FIELDS.map(field => [field, body[field]]))); }
    catch { throw fail(400, 'Choose an allowed strategy and Low, Medium or High for each priority.'); }
  }
  return { ...body, instructions: instructions.trim(), mode, choices };
}

function assertVersions(data, body) {
  if (!data.totals.courses) throw fail(409, 'There are no examination courses for this period. Review its published offerings and exemptions first.');
  if (data.period.version !== body.expectedPeriodVersion || (data.prioritySettings?.revision || 0) !== body.expectedRevision) {
    throw fail(409, 'The examination period or saved priorities changed. Reload priorities before continuing.');
  }
}

async function persist(periodId, body, data, choices, actor, metadata) {
  const settings = { ...validateChoices(choices), instructions: body.instructions, mode: body.mode,
    model: body.mode === 'AI' ? MODEL : null, weights: softWeights(choices), weightsVersion: 1,
    revision: body.expectedRevision + 1, periodVersion: body.expectedPeriodVersion + 1, datasetFingerprint: fingerprint(data),
    interpretedAt: new Date(), interpretedBy: actor._id, attempts: metadata?.attempts || 0 };
  const filter = { _id: periodId, __v: body.expectedPeriodVersion,
    ...(body.expectedRevision ? { 'schedulingPriorities.revision': body.expectedRevision }
      : { $or: [{ schedulingPriorities: { $exists: false } }, { schedulingPriorities: null }] }) };
  const period = await ExamPeriod.findOneAndUpdate(filter, { $set: { schedulingPriorities: settings }, $inc: { __v: 1 } },
    { returnDocument: 'after', runValidators: true });
  if (!period) throw fail(409, 'The examination period or saved priorities changed. Reload priorities before continuing.');
  return { periodVersion: period.__v, revision: settings.revision, settings: settingsSummary(settings), courseCount: data.totals.courses,
    isCurrent: true, mandatoryConstraints: { ...MANDATORY },
    message: body.mode === 'AI' ? 'Local AI scheduling priorities saved.' : body.mode === 'Fallback' ? 'Balanced defaults saved (non-AI).' : 'Manual scheduling priorities saved (non-AI).' };
}

async function getPriorityContext(periodId) { return contextSummary(await preparation.loadExamRegistrationData(periodId)); }

async function interpretPriorities(periodId, body, actor) {
  const input = inputBody(body, true);
  if (typeof periodId !== 'string' || !mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  const key = periodId.toLowerCase();
  if (inFlight.has(key)) throw fail(409, 'AI interpretation is already running for this examination period.');
  inFlight.add(key);
  try {
    const data = await preparation.loadExamRegistrationData(periodId);
    assertVersions(data, input);
    // No database transaction is held open while waiting for the local model.
    const result = await interpretLocally(input.instructions, data);
    const current = await preparation.loadExamRegistrationData(periodId);
    assertVersions(current, input);
    if (fingerprint(current) !== fingerprint(data)) throw fail(409, 'Registrations changed while the model was interpreting preferences. Refresh registrations and try again.');
    return await persist(periodId, input, current, result.choices, actor, result);
  } finally { inFlight.delete(key); }
}

async function saveNonAiPriorities(periodId, body, actor) {
  const input = inputBody(body, false);
  const data = await preparation.loadExamRegistrationData(periodId);
  assertVersions(data, input);
  return persist(periodId, input, data, input.choices, actor);
}

module.exports = { getPriorityContext, interpretPriorities, saveNonAiPriorities, priorityContext: contextSummary };
