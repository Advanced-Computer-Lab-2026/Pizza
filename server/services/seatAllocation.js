const Schedule = require('../models/Schedule');
const CourseOffering = require('../models/CourseOffering');
const { meetingsFor, overlaps } = require('../models/shared/meetings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const components = { lectureSlotId: 'Lecture', tutorialSlotId: 'Tutorial', labSlotId: 'Lab' };

// Internal service: callers must authorize the actor and check workflow/deadline rules.
// Pass the full desired selection; null removes a component. Stale editors are rejected.
async function assignCourseSlots({ scheduleId, courseId, expectedVersion, slots }) {
  if (!Number.isInteger(expectedVersion)) throw new Error('Expected schedule version is required');
  if (!slots || Object.keys(slots).some(key => !components[key])) throw new Error('Invalid slot selection');
  return transaction(async session => {
    const schedule = await Schedule.findById(scheduleId).session(session);
    if (!schedule || schedule.version !== expectedVersion) throw new Error('Schedule changed; reload before editing');
    await lockTerms([schedule.term], session);
    const entries = schedule.courses.filter(entry => String(entry.course) === String(courseId));
    if (entries.length !== 1) throw new Error('Expected exactly one matching schedule course');
    const entry = entries[0];
    const offerings = new Map();
    for (const item of schedule.courses) {
      if (!item.offering) {
        if (Object.keys(components).some(key => item[key])) throw new Error('Assigned course has no offering');
        continue;
      }
      const id = String(item.offering);
      if (!offerings.has(id)) offerings.set(id, await CourseOffering.findById(id).session(session));
    }
    const offering = offerings.get(String(entry.offering));
    if (!offering || !offering.isPublished || String(offering.term) !== String(schedule.term) ||
        String(offering.course) !== String(entry.course)) throw new Error('Invalid or unpublished offering');

    for (const [key, type] of Object.entries(components)) {
      const previous = entry[key];
      const desired = slots[key] || undefined;
      if (previous === desired) continue;
      if (previous) {
        const oldSlot = offering.slots.find(slot => slot.slotId === previous && slot.type === type);
        if (!oldSlot || oldSlot.assignedCount < 1) throw new Error('Existing seat count is inconsistent');
        oldSlot.assignedCount--;
      }
      if (desired) {
        const newSlot = offering.slots.find(slot => slot.slotId === desired && slot.type === type);
        if (!newSlot) throw new Error('Unknown slot or incorrect component type');
        if (newSlot.assignedCount >= newSlot.maxCapacity) throw new Error('No remaining seats');
        newSlot.assignedCount++;
      }
      entry[key] = desired;
    }

    const meetings = [];
    for (const item of schedule.courses) {
      for (const [key, type] of Object.entries(components)) {
        if (!item[key]) continue;
        const source = offerings.get(String(item.offering));
        if (!source || String(source.term) !== String(schedule.term) || String(source.course) !== String(item.course)) {
          throw new Error('Schedule contains an invalid offering');
        }
        const slot = source.slots.find(candidate => candidate.slotId === item[key] && candidate.type === type);
        if (!slot) throw new Error('Schedule references a missing slot');
        for (const meeting of meetingsFor(slot)) {
          if (meetings.some(other => overlaps(meeting, other))) throw new Error('Timetable conflict');
          meetings.push(meeting);
        }
      }
    }
    // Concurrent writes to either document abort/retry the entire transaction.
    await offering.save({ session });
    schedule.version++;
    await schedule.save({ session });
    return schedule;
  });
}

async function setSlotCapacity({ offeringId, slotId, maxCapacity }) {
  if (!Number.isInteger(maxCapacity) || maxCapacity < 0) throw new Error('Invalid capacity');
  return transaction(async session => {
    const offering = await CourseOffering.findById(offeringId).session(session);
    if (offering) await lockTerms([offering.term], session);
    const slot = offering?.slots.find(item => item.slotId === slotId);
    if (!slot) throw new Error('Unknown slot');
    if (maxCapacity < slot.assignedCount) throw new Error('Capacity is below assigned count');
    slot.maxCapacity = maxCapacity;
    await offering.save({ session });
    return offering;
  });
}

module.exports = { assignCourseSlots, setSlotCapacity };
