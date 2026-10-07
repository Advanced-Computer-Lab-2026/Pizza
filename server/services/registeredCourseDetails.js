const { meetingsFor, days, time } = require('../models/shared/meetings');

const idOf = value => String(value?._id || value || '');
const components = [['lectureSlotId', 'Lecture'], ['tutorialSlotId', 'Tutorial'], ['labSlotId', 'Lab']];

function registeredCourseDetails(entry, term) {
  const offering = entry.offering;
  const validOffering = entry.course?._id && offering?.slots &&
    idOf(offering.course) === idOf(entry.course) && idOf(offering.term) === idOf(term);
  return components.map(([field, type]) => {
    const detail = { type, status: 'Unavailable', groupNumber: null, meetings: [] };
    if (!validOffering) return detail;
    if (!entry[field]) {
      detail.status = offering.slots.some(slot => slot.type === type) ? 'NotAssigned' : 'NotOffered';
      return detail;
    }
    const slot = offering.slots.find(slot => slot.slotId === entry[field] && slot.type === type);
    if (!slot) return detail;
    detail.status = 'Assigned';
    detail.groupNumber = slot.groupNumber ?? null;
    detail.meetings = meetingsFor(slot).map(meeting => ({
      day: days.includes(meeting.day) ? meeting.day : null,
      startTime: time.test(meeting.startTime) ? meeting.startTime : null,
      endTime: time.test(meeting.endTime) ? meeting.endTime : null,
      room: typeof meeting.room === 'string' && meeting.room.trim() ? meeting.room : null
    })).sort((a, b) => days.indexOf(a.day) - days.indexOf(b.day) || (a.startTime || '').localeCompare(b.startTime || ''));
    return detail;
  });
}

module.exports = registeredCourseDetails;
