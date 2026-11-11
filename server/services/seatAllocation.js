const Schedule = require('../models/Schedule');
const CourseOffering = require('../models/CourseOffering');
const { meetingsFor, overlaps } = require('../models/shared/meetings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const components = { lectureSlotId: 'Lecture', tutorialSlotId: 'Tutorial', labSlotId: 'Lab' };
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const validCapacity = slot => Number.isInteger(slot?.maxCapacity) && slot.maxCapacity >= 0 &&
  Number.isInteger(slot?.assignedCount) && slot.assignedCount >= 0 && slot.assignedCount <= slot.maxCapacity;
const validDays = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const hasCompleteTimetable = slot => {
  const meetings = meetingsFor(slot);
  return meetings.length > 0 && meetings.every(meeting => validDays.has(meeting.day) && validTime(meeting.startTime) &&
    validTime(meeting.endTime) && meeting.startTime < meeting.endTime && typeof meeting.room === 'string' && meeting.room.trim());
};

// Internal service: callers must authorize the actor and check workflow/deadline rules.
// Pass the full desired selection; null removes a component. Stale editors are rejected.
async function assignCourseSlots({ scheduleId, courseId, expectedVersion, slots, session: sharedSession, reviewerId }) {
  if (!Number.isInteger(expectedVersion)) fail('Expected schedule version is required.', 400);
  if (!slots || Object.keys(slots).some(key => !components[key])) fail('Invalid slot selection.', 400);
  const assign = async session => {
    const schedule = await Schedule.findById(scheduleId).session(session);
    if (!schedule || schedule.version !== expectedVersion) fail('The schedule changed. Refresh the request and try again.');
    await lockTerms([schedule.term], session);
    if (reviewerId && (schedule.status !== 'ReadyForReview' || !schedule.reviewValidation ||
        schedule.reviewValidation.version !== schedule.version || !schedule.reviewValidation.validatedAt ||
        !Array.isArray(schedule.reviewValidation.requiredCourses) || !Array.isArray(schedule.reviewValidation.blockingIssues) ||
        schedule.reviewValidation.blockingIssues.length)) {
      throw Object.assign(new Error('The student schedule is no longer ready for review.'), { status: 409 });
    }
    const entries = schedule.courses.filter(entry => String(entry.course) === String(courseId));
    if (entries.length !== 1) fail('The request course is no longer in the schedule.');
    const entry = entries[0];
    const offerings = new Map();
    for (const item of schedule.courses) {
      if (!item.offering) {
        if (Object.keys(components).some(key => item[key])) fail('An assigned course has no offering.');
        continue;
      }
      const id = String(item.offering);
      if (!offerings.has(id)) offerings.set(id, await CourseOffering.findById(id).session(session));
    }
    const offering = offerings.get(String(entry.offering));
    if (!offering || !offering.isPublished || String(offering.term) !== String(schedule.term) ||
        String(offering.course) !== String(entry.course)) fail('The course offering is no longer available.');

    for (const [key, type] of Object.entries(components)) {
      const previous = entry[key];
      const desired = slots[key] || undefined;
      if (previous === desired) continue;
      if (previous) {
        const oldSlot = offering.slots.find(slot => slot.slotId === previous && slot.type === type);
        if (!oldSlot || !validCapacity(oldSlot) || oldSlot.assignedCount < 1) fail('The current group seat count is inconsistent.');
        if (reviewerId && !hasCompleteTimetable(oldSlot)) fail('The current group timetable cannot be verified.');
        oldSlot.assignedCount--;
      }
      if (desired) {
        const newSlot = offering.slots.find(slot => slot.slotId === desired && slot.type === type);
        if (!newSlot) fail('The selected replacement group is no longer available.');
        if (!validCapacity(newSlot)) fail('The selected replacement group seat count cannot be verified.');
        if (reviewerId && !hasCompleteTimetable(newSlot)) fail('The selected replacement group timetable cannot be verified.');
        if (newSlot.assignedCount >= newSlot.maxCapacity) fail('The selected replacement group has no remaining seats.');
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
          fail('The schedule contains an invalid course offering.');
        }
        const slot = source.slots.find(candidate => candidate.slotId === item[key] && candidate.type === type);
        if (!slot) fail('The schedule references a missing group.');
        if (reviewerId && !hasCompleteTimetable(slot)) fail('A saved group timetable cannot be verified.');
        for (const meeting of meetingsFor(slot)) {
          if (meetings.some(other => overlaps(meeting, other))) fail('The replacement would create a timetable clash.');
          meetings.push(meeting);
        }
      }
    }
    // Concurrent writes to either document abort/retry the entire transaction.
    await offering.save({ session });
    schedule.version++;
    if (reviewerId) {
      schedule.reviewValidation.version = schedule.version;
      schedule.reviewValidation.validatedAt = new Date();
      schedule.reviewValidation.validatedBy = reviewerId;
      schedule.reviewValidation.blockingIssues = [];
      schedule.lastUpdatedBy = reviewerId;
    }
    await schedule.save({ session });
    return schedule;
  };
  return sharedSession ? assign(sharedSession) : transaction(assign);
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
