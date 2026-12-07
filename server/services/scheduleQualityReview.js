const mongoose = require('mongoose');
const Review = require('../models/ScheduleQualityReview');
const Assessment = require('../models/ScheduleAssessment');
const Schedule = require('../models/Schedule');
const Template = require('../models/ScheduleTemplate');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const Policy = require('../models/QualityCriteria');
const Preference = require('../models/SchedulingPreference');
const transaction = require('./transactions');
const { OfferingError } = require('./courseOfferings');
const { resolveCalendar, reviewStatuses } = require('./scheduleView');
const { currentAssessmentMatches } = require('./aggregateScheduleQuality');

const id = value => String(value?._id || value || '');
const validId = value => typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
const fail = (message, status = 400) => { throw new OfferingError(message, status); };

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
      const policy = await Policy.findOne({ term: source.term }).session(session).lean();
      if (id(policy) !== id(assessment.policy) || policy?.version !== assessment.policyVersion ||
          !policy?.versions?.some(version => version.version === assessment.policyVersion && version.publishedAt)) {
        fail('Generate an assessment under the current published quality policy before opening a review.', 409);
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
    if (error.code === 11000) fail('This schedule already has an open quality review.', 409);
    throw error;
  }
}

async function getReview(actor, reviewId) {
  if (!['Coordinator', 'Advisor'].includes(actor.role)) fail('You cannot view quality reviews.', 403);
  if (!validId(reviewId)) fail('Select a valid quality review.');
  const review = await Review.findOne({ _id: reviewId, ...(actor.role === 'Advisor' ? { owner: actor._id } : {}) }).lean();
  if (!review) fail('Quality review not found.', 404);
  return { review };
}

module.exports = { openReview, getReview };
