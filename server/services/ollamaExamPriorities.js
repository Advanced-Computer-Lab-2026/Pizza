const { MODEL, OUTPUT_SCHEMA, validateChoices } = require('./examPriorityRules');
const { requestValidatedJson } = require('./localOllamaJson');
function aggregateContext(data) {
  return { courses: data.totals.courses, students: data.totals.studentsWithExams,
    registrations: data.totals.registrations, conflictPairs: data.totals.conflictPairs,
    largestSharedCohort: data.conflictEdges.reduce((largest, edge) => Math.max(largest, edge.weight), 0) };
}
async function interpretLocally(instructions, data) {
  const result = await requestValidatedJson({ stage: 'priorities', purpose: 'interpretation', schema: OUTPUT_SCHEMA, validate: validateChoices,
    invalidMessage: 'The local model returned unsupported or malformed priorities after two attempts. Use non-AI priorities or try again.',
    invalidCode: 'OLLAMA_INVALID_OUTPUT',
    messages: attempt => [{ role: 'system', content:
      'Convert exam scheduling preferences into this JSON schema: ' + JSON.stringify(OUTPUT_SCHEMA) +
      '. High spacing means longer preparation gaps. High dailyWorkload means fewer exams per student per day. High compactness means fewer examination days. Use medium for unspecified priorities. ' +
      'Strategies: balanced for tradeoffs, max_spacing for preparation gaps, compact for fewer days. Mandatory constraints are immutable: zero student clashes, complete course coverage, valid configured slots and exemptions. Return only the four enum fields, never weights or constraint overrides.' +
      (attempt === 2 ? ' Retry: the previous call failed validation. Return only strict JSON matching the schema.' : '') },
      { role: 'user', content: JSON.stringify({ preferences: instructions, aggregates: aggregateContext(data) }) }]
  });
  return { choices: result.value, model: MODEL, attempts: result.attempts };
}
module.exports = { interpretLocally };
