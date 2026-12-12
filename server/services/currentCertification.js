const { isDeepStrictEqual } = require('node:util');
const Review = require('../models/ScheduleQualityReview');
const Assessment = require('../models/ScheduleAssessment');

const id = value => String(value?._id || value || '');
const canonical = value => JSON.parse(JSON.stringify(value));
const notCertified = () => ({ supported: true, status: 'NotCertified', current: null,
  message: 'No current certification is recorded for this schedule.' });
const invalidated = () => ({ supported: true, status: 'Invalidated', current: null,
  message: 'The historical certification no longer applies to the current schedule or published quality policy. A new review is required.' });

// Validity is derived from a consistent snapshot on every read, rather than a
// cached Certified flag. Historical assessments/decisions are never rewritten.
async function certificationForReview(review, session) {
  if (review.status !== 'Certified') return { certification: notCertified(), assessment: null };
  const decision = review.decisions?.at(-1);
  const invalid = () => ({ certification: invalidated(), assessment: null });
  if (decision?.outcome !== 'Certified' || !decision.hardRulesValid ||
      id(decision.assessment) !== id(review.reassessments?.at(-1)?.assessment)) return invalid();
  const assessment = await Assessment.findById(decision.assessment).session(session).lean();
  const advising = review.sourceType === 'AdvisingDraft';
  if (!advising && review.sourceType !== 'NormalTemplate') return invalid();
  if (!assessment || assessment.sourceType !== review.sourceType ||
      id(assessment[advising ? 'schedule' : 'template']) !== id(review.sourceId) ||
      id(assessment.term) !== id(review.term) || !assessment.inputSnapshot ||
      decision.scheduleRevision !== assessment.scheduleRevision || id(decision.policy) !== id(assessment.policy) ||
      decision.policyVersion !== assessment.policyVersion || decision.score !== assessment.overallScore) return invalid();
  if (advising ? !Number.isSafeInteger(assessment.scheduleVersion) || assessment.scheduleVersion < 1
    : !assessment.sourceUpdatedAt || !Number.isFinite(new Date(assessment.sourceUpdatedAt).getTime())) return invalid();
  let evaluated;
  try {
    // Internal read-only validation after caller authorization; no impersonated
    // user is persisted, no new assessment or schedule mutation is performed.
    evaluated = await require('./scheduleQualityAssessment').generateAssessmentInSession(
      review.sourceType, id(review.sourceId), { role: 'Coordinator' },
      advising ? { expectedVersion: assessment.scheduleVersion }
        : { expectedUpdatedAt: new Date(assessment.sourceUpdatedAt).toISOString() },
      session, { allowProcessed: true, persist: false });
  } catch (error) {
    // Missing/changed sources and failed domain validation invalidate evidence.
    // Infrastructure failures must still fail the request, never imply validity.
    if ([400, 404, 409].includes(error.status)) return invalid();
    throw error;
  }
  const { assessment: current, threshold } = evaluated;
  if (current.scheduleRevision !== assessment.scheduleRevision || id(current.policy) !== id(assessment.policy) ||
      current.policyVersion !== assessment.policyVersion || id(current.term) !== id(review.term) ||
      (advising && id(current.student) !== id(assessment.student)) ||
      !isDeepStrictEqual(canonical(current.inputSnapshot), canonical(assessment.inputSnapshot)) ||
      current.overallScore !== decision.score || threshold !== decision.threshold ||
      !Number.isFinite(threshold) || threshold < 0 || threshold > 100 ||
      !Number.isFinite(current.overallScore) || current.overallScore < threshold || current.overallScore > 100) return invalid();
  return { assessment, certification: { supported: true, status: 'Certified',
    current: { assessmentId: id(assessment), certifiedAt: decision.decidedAt,
      scheduleRevision: decision.scheduleRevision, policyVersion: decision.policyVersion,
      score: decision.score, threshold: decision.threshold },
    message: 'Certification is valid for the current schedule revision and published quality policy.' } };
}

async function certificationForSource(sourceType, sourceId, term, session) {
  const cursor = Review.find({ sourceType, sourceId, term, status: 'Certified' })
    .session(session).sort({ 'decisions.decidedAt': -1, _id: -1 }).lean().cursor();
  let result = { certification: notCertified(), assessment: null };
  try {
    for await (const review of cursor) {
      result = await certificationForReview(review, session);
      if (result.certification.status === 'Certified') return result;
    }
  } finally { await cursor.close(); }
  return result;
}

module.exports = { certificationForReview, certificationForSource, notCertified, invalidated };
