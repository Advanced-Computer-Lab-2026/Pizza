const mongoose = require('mongoose');
const { isDeepStrictEqual } = require('node:util');
const Review = require('../models/ScheduleQualityReview');
const Assessment = require('../models/ScheduleAssessment');
const User = require('../models/User');
const transaction = require('./transactions');
const engine = require('./scheduleQualityAssessment');
const { OfferingError } = require('./courseOfferings');

const id = value => String(value?._id || value || '');
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const fail = (message, status = 400) => { throw new OfferingError(message, status); };
const canonical = value => JSON.parse(JSON.stringify(value));

async function decideReview(actor, reviewId, body) {
  if (actor.role !== 'Coordinator') fail('Only Coordinators may decide quality reviews.', 403);
  if (!validId(reviewId) || !body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['outcome', 'reason', 'expectedVersion', 'assessmentId'].includes(key)) ||
      !['Certified', 'Returned'].includes(body.outcome) || !validId(body.assessmentId) ||
      !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0 ||
      typeof body.reason !== 'string' || !body.reason.trim() || body.reason.trim().length > 4000) {
    fail('Provide a decision, a reason of 1 to 4000 characters, the review version and submitted assessment ID.');
  }
  return transaction(async session => {
    const coordinator = await User.findById(actor._id).session(session).lean();
    if (coordinator?.role !== 'Coordinator' || coordinator.accountStatus !== 'Active') fail('An active Coordinator is required.', 403);
    const review = await Review.findById(reviewId).session(session).lean();
    if (!review) fail('Quality review not found.', 404);
    const submitted = review.reassessments?.at(-1);
    if (review.status !== 'Reassessment Submitted' || review.__v !== body.expectedVersion ||
        id(submitted?.assessment) !== body.assessmentId.toLowerCase()) {
      fail('The submitted review changed. Reload it before recording a decision.', 409);
    }
    const advising = review.sourceType === 'AdvisingDraft';
    if (!advising && review.sourceType !== 'NormalTemplate') fail('Unsupported review source.', 409);
    const assessment = await Assessment.findById(submitted.assessment).session(session).lean();
    if (!assessment || assessment.sourceType !== review.sourceType ||
        id(assessment[advising ? 'schedule' : 'template']) !== id(review.sourceId) || id(assessment.term) !== id(review.term)) {
      fail('The submitted assessment does not match this schedule and term.', 409);
    }
    const decision = { outcome: body.outcome, assessment: assessment._id, decidedBy: actor._id,
      decidedAt: new Date(), reason: body.reason.trim() };
    if (body.outcome === 'Certified') {
      if ((!advising && !Number.isFinite(new Date(assessment.sourceUpdatedAt).getTime())) ||
          (advising && (!Number.isSafeInteger(assessment.scheduleVersion) || assessment.scheduleVersion < 1))) {
        fail('The submitted assessment has no valid schedule revision. Return it for reassessment.', 409);
      }
      const revision = advising ? { expectedVersion: assessment.scheduleVersion }
        : { expectedUpdatedAt: new Date(assessment.sourceUpdatedAt).toISOString() };
      const { assessment: current, threshold } = await engine.generateAssessmentInSession(
        review.sourceType, id(review.sourceId), actor, revision, session, { allowProcessed: true, persist: false });
      // Require the exact submitted revision, including current meeting and
      // preference inputs. Publication/processing cannot silently relabel it.
      if (current.scheduleRevision !== assessment.scheduleRevision || id(current.policy) !== id(assessment.policy) ||
          current.policyVersion !== assessment.policyVersion || id(current.term) !== id(review.term) ||
          (advising && id(current.student) !== id(assessment.student)) ||
          !assessment.inputSnapshot || !isDeepStrictEqual(canonical(current.inputSnapshot), canonical(assessment.inputSnapshot)) ||
          current.overallScore !== assessment.overallScore) {
        fail('The schedule, preferences or published policy changed. Return this review for a new reassessment.', 409);
      }
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100 ||
          !Number.isFinite(current.overallScore) || current.overallScore < threshold || current.overallScore > 100) {
        fail('The reassessed schedule does not meet the current certification threshold.', 409);
      }
      Object.assign(decision, { scheduleRevision: current.scheduleRevision, policy: current.policy,
        policyVersion: current.policyVersion, score: current.overallScore, threshold, hardRulesValid: true });
    }
    const nextStatus = body.outcome === 'Certified' ? 'Certified' : 'Review Open';
    const saved = await Review.findOneAndUpdate({ _id: review._id, __v: body.expectedVersion, status: 'Reassessment Submitted' }, {
      $set: { status: nextStatus },
      $push: { decisions: decision, history: { action: body.outcome, assessment: assessment._id,
        fromStatus: 'Reassessment Submitted', toStatus: nextStatus, actor: actor._id, owner: review.owner,
        reason: decision.reason, at: decision.decidedAt } },
      $inc: { __v: 1 }
    }, { new: true, runValidators: true, session }).lean();
    if (!saved) fail('The review changed. Reload it before recording a decision.', 409);
    return { review: saved, message: body.outcome === 'Certified' ? 'Schedule quality certified.' : 'Quality review returned for further action.' };
  });
}

module.exports = { decideReview };
