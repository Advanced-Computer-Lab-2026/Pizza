const mongoose = require('mongoose');
const Review = require('../models/ScheduleQualityReview');
const Assessment = require('../models/ScheduleAssessment');
const Schedule = require('../models/Schedule');
const Template = require('../models/ScheduleTemplate');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const Preference = require('../models/SchedulingPreference');
const transaction = require('./transactions');
const { OfferingError } = require('./courseOfferings');
const { resolveCalendar, reviewStatuses } = require('./scheduleView');
const { matchesAssessmentInputs } = require('./studentScheduleQuality');
const assessmentService = require('./scheduleQualityAssessment');
const { comparisonOf } = require('./qualityAssessmentHistory');
const { getQualityPolicy } = require('./qualityPolicy');

const id = value => String(value?._id || value || '');
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const fail = (message, status = 400) => { throw new OfferingError(message, status); };

function currentAssessmentMatches(sourceType, source, calendar, record, preferences) {
  if (!matchesAssessmentInputs(record, source, calendar, preferences)) return false;
  const snapshot = { events: calendar.events, courses: source.courses.map(entry => ({
    course: id(entry.course), offering: id(entry.offering), lectureSlotId: entry.lectureSlotId || null,
    tutorialSlotId: entry.tutorialSlotId || null, labSlotId: entry.labSlotId || null
  })), bachelorSeason: source.bachelorSeason || null };
  const { scheduleRevisionFor } = assessmentService;
  if (record.scheduleRevision === scheduleRevisionFor(source, snapshot) &&
      (sourceType === 'NormalTemplate' || record.scheduleVersion === source.version) &&
      new Date(record.sourceUpdatedAt).getTime() === new Date(source.updatedAt).getTime()) return true;
  // Processing and publication can change a revision without changing teaching inputs.
  if (sourceType === 'AdvisingDraft' && source.status !== 'Processed') return false;
  if (sourceType === 'NormalTemplate' && source.status !== 'Published') return false;
  if (!record.sourceUpdatedAt || !source.updatedAt || !Number.isFinite(new Date(record.sourceUpdatedAt).getTime()) ||
      new Date(record.sourceUpdatedAt) > new Date(source.updatedAt)) return false;
  if (sourceType === 'AdvisingDraft' && (!Number.isSafeInteger(record.scheduleVersion) ||
      record.scheduleVersion < 1 || record.scheduleVersion > source.version)) return false;
  const statuses = sourceType === 'AdvisingDraft' ? ['Draft', 'Reopened', ...reviewStatuses, 'Processed'] : ['Draft', 'Published'];
  return statuses.some(status => record.scheduleRevision === scheduleRevisionFor({ ...source, status,
    version: sourceType === 'AdvisingDraft' ? record.scheduleVersion : source.version,
    updatedAt: new Date(record.sourceUpdatedAt) }, snapshot));
}

