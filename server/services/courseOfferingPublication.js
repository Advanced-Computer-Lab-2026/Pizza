const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const BLOCKING_SCHEDULE_STATUSES = ['Processed', 'ScheduleAssigned', 'ReadyForReview'];

async function updatePublication({ offeringId, isPublished, expectedVersion }) {
  if (typeof isPublished !== 'boolean' ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 0) {
    throw new OfferingError('A publication state and expected version are required.');
  }

  const result = await transaction(async session => {
    const offering = await CourseOffering.findById(offeringId).session(session);
    if (!offering) throw new OfferingError('Course offering not found.', 404);

    if (expectedVersion !== (offering.__v || 0)) {
      throw new OfferingError('This offering changed. Reload it before changing its publication state.', 409);
    }

    await lockTerms([offering.term], session);

    if (!isPublished) {
      const schedule = await Schedule.findOne({
        'courses.offering': offering._id,
        status: { $in: BLOCKING_SCHEDULE_STATUSES }
      }).session(session);

      if (schedule) {
        throw new OfferingError(
          'This offering is referenced by an active or processed student schedule and cannot be unpublished.',
          409
        );
      }

      const template = await ScheduleTemplate.findOne({
        'courses.offering': offering._id,
        status: 'Published'
      }).session(session);

      if (template) {
        throw new OfferingError(
          'This offering is referenced by a published standard schedule template and cannot be unpublished.',
          409
        );
      }
    }

    offering.isPublished = isPublished;
    await offering.save({ session });

    return offering;
  });

  result?.$session(null);
  return result;
}

module.exports = { updatePublication };
