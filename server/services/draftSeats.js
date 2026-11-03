const CourseOffering = require('../models/CourseOffering');
const { OfferingError } = require('./courseOfferings');
const fields = [['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']];
// Caller holds the term scheduling lock and transaction. Apply only net seat changes.
module.exports = async function draftSeats(before, after, session) {
  const changes = new Map();
  for (const [entries, sign] of [[before, -1], [after, 1]]) for (const entry of entries) {
    for (const [field, type] of fields) if (entry[field]) {
      const key = JSON.stringify([String(entry.offering), entry[field], type]);
      changes.set(key, (changes.get(key) || 0) + sign);
    }
  }
  for (const [key, delta] of changes) {
    if (!delta) continue;
    const [offeringId, slotId, type] = JSON.parse(key);
    const offering = await CourseOffering.findById(offeringId).session(session);
    const slot = offering?.slots.find(s => s.slotId === slotId && s.type === type);
    if (!slot || slot.assignedCount + delta < 0 || slot.assignedCount + delta > slot.maxCapacity) {
      throw new OfferingError('Seat availability changed or existing counts are inconsistent. Reload the draft.', 409);
    }
    slot.assignedCount += delta;
    await offering.save({ session });
  }
};
