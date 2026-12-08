const EVIDENCE_FIELDS = ['scheduledCourses', 'requiredCourses', 'unscheduledCourses', 'studentClashes', 'affectedStudents', 'averagePreparationGapDays', 'examDays'];
const REASONS = ['lowest_clashes', 'complete_coverage', 'fewest_affected_students', 'longest_preparation_gap', 'fewest_exam_days', 'needs_revision'];
const METRIC_PROPERTIES = Object.fromEntries(EVIDENCE_FIELDS.map(field => [field, field === 'averagePreparationGapDays'
  ? { type: ['number', 'null'], minimum: 0 } : { type: 'integer', minimum: 0 }]));
const evidenceFor = candidate => Object.fromEntries(EVIDENCE_FIELDS.map(field => [field, candidate.metrics[field]]));
const hasMetrics = candidate => candidate.metricsAvailable === true && candidate.metrics && EVIDENCE_FIELDS.every(field => {
  const value = candidate.metrics[field];
  return field === 'averagePreparationGapDays' && value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0;
});
function eligibleIds(candidates) {
  const valid = candidates.filter(hasMetrics);
  if (!valid.length) return [];
  const lowest = Math.min(...valid.map(candidate => candidate.metrics.studentClashes));
  const tied = valid.filter(candidate => candidate.metrics.studentClashes === lowest);
  const complete = tied.filter(candidate => candidate.validation.complete && candidate.validation.validSlots);
  return (complete.length ? complete : tied).map(candidate => candidate.candidateId);
}
function outputSchema(candidates) {
  return { type: 'object', additionalProperties: false, required: ['candidateId', 'reasons', 'evidence'], properties: {
    candidateId: { type: 'string', enum: eligibleIds(candidates) },
    reasons: { type: 'array', minItems: 1, maxItems: 3, uniqueItems: true, items: { type: 'string', enum: REASONS } },
    evidence: { type: 'object', additionalProperties: false, required: EVIDENCE_FIELDS, properties: METRIC_PROPERTIES }
  } };
}
function validateRecommendation(value, candidates) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3 ||
      Object.keys(value).some(key => !['candidateId', 'reasons', 'evidence'].includes(key)) || !eligibleIds(candidates).includes(value.candidateId)) {
    throw new Error('Unknown candidate or clash-first selection rule violated.');
  }
  const candidate = candidates.find(item => item.candidateId === value.candidateId), evidence = evidenceFor(candidate), supplied = value.evidence;
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied) || Object.keys(supplied).length !== EVIDENCE_FIELDS.length ||
      Object.keys(supplied).some(key => !EVIDENCE_FIELDS.includes(key)) || EVIDENCE_FIELDS.some(field => supplied[field] !== evidence[field])) throw new Error('Inaccurate recommendation evidence.');
  const reasons = value.reasons;
  if (!Array.isArray(reasons) || reasons.length < 1 || reasons.length > 3 || new Set(reasons).size !== reasons.length ||
      !reasons.includes('lowest_clashes') || reasons.some(reason => !REASONS.includes(reason))) throw new Error('Unsupported rationale.');
  const valid = candidates.filter(hasMetrics), gaps = valid.map(item => item.metrics.averagePreparationGapDays).filter(value => value !== null);
  const facts = { lowest_clashes: true, complete_coverage: candidate.validation.complete,
    fewest_affected_students: evidence.affectedStudents === Math.min(...valid.map(item => item.metrics.affectedStudents)),
    longest_preparation_gap: evidence.averagePreparationGapDays !== null && evidence.averagePreparationGapDays === Math.max(...gaps),
    fewest_exam_days: evidence.examDays === Math.min(...valid.map(item => item.metrics.examDays)),
    needs_revision: !candidate.validation.complete || !candidate.validation.validSlots || evidence.studentClashes > 0 };
  if (reasons.some(reason => !facts[reason])) throw new Error('Rationale contradicts calculated metrics.');
  const text = {
    lowest_clashes: evidence.studentClashes === 0 ? 'This candidate has zero student-course-pair clashes.' : `This candidate has the fewest clashes among the alternatives (${evidence.studentClashes} student-course-pair clashes).`,
    complete_coverage: `All ${evidence.requiredCourses} required courses are scheduled.`,
    fewest_affected_students: `It affects ${evidence.affectedStudents} students, the lowest count among these alternatives.`,
    longest_preparation_gap: `Its average preparation gap is ${evidence.averagePreparationGapDays} days, the longest among these alternatives.`,
    fewest_exam_days: `It uses ${evidence.examDays} exam days, the fewest among these alternatives.`, needs_revision: 'This draft needs revision before publication.'
  };
  return { candidateId: candidate.candidateId, reasonCodes: [...reasons], evidence, rationale: reasons.map(reason => text[reason]).join(' ') };
}
function publicationStatus(candidate) {
  const blockers = [];
  if (!hasMetrics(candidate)) blockers.push('Metrics are unavailable.');
  else {
    if (!candidate.validation.complete) blockers.push('Required course coverage is incomplete.');
    if (candidate.metrics.studentClashes > 0) blockers.push('Student examinations overlap.');
    if (!candidate.validation.validSlots) blockers.push('Examinations do not fit the current period slots.');
  }
  if (!candidate.entries.length || candidate.entries.some(entry => typeof entry.location !== 'string' || !entry.location.trim())) blockers.push('Examination locations must be assigned.');
  return { status: blockers.length ? 'NotPublishable' : 'RequiresValidation', blockers };
}
function nonAiSelection(candidates, priorities, mode, candidateId) {
  const allowed = eligibleIds(candidates);
  const options = candidates.filter(candidate => allowed.includes(candidate.candidateId));
  const gap = candidate => candidate.metrics.averagePreparationGapDays ?? -1;
  options.sort((a, b) => a.metrics.unscheduledCourses - b.metrics.unscheduledCourses ||
    (priorities.strategy === 'compact' ? a.metrics.examDays - b.metrics.examDays || gap(b) - gap(a)
      : priorities.strategy === 'max_spacing' ? gap(b) - gap(a) || a.metrics.affectedStudents - b.metrics.affectedStudents
        : a.metrics.affectedStudents - b.metrics.affectedStudents || gap(b) - gap(a)) ||
    a.metrics.examDays - b.metrics.examDays || a.candidateId.localeCompare(b.candidateId));
  const chosen = mode === 'Fallback' ? options[0] : options.find(candidate => candidate.candidateId === candidateId);
  if (!chosen) throw Object.assign(new Error('Choose a candidate with the lowest clash count and complete, valid coverage when available.'), { status: 400 });
  const reasons = ['lowest_clashes'];
  if (chosen.validation.complete) reasons.push('complete_coverage');
  if (!chosen.validation.complete || !chosen.validation.validSlots || chosen.metrics.studentClashes > 0) reasons.push('needs_revision');
  return validateRecommendation({ candidateId: chosen.candidateId, reasons, evidence: evidenceFor(chosen) }, candidates);
}
module.exports = { EVIDENCE_FIELDS, REASONS, METRIC_PROPERTIES, evidenceFor, eligibleIds, outputSchema, validateRecommendation, publicationStatus, nonAiSelection };