async function openReview(actor, body) {
  if (actor.role !== 'Coordinator') fail('Only Coordinators may open quality reviews.', 403);
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['assessmentId', 'ownerId', 'reason'].includes(key)) ||
      !validId(body.assessmentId) || !validId(body.ownerId) || typeof body.reason !== 'string' ||
      !body.reason.trim() || body.reason.trim().length > 4000) {
    fail('Provide an assessment ID, owner ID and a reason of 1 to 4000 characters.');
  }
  await Review.init();
  try {
    return await transaction(async session => {
      const assessment = await Assessment.findById(body.assessmentId).session(session).lean();
      if (!assessment) fail('Assessment not found.', 404);
      const advising = assessment.sourceType === 'AdvisingDraft';
      if (!advising && assessment.sourceType !== 'NormalTemplate') fail('Unsupported assessment source.', 409);
      const source = await (advising ? Schedule : Template).findById(advising ? assessment.schedule : assessment.template)
        .session(session).populate([
          { path: 'courses.course', select: 'courseCode title credits components', ordered: true },
          { path: 'courses.offering', select: 'course term isPublished slots', ordered: true }
        ]).lean();
      if (!source || id(source.term) !== id(assessment.term)) fail('Assessed schedule not found.', 404);
      if (!(advising ? ['Draft', 'Reopened', ...reviewStatuses, 'Processed'] : ['Draft', 'Published']).includes(source.status)) {
        fail('This schedule is not available for quality review.', 409);
      }
      const owner = await User.findById(body.ownerId).session(session).lean();
      if (!owner || owner.accountStatus !== 'Active') fail('Select an active review owner.');
      let preferences = [];
      if (advising) {
        const student = await Student.findById(source.student).session(session).lean();
        if (source.scheduleType !== 'Advising' || student?.studentType !== 'Advising' || id(student) !== id(assessment.student)) {
          fail('Assessed advising student not found.', 404);
        }
        if (owner.role !== 'Advisor' || !owner.inAdvisingSystem || id(student.assignedAdvisor) !== id(owner)) {
          fail('Assign this review to the student’s current assigned Advisor.');
        }
        const preference = await Preference.findOne({ student: student._id, term: source.term }).session(session).lean();
        preferences = preference?.preferences || [];
      } else if (owner.role !== 'Coordinator') fail('Assign normal-template reviews to a Coordinator.');
      const policy = await getQualityPolicy(session);
      if (id(policy) !== id(assessment.policy) || policy.version !== assessment.policyVersion) {
        fail('Generate an assessment under the current quality policy before opening a review.', 409);
      }
      const calendar = resolveCalendar(source);
      const missingComponent = (source.courses || []).some(entry => [
        ['lectureSlotId', 'lectureHours'], ['tutorialSlotId', 'tutorialHours'], ['labSlotId', 'labHours']
      ].some(([field, hours]) => entry.course?.components?.[hours] > 0 && !entry[field]));
      if (calendar.issues.length || !calendar.events.length || missingComponent ||
          !currentAssessmentMatches(assessment.sourceType, source, calendar, assessment, preferences)) {
        fail('The schedule or its inputs changed. Generate a current assessment before opening a review.', 409);
      }
      const reason = body.reason.trim();
      const [review] = await Review.create([{
        sourceType: assessment.sourceType, sourceId: source._id, term: source.term,
        assessment: assessment._id, reason, owner: owner._id, openedBy: actor._id, status: 'Review Open',
        history: [{ fromStatus: 'Assessed', toStatus: 'Review Open', actor: actor._id, owner: owner._id, reason, at: new Date() }]
      }], { session });
      return { review: review.toObject(), message: 'Schedule quality review opened.' };
    });
  } catch (error) {
    if (error.code === 11000) fail('This schedule already has an active quality review.', 409);
    throw error;
  }
}

async function getReview(actor, reviewId) {
  if (!['Coordinator', 'Advisor'].includes(actor.role)) fail('You cannot view quality reviews.', 403);
  if (!validId(reviewId)) fail('Select a valid quality review.');
  return transaction(async session => {
    const review = await Review.findOne({ _id: reviewId, ...(actor.role === 'Advisor' ? { owner: actor._id } : {}) })
      .session(session).lean();
    if (!review) fail('Quality review not found.', 404);
    const { certification } = await require('./currentCertification').certificationForReview(review, session);
    return { review: { ...review, recordedStatus: review.status,
      status: review.status === 'Certified' && certification.status !== 'Certified' ? 'Certification Invalidated' : review.status,
      certification } };
  });
}

// Record work performed through the existing schedule-editing workflows. This
// endpoint only appends evidence; it never edits, reopens or processes a schedule.
async function recordReviewAction(actor, reviewId, body) {
  if (!['Advisor', 'Coordinator'].includes(actor.role)) fail('You cannot address quality reviews.', 403);
  if (!validId(reviewId)) fail('Select a valid quality review.');
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['kind', 'note'].includes(key)) ||
      !['CorrectiveAction', 'UnavoidableConstraint'].includes(body.kind) ||
      typeof body.note !== 'string' || !body.note.trim() || body.note.trim().length > 4000) {
    fail('Provide a corrective action or unavoidable constraint and a note of 1 to 4000 characters.');
  }
  return transaction(async session => {
    const review = await Review.findOne({ _id: reviewId, owner: actor._id }).session(session).lean();
    if (!review) fail('Assigned quality review not found.', 404);
    if (review.status !== 'Review Open') fail('Only open quality reviews can be addressed.', 409);
    const advising = review.sourceType === 'AdvisingDraft';
    if (!advising && review.sourceType !== 'NormalTemplate') fail('Unsupported review source.', 409);
    const owner = await User.findById(actor._id).session(session).lean();
    if (!owner || owner.accountStatus !== 'Active' || owner.role !== actor.role) fail('An active review owner is required.', 403);
    if ((advising && (owner.role !== 'Advisor' || !owner.inAdvisingSystem)) ||
        (!advising && owner.role !== 'Coordinator')) fail('Your role cannot address this review.', 403);
    const source = await (advising ? Schedule : Template).findById(review.sourceId).session(session).lean();
    if (!source || id(source.term) !== id(review.term)) fail('Reviewed schedule not found.', 404);
    if (advising) {
      const student = await Student.findById(source.student).session(session).lean();
      if (source.scheduleType !== 'Advising' || student?.studentType !== 'Advising') fail('Reviewed advising schedule not found.', 404);
      if (id(student.assignedAdvisor) !== id(actor)) fail('Only the student’s current assigned Advisor may address this review.', 403);
    }
    const at = new Date();
    const note = body.note.trim();
    // Atomic append preserves earlier entries and concurrent notes. Recheck owner
    // and status in the write so reassignment/closure cannot authorize a stale write.
    const saved = await Review.findOneAndUpdate({ _id: review._id, owner: actor._id, status: 'Review Open' }, {
      $push: {
        actions: { kind: body.kind, note, actor: actor._id, at, sourceStatus: source.status,
          sourceVersion: source.version, sourceUpdatedAt: source.updatedAt },
        history: { action: body.kind, fromStatus: 'Review Open', toStatus: 'Review Open',
          actor: actor._id, owner: actor._id, reason: note, at }
      },
      $inc: { __v: 1 }
    }, { new: true, runValidators: true, session }).lean();
    if (!saved) fail('The review changed. Reload it before recording an action.', 409);
    return { review: saved, message: 'Quality review action recorded.' };
  });
}

