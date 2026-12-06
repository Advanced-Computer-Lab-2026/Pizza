const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const QualityCriteria = require('../models/QualityCriteria');

// Targets describe configuration, not computed schedule scores (REQ 169).
const metrics = [
  { key: 'preferenceSatisfaction', label: 'Preference satisfaction', targetLabel: 'Target satisfaction (%)', min: 1, max: 100, requiresPreferences: true },
  { key: 'idleGaps', label: 'Idle gaps', targetLabel: 'Idle gap tolerance (minutes)', min: 1 },
  { key: 'dailyWorkloadBalance', label: 'Daily workload balance', targetLabel: 'Workload variation tolerance (minutes)', min: 1 },
  { key: 'campusDays', label: 'Campus days', targetLabel: 'Target campus days', min: 1, max: 7, integer: true },
  { key: 'compactness', label: 'Compactness', targetLabel: 'Target compactness (%)', min: 1, max: 100 }
];

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const number = value => typeof value === 'number' && Number.isFinite(value);

function validatePolicy(body) {
  if (!object(body) || Object.keys(body).some(key => !['weights', 'targets', 'threshold', 'expectedVersion'].includes(key))) {
    fail('Enter only metric weights, scoring targets, certification threshold and expected version.');
  }
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 || body.expectedVersion >= Number.MAX_SAFE_INTEGER) {
    fail('A valid expected policy version is required.');
  }
  if (!number(body.threshold) || body.threshold < 0 || body.threshold > 100) {
    fail('The certification threshold must be between 0 and 100.');
  }
  const keys = metrics.map(metric => metric.key);
  if (!object(body.weights) || !object(body.targets) ||
      Object.keys(body.weights).some(key => !keys.includes(key)) ||
      Object.keys(body.targets).some(key => !keys.includes(key))) {
    fail('Use only supported quality metrics.');
  }
  const weights = {}, targets = {};
  for (const metric of metrics) {
    const weight = body.weights[metric.key];
    if (!number(weight) || weight < 0) fail(`${metric.label} requires a finite, non-negative weight.`);
    weights[metric.key] = weight;
    const target = body.targets[metric.key];
    if (target === undefined && weight === 0) continue;
    if (!number(target) || target < metric.min || (metric.max !== undefined && target > metric.max) ||
        (metric.integer && !Number.isInteger(target))) {
      fail(`Enter a valid scoring target for ${metric.label.toLowerCase()}.`);
    }
    targets[metric.key] = target;
  }
  // A term policy also serves templates and schedules without structured preferences.
  // Preference satisfaction alone cannot provide an applicable positive weight there.
  if (!metrics.some(metric => !metric.requiresPreferences && weights[metric.key] > 0)) {
    fail('At least one timetable metric must have a positive weight, including when preferences are unavailable.');
  }
  if (!Number.isFinite(Object.values(weights).reduce((sum, weight) => sum + weight, 0))) {
    fail('The total metric weight must be finite.');
  }
  return { weights, targets, threshold: body.threshold, expectedVersion: body.expectedVersion };
}

async function requireTerm(termId) {
  if (!mongoose.isObjectIdOrHexString(termId)) fail('Select a valid academic term.');
  const term = await AcademicTerm.findById(termId).select('year season termCode');
  if (!term) fail('Academic term not found.', 404);
  return term;
}

async function readPolicy(termId) {
  const term = await requireTerm(termId);
  const policy = await QualityCriteria.findOne({ term: termId }).lean();
  return { term, metrics, version: policy?.version || 0, versions: policy?.versions || [] };
}

async function publishPolicy(termId, body, userId) {
  const input = validatePolicy(body);
  await requireTerm(termId);
  // One atomic append per term: stale editors cannot overwrite a newer publication.
  // The unique term index also protects simultaneous first publications.
  await QualityCriteria.init();
  const snapshot = {
    version: input.expectedVersion + 1, weights: input.weights, targets: input.targets,
    threshold: input.threshold, publishedBy: userId, publishedAt: new Date()
  };
  let policy;
  try {
    policy = await QualityCriteria.findOneAndUpdate(
      { term: termId, version: input.expectedVersion },
      { $inc: { version: 1 }, $push: { versions: snapshot } },
      { upsert: input.expectedVersion === 0, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: false }
    ).lean();
  } catch (error) {
    if (error.code !== 11000) throw error;
    fail('The policy has changed. Reload the term policy before publishing again.', 409);
  }
  if (!policy) fail('The policy has changed. Reload the term policy before publishing again.', 409);
  return { version: policy.version, versions: policy.versions, message: `Schedule quality policy version ${policy.version} published.` };
}

module.exports = { metrics, validatePolicy, readPolicy, publishPolicy };
