const { MODEL, FIELDS } = require('./examPriorityRules');
const { configuration, requestJson, aiError } = require('./localOllamaJson');
const { evidenceFor, outputSchema, validateRecommendation } = require('./examRecommendationRules');
async function recommendLocally(candidates, priorities) {
  configuration();
  const schema = outputSchema(candidates);
  // Never serialize course metadata, exam entries, registration rows or staff IDs.
  const payload = { preferences: { ...Object.fromEntries(FIELDS.map(field => [field, priorities[field]])), instructions: String(priorities.instructions || '').slice(0, 1000) },
    candidates: candidates.filter(candidate => candidate.metricsAvailable).map(candidate => ({ candidateId: candidate.candidateId,
      metrics: evidenceFor(candidate), complete: candidate.validation.complete, validSlots: candidate.validation.validSlots })) };
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const system = 'Recommend one exam timetable using the preferences. Choose only an allowed candidateId in the schema (fewest clashes first; complete valid coverage breaks ties). ' +
        'Copy its seven metrics exactly into evidence, including null gaps. Return 1-3 true reason codes, always including lowest_clashes. ' +
        'complete_coverage requires complete=true. fewest_affected_students, longest_preparation_gap and fewest_exam_days must be true across all supplied candidates. ' +
        'needs_revision means incomplete, invalid slots or clashes. Never claim publishability or alter metrics. Return only strict JSON.' +
        (attempt === 2 ? ' Retry: check the allowed ID, exact metrics and factual reasons.' : '');
      const value = await requestJson({ schema, purpose: 'recommendation', numPredict: 320, numCtx: 3072,
        messages: [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(payload) }] });
      return { ...validateRecommendation(value, candidates), model: MODEL, attempts: attempt };
    } catch (error) {
      lastError = error.canUseNonAi ? error : aiError('The local model returned an unsupported or inaccurate recommendation after two attempts. Review metrics and choose a draft manually (non-AI).', 'OLLAMA_INVALID_RECOMMENDATION');
    }
  }
  throw lastError;
}
module.exports = { recommendLocally };
