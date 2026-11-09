const CourseOffering = require('../models/CourseOffering');
const { OfferingError } = require('./courseOfferings');
const fields = [['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']];
// Caller holds the term scheduling lock and transaction. Apply only net seat changes.
module.exports = async function draftSeats(before, after, session) {
  if (!session) throw new OfferingError('Seat changes require a scheduling transaction.', 503);
  const changes = new Map();
  for (const [entries, sign] of [[before, -1], [after, 1]]) for (const entry of entries) {
    for (const [field, type] of fields) if (entry[field]) {
      const key = JSON.stringify([String(entry.offering), entry[field], type]);
      changes.set(key, (changes.get(key) || 0) + sign);
    }
  }
  const byOffering = new Map();
  for (const [key, delta] of changes) {
    if (!delta) continue;
    const [offeringId, slotId, type] = JSON.parse(key);
    if (!byOffering.has(offeringId)) byOffering.set(offeringId, []);
    byOffering.get(offeringId).push({ slotId, type, delta });
  }
  // One save per offering preserves all component changes, including a group move.
  for (const offeringId of [...byOffering.keys()].sort()) {
    const offering = await CourseOffering.findById(offeringId).session(session);
    for (const { slotId, type, delta } of byOffering.get(offeringId)) {
      const slot = offering?.slots.find(s => s.slotId === slotId && s.type === type);
      if (!slot || !Number.isInteger(slot.assignedCount) || !Number.isInteger(slot.maxCapacity) ||
          slot.assignedCount + delta < 0 || slot.assignedCount + delta > slot.maxCapacity) {
        throw new OfferingError('Seat availability changed or existing counts are inconsistent. Refresh availability or reload the draft.', 409);
      }
      slot.assignedCount += delta;
    }
    await offering.save({ session });
  }
};
