// REQ 40: client-side helpers for an advising student's slot-change request. The server re-validates everything.

export const NOTE_LIMIT = 2000;

export const optionKey = option => `${option.offering}:${option.type}:${option.slotId}`;

export function optionLabel(option, submitted = false) {
  const label = `${option.courseCode} · ${option.type} · Group ${option.groupNumber}`;
  return option.pendingRequest || submitted ? `${label} (change request pending)` : label;
}

export function meetingSummary(meetings = []) {
  if (!meetings.length) return 'Meeting details are not available.';
  return meetings.map(meeting => `${meeting.day} ${meeting.startTime}–${meeting.endTime}${meeting.room ? `, room ${meeting.room}` : ''}`).join('; ');
}

// Why the form cannot be submitted, or null when it can.
export function requestBlocker({ option, note = '', busy = false, submitted = false } = {}) {
  if (busy) return 'Your request is being submitted.';
  if (!option) return 'Select the assigned group you want to change.';
  if (option.pendingRequest || submitted) return `You already have a pending change request for the ${option.courseCode} ${option.type.toLowerCase()}.`;
  if (note.trim().length > NOTE_LIMIT) return `The preference note must be at most ${NOTE_LIMIT.toLocaleString('en-US')} characters.`;
  return null;
}

// The course, component type and current group identify the request; the note is optional.
export function requestBody(slotChange, version, option, note = '') {
  return {
    scheduleId: slotChange.scheduleId, expectedVersion: version, course: option.course, componentType: option.type,
    offering: option.offering, fromSlotId: option.slotId, preferenceNote: note.trim()
  };
}
