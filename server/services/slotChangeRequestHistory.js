// REQ 41: an advising student's own slot-change requests (REQ 40), their status and the
// Advisor or Coordinator response, including the approved replacement group when there is one.
// Read only: nothing here changes a request, schedule or seat count.

const slotChangeStatuses = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];
const staffRoles = new Set(['Advisor', 'Coordinator']);
const decided = new Set(['Approved', 'Rejected']);

const idOf = value => String(value?._id || value || '');

// A group as it is currently defined in the course offering. A group that no longer exists keeps its ID.
function slotDetails(offering, slotId, type) {
  if (!slotId) return null;
  const slot = (offering?.slots || []).find(item => item.slotId === slotId && item.type === type);
  if (!slot) return { slotId, groupNumber: null, meetings: [], available: false };
  const meetings = slot.meetings?.length ? slot.meetings : [slot];
  return {
    slotId, groupNumber: slot.groupNumber, available: true,
    meetings: meetings.map(({ day, startTime, endTime, room }) => ({ day, startTime, endTime, room }))
  };
}

// The staff decision on an Approved or Rejected request. Only an Advisor or Coordinator response is shown.
function staffResponse(request) {
  if (!decided.has(request.status)) return null;
  const responder = request.resolvedBy;
  const staff = staffRoles.has(responder?.role) ? responder : null;
  return {
    note: request.responseNote?.trim() || null,
    respondedAt: request.resolvedAt || null,
    responderRole: staff?.role || null,
    responderName: staff?.fullName || null
  };
}

function slotChangeItem(request) {
  if (!slotChangeStatuses.includes(request.status)) return null;
  const type = request.componentType;
  const term = request.term && typeof request.term === 'object' ? request.term : null;
  return {
    id: idOf(request._id),
    status: request.status,
    term: term ? { termCode: term.termCode, season: term.season, year: term.year } : null,
    course: { courseCode: request.course?.courseCode || null, title: request.course?.title || null },
    componentType: type,
    currentSlot: slotDetails(request.offering, request.fromSlotId, type),
    // The response identifies the replacement only when a request was approved.
    replacementSlot: request.status === 'Approved' ? slotDetails(request.offering, request.approvedSlotId, type) : null,
    preferenceNote: request.preferenceNote?.trim() || null,
    submittedAt: request.submittedAt || null,
    resolvedAt: request.status === 'Pending' ? null : request.resolvedAt || null,
    response: staffResponse(request)
  };
}

module.exports = { slotChangeStatuses, slotChangeItem, slotDetails };
