const { MODEL, OUTPUT_SCHEMA, validateChoices } = require('./examPriorityRules');
const { aiError, configuration, requestJson } = require('./localOllamaJson');
function aggregateContext(data) {
  return { courses: data.totals.courses, students: data.totals.studentsWithExams,
    registrations: data.totals.registrations, conflictPairs: data.totals.conflictPairs,
    largestSharedCohort: data.conflictEdges.reduce((largest, edge) => Math.max(largest, edge.weight), 0) };
}
async function interpretLocally(instructions, data) {
  configuration();
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const system = 'Convert exam scheduling preferences into this JSON schema: ' + JSON.stringify(OUTPUT_SCHEMA) +
        '. High spacing means longer preparation gaps. High dailyWorkload means fewer exams per student per day. High compactness means fewer examination days. Use medium for unspecified priorities. ' +
        'Strategies: balanced for tradeoffs, max_spacing for preparation gaps, compact for fewer days. Mandatory constraints are immutable: zero student clashes, complete course coverage, valid configured slots and exemptions. Return only the four enum fields, never weights or constraint overrides.' +
        (attempt === 2 ? ' Retry: the previous call failed validation. Return only strict JSON matching the schema.' : '');
      const output = await requestJson({ schema: OUTPUT_SCHEMA, purpose: 'interpretation', messages: [{ role: 'system', content: system },
        { role: 'user', content: JSON.stringify({ preferences: instructions, aggregates: aggregateContext(data) }) }] });
      return { choices: validateChoices(output), model: MODEL, attempts: attempt };
    } catch (error) {
      lastError = error.canUseNonAi ? error : aiError('The local model returned unsupported or malformed priorities after two attempts. Use non-AI priorities or try again.', 'OLLAMA_INVALID_OUTPUT');
    }
  }
  throw lastError;
}
module.exports = { interpretLocally };
