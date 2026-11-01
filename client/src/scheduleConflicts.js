const slotFields = ['lectureSlotId', 'tutorialSlotId', 'labSlotId'];

export function scheduleConflicts(entries, offerings) {
  const meetings = [];
  const clashes = [];

  for (const entry of entries) {
    const offering = offerings.find(item => String(item._id) === String(entry.offering?._id || entry.offering));
    if (!offering) continue;
    const code = offering.course?.courseCode || 'Selected course';
    for (const field of slotFields) {
      if (!entry[field]) continue;
      const slot = (offering.slots || []).find(item => String(item.slotId) === String(entry[field]));
      if (!slot) continue;
      for (const meeting of slot.meetings?.length ? slot.meetings : [slot]) {
        if (!meeting.day || !meeting.startTime || !meeting.endTime) continue;
        meetings.push({ ...meeting, code, group: slot.groupNumber, type: slot.type });
      }
    }
  }

  for (let first = 0; first < meetings.length; first += 1) {
    for (let second = first + 1; second < meetings.length; second += 1) {
      const a = meetings[first];
      const b = meetings[second];
      if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) {
        clashes.push(`${a.day} ${a.startTime}–${a.endTime}: ${a.code} ${a.type} group ${a.group} overlaps ${b.code} ${b.type} group ${b.group} (${b.startTime}–${b.endTime}).`);
      }
    }
  }
  return [...new Set(clashes)];
}

// Preflight only: the server remains authoritative for other offerings and assignments.
export function offeringConflicts(slots, instructors = []) {
  const clashes = [];
  const meetings = slots.flatMap((slot, index) => (slot.meetings?.length ? slot.meetings : [slot]).map(meeting => ({
    ...meeting, group: `${slot.type} group ${slot.groupNumber || index + 1}`, slot: index,
    instructors: (meeting.instructor ? [meeting.instructor] : slot.instructor ? [slot.instructor] : instructors).map(value => String(value?._id || value))
  })));
  for (let i = 0; i < meetings.length; i += 1) {
    for (let j = i + 1; j < meetings.length; j += 1) {
      const a = meetings[i], b = meetings[j];
      if (!a.startTime || !a.endTime || !b.startTime || !b.endTime || a.day !== b.day || a.startTime >= b.endTime || b.startTime >= a.endTime) continue;
      const room = a.room?.trim() && a.room.trim().toLowerCase() === b.room?.trim().toLowerCase();
      const staff = a.instructors.some(id => b.instructors.includes(id));
      if (a.slot === b.slot || room || staff) clashes.push(`${a.day} ${a.startTime}–${a.endTime}: ${a.group} overlaps ${b.group}${room ? ` in room ${a.room}` : staff ? ' with a shared instructor' : ''}.`);
    }
  }
  return [...new Set(clashes)];
}

export function calendarConflicts(events) {
  const overlaps = new Set();
  for (let i = 0; i < events.length; i += 1) {
    for (let j = i + 1; j < events.length; j += 1) {
      const a = events[i], b = events[j];
      if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) { overlaps.add(i); overlaps.add(j); }
    }
  }
  return overlaps;
}

export function offeringResourceConflicts(slots, instructors, offerings) {
  const normalizedId = value => String(value?._id || value);
  const flatten = (groups, staff) => groups.flatMap(slot => (slot.meetings?.length ? slot.meetings : [slot]).map(meeting => ({
    ...meeting, instructors: (meeting.instructor ? [meeting.instructor] : slot.instructor ? [slot.instructor] : staff).map(normalizedId)
  })));
  const proposed = flatten(slots, instructors);
  const clashes = [];
  for (const offering of offerings) {
    for (const a of proposed) for (const b of flatten(offering.slots || [], offering.instructors || [])) {
      if (!a.startTime || !a.endTime || !b.startTime || !b.endTime || a.day !== b.day || a.startTime >= b.endTime || b.startTime >= a.endTime) continue;
      const room = a.room?.trim() && a.room.trim().toLowerCase() === b.room?.trim().toLowerCase();
      const instructor = a.instructors.some(id => b.instructors.includes(id));
      if (room || instructor) clashes.push(`${a.day} ${a.startTime}–${a.endTime}: ${room ? `room ${a.room}` : 'an assigned instructor'} is already used by ${offering.course?.courseCode || 'another offering'} (${b.startTime}–${b.endTime}).`);
    }
  }
  return [...new Set(clashes)];
}
