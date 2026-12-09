const { isDeepStrictEqual } = require('node:util');
const QualityCriteria = require('../models/QualityCriteria');

// Targets describe configuration, not computed schedule scores (REQ 169).
const metrics = [
  { key: 'preferenceSatisfaction', label: 'Preference satisfaction', targetLabel: 'Target satisfaction (%)', min: 1, max: 100, requiresPreferences: true },
  { key: 'idleGaps', label: 'Idle gaps', targetLabel: 'Idle gap tolerance (minutes)', min: 1 },
  { key: 'dailyWorkloadBalance', label: 'Daily workload balance', targetLabel: 'Workload variation tolerance (minutes)', min: 1 },
  { key: 'campusDays', label: 'Campus days', targetLabel: 'Target campus days', min: 1, max: 7, integer: true },
  { key: 'compactness', label: 'Compactness', targetLabel: 'Target compactness (%)', min: 1, max: 100 }
];

const defaultSettings = {
  weights: { preferenceSatisfaction: 30, idleGaps: 25, dailyWorkloadBalance: 15, campusDays: 15, compactness: 15 },
  targets: { preferenceSatisfaction: 90, idleGaps: 300, dailyWorkloadBalance: 120, campusDays: 4, compactness: 85 },
  threshold: 80
};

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
  // The shared policy also serves templates and schedules without structured preferences.
  // Preference satisfaction alone cannot provide an applicable positive weight there.
  if (!metrics.some(metric => !metric.requiresPreferences && weights[metric.key] > 0)) {
    fail('At least one timetable metric must have a positive weight, including when preferences are unavailable.');
  }
  if (!Number.isFinite(Object.values(weights).reduce((sum, weight) => sum + weight, 0))) {
    fail('The total metric weight must be finite.');
  }
  return { weights, targets, threshold: body.threshold, expectedVersion: body.expectedVersion };
}

async function initializeQualityPolicy() {
  await QualityCriteria.init();
  const now = new Date();
  try {
    await QualityCriteria.updateOne({ term: null }, { $setOnInsert: {
      version: 1, versions: [{ ...defaultSettings, version: 1, publishedAt: now }], createdAt: now, updatedAt: now
    } }, { upsert: true, runValidators: true, timestamps: false });
  } catch (error) {
    // Another server can initialize the same singleton while this server starts.
    if (error.code !== 11000 || !await QualityCriteria.exists({ term: null })) throw error;
  }
}

async function getQualityPolicy(session = null) {
  const policy = await QualityCriteria.findOne({ term: null }).session(session).lean();
  const current = policy?.versions?.find(snapshot => snapshot.version === policy.version && snapshot.publishedAt);
  if (!current) fail('The shared schedule quality policy is unavailable.', 503);
  return { ...policy, current };
}

async function readPolicy() {
  const { version, versions } = await getQualityPolicy();
  return { metrics, version, versions };
}

async function savePolicy(body, userId) {
  const input = validatePolicy(body);
  const { _id, current } = await getQualityPolicy();
  const conflict = 'The policy has changed. Reload it before saving again.';
  if (current.version !== input.expectedVersion) fail(conflict, 409);
  if (current.threshold === input.threshold && isDeepStrictEqual(current.weights, input.weights) &&
      isDeepStrictEqual(current.targets, input.targets)) fail('Change a setting to save a new policy version.');
  const snapshot = {
    version: input.expectedVersion + 1, weights: input.weights, targets: input.targets,
    threshold: input.threshold, publishedBy: userId, publishedAt: new Date()
  };
  const policy = await QualityCriteria.findOneAndUpdate(
    { _id, version: input.expectedVersion },
    { $inc: { version: 1 }, $push: { versions: snapshot } },
    { returnDocument: 'after', runValidators: true }
  ).lean();
  if (!policy) fail(conflict, 409);
  return { version: policy.version, versions: policy.versions, message: `Schedule quality policy version ${policy.version} saved.` };
}

module.exports = { metrics, validatePolicy, initializeQualityPolicy, getQualityPolicy, readPolicy, savePolicy };
