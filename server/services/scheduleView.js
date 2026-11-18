const { days, time, meetingsFor, overlaps } = require('../models/shared/meetings');

const idOf = value => String(value?._id || value || '');
const reviewStatuses = new Set(['ReadyForReview', 'ChangeRequestPending', 'PendingApproval',
  'AwaitingPaymentChoice', 'Deferred', 'ReadyToProcess']);
// All terminal statuses for normal students — schedule is fully assigned and visible.
const normalFinalStatuses = new Set(['ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired', 'Processed']);
const fields = [['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']];

function populateForView(query, { instructors = false } = {}) {
  // This query also runs inside the slot-change transaction.
  return query.populate([
    { path: 'courses.course', select: 'courseCode title credits', ordered: true },
    { path: 'courses.offering', select: `course term isPublished slots${instructors ? ' instructors' : ''}`, ordered: true,
      ...(instructors ? { populate: [
        { path: 'slots.instructor', select: 'fullName', ordered: true },
        { path: 'instructors', select: 'fullName', ordered: true }
      ] } : {}) },
    { path: 'reviewValidation.validatedBy', select: 'role', ordered: true }
  ]);
}

// Resolve only the assigned groups, never all groups in a course offering.
function resolveCalendar(schedule) {
  const events = [];
  const issues = [];
  const courseIds = new Set();
  if (!schedule.courses?.length) issues.push('No courses have been assigned.');
  for (const entry of schedule.courses || []) {
    const course = entry.course;
    const offering = entry.offering;
    if (!course?.courseCode || !course.title || !offering?.slots ||
        idOf(offering.course) !== idOf(course) || idOf(offering.term) !== idOf(schedule.term)) {
      issues.push('A course or offering is missing or does not match this schedule.');
      continue;
    }
    if (courseIds.has(idOf(course))) issues.push('A course appears more than once.');
    courseIds.add(idOf(course));
    if (!offering.isPublished) issues.push(`${course.courseCode}: offering is unpublished.`);
    if (!offering.slots.length) issues.push(`${course.courseCode}: no meeting groups exist.`);
    for (const [field, type] of fields) {
      const required = offering.slots.some(slot => slot.type === type);
      if (!entry[field] && !required) continue;
      const slot = offering.slots.find(slot => slot.slotId === entry[field] && slot.type === type);
      if (!slot) {
        issues.push(`${course.courseCode}: ${type.toLowerCase()} group is missing or invalid.`);
        continue;
      }
      for (const [index, meeting] of meetingsFor(slot).entries()) {
        if (!days.includes(meeting.day) || !time.test(meeting.startTime) ||
            !time.test(meeting.endTime) || meeting.startTime >= meeting.endTime || !meeting.room?.trim()) {
          issues.push(`${course.courseCode}: ${type.toLowerCase()} meeting is incomplete.`);
          continue;
        }
        if (events.some(event => overlaps(event, meeting))) issues.push('Assigned meetings overlap.');
        events.push({ id: `${idOf(course)}-${slot.slotId}-${index}`, courseCode: course.courseCode,
          courseName: course.title, type, groupNumber: slot.groupNumber, day: meeting.day,
          startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
          ...(slot.instructor?.fullName ? { instructor: slot.instructor.fullName }
            : offering.instructors?.some(person => person.fullName)
              ? { instructor: offering.instructors.filter(person => person.fullName).map(person => person.fullName).join(', ') } : {}) });
      }
    }
  }
  events.sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day) || a.startTime.localeCompare(b.startTime));
  return { events, issues: [...new Set(issues)], daysOff: days.filter(day => !events.some(event => event.day === day)) };
}

function studentCanView(student, schedule, calendar) {
  if (student.studentType !== schedule.scheduleType) return false;
  // Normal students can view their schedule whenever it has a final assigned status.
  if (student.studentType === 'Normal') return normalFinalStatuses.has(schedule.status);
  // Advising students: 'Processed' is always viewable.
  if (schedule.status === 'Processed') return true;
  if (!reviewStatuses.has(schedule.status) || calendar.issues.length) return false;
  // A status label alone cannot prove that all required courses and academic checks passed.
  // The advising workflow records this versioned result when marking a draft ready.
  const review = schedule.reviewValidation;
  if (!review || review.version !== schedule.version || !review.validatedAt ||
      !['Advisor', 'Coordinator'].includes(review.validatedBy?.role) ||
      !Array.isArray(review.requiredCourses) || !Array.isArray(review.blockingIssues) || review.blockingIssues.length) return false;
  const assigned = new Set(schedule.courses.map(entry => idOf(entry.course)));
  return review.requiredCourses.every(course => assigned.has(idOf(course)));
}

// REQ 40: why a slot-change request cannot be submitted now, or null when it can.
// Only a completed schedule that is Ready for Student Review, before the advising deadline.
const slotChangeMessages = {
  notAdvising: 'Only advising students can request a slot change.',
  notReady: 'Slot changes can only be requested while your schedule is ready for student review.',
  deadline: 'The advising deadline has passed. Slot-change requests are closed.',
  notVisible: 'Your completed schedule is not available for review.'
};

function slotChangeBlocker(student, schedule, term, calendar, now = new Date()) {
  if (student?.studentType !== 'Advising') return slotChangeMessages.notAdvising;
  if (schedule?.status !== 'ReadyForReview') return slotChangeMessages.notReady;
  const deadline = term?.advisingDeadline ? new Date(term.advisingDeadline) : null;
  if (!deadline || Number.isNaN(deadline.getTime()) || now > deadline) return slotChangeMessages.deadline;
  if (!studentCanView(student, schedule, calendar)) return slotChangeMessages.notVisible;
  return null;
}

function canRequestSlotChange(student, schedule, term, calendar, now = new Date()) {
  return slotChangeBlocker(student, schedule, term, calendar, now) === null;
}

// One option per assigned component, even when its group meets multiple times.
function assignedSlots(schedule) {
  return schedule.courses.flatMap(entry => fields.filter(([field]) => entry[field]).map(([field, type]) => {
    const slot = entry.offering.slots.find(slot => slot.slotId === entry[field] && slot.type === type);
    return {
      offering: idOf(entry.offering), course: idOf(entry.course), courseCode: entry.course.courseCode,
      courseName: entry.course.title, type, slotId: slot.slotId, groupNumber: slot.groupNumber,
      meetings: meetingsFor(slot).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room }))
    };
  }));
}

module.exports = { populateForView, resolveCalendar, studentCanView, canRequestSlotChange, slotChangeBlocker, slotChangeMessages,
  assignedSlots, reviewStatuses };
