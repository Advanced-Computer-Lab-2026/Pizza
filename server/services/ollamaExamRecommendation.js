const { MODEL, FIELDS } = require('./examPriorityRules');
const { requestValidatedJson } = require('./localOllamaJson');
const { evidenceFor, outputSchema, validateRecommendation } = require('./examRecommendationRules');
async function recommendLocally(candidates, priorities) {
  // Explicit projection: no identities, individual registrations or exam entries.
  const payload = { preferences: { ...Object.fromEntries(FIELDS.map(field => [field, priorities[field]])), instructions: String(priorities.instructions || '').slice(0, 1000) },
    candidates: candidates.filter(candidate => candidate.metricsAvailable).map(candidate => ({ candidateId: candidate.candidateId,
      metrics: evidenceFor(candidate), complete: candidate.validation.complete, validSlots: candidate.validation.validSlots })) };
  const result = await requestValidatedJson({ stage: 'recommendation', purpose: 'recommendation', schema: outputSchema(candidates),
    validate: value => validateRecommendation(value, candidates), numPredict: 320, numCtx: 3072,
    invalidMessage: 'The local model returned an unsupported or inaccurate recommendation after two attempts. Review metrics and choose a draft manually (non-AI).',
    invalidCode: 'OLLAMA_INVALID_RECOMMENDATION',
    messages: attempt => [{ role: 'system', content:
      'Recommend one exam timetable using the preferences. Choose only an allowed candidateId in the schema (fewest clashes first; complete valid coverage breaks ties). ' +
      'Copy its seven metrics exactly into evidence, including null gaps. Return 1-3 true reason codes, always including lowest_clashes. ' +
      'complete_coverage requires complete=true. fewest_affected_students, longest_preparation_gap and fewest_exam_days must be true across all supplied candidates. ' +
      'needs_revision means incomplete, invalid slots or clashes. Never claim publishability or alter metrics. Return only strict JSON.' +
      (attempt === 2 ? ' Retry: check the allowed ID, exact metrics and factual reasons.' : '') },
      { role: 'user', content: JSON.stringify(payload) }]
  });
  return { ...result.value, model: MODEL, attempts: result.attempts };
}
module.exports = { recommendLocally };