async function submitReassessment(actor, reviewId, body) {
  if (!['Advisor', 'Coordinator'].includes(actor.role)) fail('You cannot submit quality reassessments.', 403);
  if (!validId(reviewId)) fail('Select a valid quality review.');
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['expectedVersion', 'expectedUpdatedAt'].includes(key))) {
    fail('Send only the saved schedule revision.');
  }
  await Review.init();
  await Assessment.init();
  return transaction(async session => {
    const review = await Review.findOne({ _id: reviewId, owner: actor._id }).session(session).lean();
    if (!review) fail('Assigned quality review not found.', 404);
    if (review.status !== 'Review Open') fail('Only open reviews can receive a reassessment.', 409);
    if (!review.actions?.length) fail('Record a corrective action or unavoidable constraint before submitting a reassessment.', 409);
    if (review.decisions?.at(-1)?.outcome === 'Returned' &&
        review.actions.length <= (review.reassessments?.at(-1)?.actionCount || 0)) {
      fail('Record the further action or unavoidable constraint requested before resubmitting.', 409);
    }
    const advising = review.sourceType === 'AdvisingDraft';
    if (!advising && review.sourceType !== 'NormalTemplate') fail('Unsupported review source.', 409);
    const owner = await User.findById(actor._id).session(session).lean();
    if (!owner || owner.accountStatus !== 'Active' || owner.role !== actor.role ||
        (advising ? owner.role !== 'Advisor' || !owner.inAdvisingSystem : owner.role !== 'Coordinator')) {
      fail('An active assigned owner with the appropriate role is required.', 403);
    }
    const previousId = review.reassessments?.at(-1)?.assessment || review.assessment;
    const previous = await Assessment.findById(previousId).session(session).lean();
    const sourceField = advising ? 'schedule' : 'template';
    if (!previous || previous.sourceType !== review.sourceType || id(previous[sourceField]) !== id(review.sourceId) ||
        id(previous.term) !== id(review.term)) fail('Previous review assessment not found for this schedule and term.', 409);
    // Validation, current policy selection, deterministic scoring and persistence
    // all run in this transaction. No client-provided score or assessment is used.
    const { assessment } = await assessmentService.generateAssessmentInSession(
      review.sourceType, id(review.sourceId), actor, body, session, { allowProcessed: true });
    if (id(assessment.term) !== id(review.term) || (advising && id(assessment.student) !== id(previous.student))) {
      fail('The reviewed schedule identity changed. Open a review for the current schedule.', 409);
    }
    const { before, after, ...improvement } = comparisonOf(previous, assessment);
    const submittedAt = new Date();
    const saved = await Review.findOneAndUpdate({ _id: review._id, owner: actor._id, status: 'Review Open',
      __v: review.__v ?? 0 }, {
      $set: { status: 'Reassessment Submitted' },
      $push: {
        reassessments: { assessment: assessment._id, previousAssessment: previous._id, submittedBy: actor._id,
          submittedAt, actionCount: review.actions.length, improvement },
        history: { action: 'ReassessmentSubmitted', assessment: assessment._id,
          fromStatus: 'Review Open', toStatus: 'Reassessment Submitted', actor: actor._id, owner: actor._id,
          reason: 'Submitted a new assessment after recorded corrective actions or constraints.', at: submittedAt }
      },
      $inc: { __v: 1 }
    }, { new: true, runValidators: true, session }).lean();
    if (!saved) fail('The review changed. Reload it before submitting a reassessment.', 409);
    return { review: saved, assessment, message: 'Quality reassessment submitted.' };
  });
}

module.exports = { openReview, getReview, recordReviewAction, submitReassessment };
