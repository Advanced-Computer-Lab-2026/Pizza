const fields = ['lectureSlotId', 'tutorialSlotId', 'labSlotId'];
const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const idOf = value => String(value?._id || value || '');

export function schedulePreview(entries, offerings) {
  const events = [];
  for (const [entryIndex, entry] of entries.entries()) {
    const offering = offerings.find(item => idOf(item) === idOf(entry.offering));
    if (!offering) continue;
    for (const field of fields) {
      const slot = offering.slots?.find(item => String(item.slotId) === String(entry[field]));
      if (!slot) continue;
      for (const [index, meeting] of (slot.meetings?.length ? slot.meetings : [slot]).entries()) {
        if (!meeting.day || !meeting.startTime || !meeting.endTime) continue;
        events.push({ id: `${entryIndex}-${field}-${index}`, day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
          type: slot.type, groupNumber: slot.groupNumber, courseCode: offering.course?.courseCode || 'Selected course', courseName: offering.course?.title || '' });
      }
    }
  }
  return { events, issues: [], daysOff: days.filter(day => !events.some(event => event.day === day)) };
}
