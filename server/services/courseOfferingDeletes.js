const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

// REQ 26: delete only unused records, under the same lock as seat allocation.
async function deleteOffering({ offeringId, slotId, body }) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => key !== 'expectedVersion') ||
      !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    throw new OfferingError('Reload the offering before deleting it; an expected version is required.');
  }
  const result = await transaction(async session => {
    const offering = await CourseOffering.findById(offeringId).session(session);
    if (!offering) throw new OfferingError('Course offering not found.', 404);
    if (body.expectedVersion !== (offering.__v || 0)) {
      throw new OfferingError('This offering changed. Reload it before deleting.', 409);
    }
    await lockTerms([offering.term], session);
    const slot = slotId === undefined ? null : offering.slots.find(item => item.slotId === slotId);
    if (slotId !== undefined && !slot) throw new OfferingError('Slot not found.', 404);
    if (slot ? slot.assignedCount > 0 : offering.slots.some(item => item.assignedCount > 0)) {
      throw new OfferingError(`This ${slot ? 'slot' : 'offering'} has assigned students. Move or remove their assignments before deleting.`, 409);
    }

    // Match the offering and group within ONE course entry. A zero counter alone
    // is not enough: drafts/templates may reference a group without reserving seats.
    const filter = slot ? { courses: { $elemMatch: {
      offering: offering._id,
      $or: ['lectureSlotId', 'tutorialSlotId', 'labSlotId'].map(field => ({ [field]: slotId }))
    } } } : { 'courses.offering': offering._id };
    const schedule = await Schedule.exists(filter).session(session);
    if (schedule) throw new OfferingError(`This ${slot ? 'slot' : 'offering'} is referenced by a student schedule. Move or remove its assignments before deleting.`, 409);
    const template = await ScheduleTemplate.exists(filter).session(session);
    if (template) throw new OfferingError(`This ${slot ? 'slot' : 'offering'} is referenced by a standard schedule template. Update the template before deleting.`, 409);

    if (slot) {
      offering.slots = offering.slots.filter(item => item.slotId !== slotId);
      await offering.save({ session });
      return offering;
    }
    const deleted = await CourseOffering.deleteOne({ _id: offering._id,
      __v: offering.__v === undefined ? { $exists: false } : offering.__v }, { session });
    if (deleted.deletedCount !== 1) throw new OfferingError('This offering changed. Reload it before deleting.', 409);
    return null;
  });
  // Response population runs after the transaction session has ended.
  result?.$session(null);
  return result;
}

module.exports = { deleteOffering };
