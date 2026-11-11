const Schedule = require('../models/Schedule');
const StudentProfile = require('../models/StudentProfile');
const { SlotChangeRequest } = require('../models/Request');
const { meetingsFor, overlaps } = require('../models/shared/meetings');

const idOf = value => String(value?._id || value || '');
const componentFields = [
  ['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']
];
const requestedField = type => componentFields.find(([, component]) => component === type)?.[0];
const validDays = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

function slotMeetings(slot) {
  return meetingsFor(slot).filter(meeting => meeting.day && meeting.startTime && meeting.endTime);
}

function hasCompleteTimetable(slot) {
  const meetings = meetingsFor(slot);
  return meetings.length > 0 && meetings.every(meeting => validDays.has(meeting.day) && validTime(meeting.startTime) &&
    validTime(meeting.endTime) && meeting.startTime < meeting.endTime && typeof meeting.room === 'string' && meeting.room.trim());
}

function conflictDetails(slot, schedule, request, field) {
  const candidates = slotMeetings(slot);
  const selected = [];
  let complete = Boolean(schedule) && hasCompleteTimetable(slot);

  for (const entry of schedule?.courses || []) {
    const offering = entry.offering;
    if (!offering?.slots || idOf(offering.course) !== idOf(entry.course) || idOf(offering.term) !== idOf(schedule.term)) {
      complete = false;
      continue;
    }
    const courseCode = entry.course?.courseCode || 'Course';
    for (const [entryField, componentType] of componentFields) {
      if (idOf(offering) === idOf(request.offering) && entryField === field) continue;
      if (!entry[entryField]) continue;
      const assigned = offering.slots.find(item => item.slotId === entry[entryField] && item.type === componentType);
      if (!assigned || !hasCompleteTimetable(assigned)) {
        complete = false;
        continue;
      }
      for (const meeting of slotMeetings(assigned)) selected.push({ meeting, courseCode, componentType, groupNumber: assigned.groupNumber });
    }
  }

  const clashes = [];
  for (const meeting of candidates) {
    for (const other of selected) {
      if (overlaps(meeting, other.meeting)) clashes.push({
        day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime,
        courseCode: other.courseCode, componentType: other.componentType,
        groupNumber: other.groupNumber, otherStartTime: other.meeting.startTime, otherEndTime: other.meeting.endTime
      });
    }
  }
  for (let first = 0; first < candidates.length; first += 1) {
    for (let second = first + 1; second < candidates.length; second += 1) {
      if (overlaps(candidates[first], candidates[second])) clashes.push({
        day: candidates[first].day, startTime: candidates[first].startTime, endTime: candidates[first].endTime,
        courseCode: 'This group', componentType: slot.type, groupNumber: slot.groupNumber,
        otherStartTime: candidates[second].startTime, otherEndTime: candidates[second].endTime
      });
    }
  }
  return { known: complete, clashes };
}

function slotComparison({ request, offering, schedule }) {
  const field = requestedField(request.componentType);
  const scheduleEntry = (schedule?.courses || []).find(entry =>
    idOf(entry.course) === idOf(request.course) && idOf(entry.offering) === idOf(request.offering));
  const currentSlotId = scheduleEntry?.[field] || null;
  const slots = offering?.slots || [];
  const comparison = slots.filter(slot => slot.type === request.componentType).map(slot => {
    const seatCountKnown = Number.isInteger(slot.maxCapacity) && slot.maxCapacity >= 0 &&
      Number.isInteger(slot.assignedCount) && slot.assignedCount >= 0 && slot.assignedCount <= slot.maxCapacity;
    const remainingSeats = seatCountKnown ? Math.max(0, slot.maxCapacity - slot.assignedCount) : null;
    const timetable = conflictDetails(slot, schedule, request, field);
    return {
      slotId: slot.slotId, groupNumber: slot.groupNumber, isCurrent: slot.slotId === currentSlotId,
      meetings: slotMeetings(slot).map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room })),
      maxCapacity: seatCountKnown ? slot.maxCapacity : null,
      assignedCount: seatCountKnown ? slot.assignedCount : null,
      remainingSeats, seatCountKnown, timetableKnown: timetable.known, clashes: timetable.clashes
    };
  });
  if (currentSlotId && !comparison.some(slot => slot.slotId === currentSlotId)) {
    comparison.unshift({ slotId: currentSlotId, groupNumber: null, isCurrent: true, meetings: [], maxCapacity: null,
      assignedCount: null, remainingSeats: null, seatCountKnown: false, timetableKnown: false, clashes: [] });
  }
  return { currentSlotId, scheduleAvailable: Boolean(schedule), alternatives: comparison };
}

async function getSlotChangeComparison({ requestId, user }) {
  if (typeof requestId !== 'string' || !/^[a-f\d]{24}$/i.test(requestId)) {
    throw Object.assign(new Error('Invalid slot-change request ID.'), { status: 400 });
  }
  const request = await SlotChangeRequest.findById(requestId).populate('offering', 'course term slots').lean();
  if (!request) throw Object.assign(new Error('Slot-change request not found.'), { status: 404 });

  const studentId = idOf(request.student);
  const studentFilter = { _id: studentId, studentType: 'Advising' };
  if (user.role === 'Advisor') studentFilter.assignedAdvisor = user._id;
  const student = await StudentProfile.findOne(studentFilter).select('_id').lean();
  if (!student) throw Object.assign(new Error('Slot-change request not found.'), { status: 404 });

  const termId = idOf(request.term || request.offering?.term);
  const schedule = termId ? await Schedule.findOne({ student: student._id, term: termId, scheduleType: 'Advising' })
    .populate('courses.course', 'courseCode')
    .populate('courses.offering', 'course term slots')
    .lean() : null;
  return slotComparison({ request, offering: request.offering, schedule });
}

module.exports = { getSlotChangeComparison, slotComparison };
