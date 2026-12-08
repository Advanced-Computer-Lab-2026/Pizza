const MODEL = 'qwen3:1.7b';
const STRATEGIES = ['balanced', 'max_spacing', 'compact'];
const LEVELS = ['low', 'medium', 'high'];
const FIELDS = ['strategy', 'spacing', 'dailyWorkload', 'compactness'];
const WEIGHTS = Object.freeze({ low: 1, medium: 3, high: 6 });
const BALANCED = Object.freeze({ strategy: 'balanced', spacing: 'medium', dailyWorkload: 'medium', compactness: 'medium' });
const MANDATORY = Object.freeze({ zeroStudentClashes: true, completeCourseCoverage: true,
  publishedTermCoursesOnly: true, respectConfiguredDatesAndSlots: true, respectExemptions: true });
const OUTPUT_SCHEMA = { type: 'object', additionalProperties: false, required: FIELDS,
  properties: Object.fromEntries(FIELDS.map(field => [field, { type: 'string', enum: field === 'strategy' ? STRATEGIES : LEVELS }])) };

function validateChoices(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== FIELDS.length ||
      Object.keys(value).some(key => !FIELDS.includes(key)) || !STRATEGIES.includes(value.strategy) ||
      FIELDS.slice(1).some(field => !LEVELS.includes(value[field]))) {
    throw new Error('Unsupported scheduling strategy or priorities.');
  }
  return Object.fromEntries(FIELDS.map(field => [field, value[field]]));
}

function softWeights(choices) {
  const validated = validateChoices(choices);
  return Object.fromEntries(FIELDS.slice(1).map(field => [field, WEIGHTS[validated[field]]]));
}

module.exports = { MODEL, STRATEGIES, LEVELS, FIELDS, BALANCED, MANDATORY, OUTPUT_SCHEMA, validateChoices, softWeights };
