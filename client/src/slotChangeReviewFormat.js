// REQ 43-44: display and search helpers for the staff list of advising-student slot-change requests.
import { slotLabel } from './slotChangeRequestFormat.js';

export function scopeText(role) {
  return role === 'Coordinator'
    ? 'Slot-change requests from all advising students. Pending requests are listed first.'
    : 'Slot-change requests from your assigned advising students. Pending requests are listed first.';
}

export function summaryText(data) {
  if (!data) return '';
  const total = data.total || 0;
  const pending = data.pending || 0;
  return `${pending} awaiting a decision · ${total} ${total === 1 ? 'request' : 'requests'} in total`;
}

export function studentName(student) {
  if (!student) return 'Student unavailable';
  return student.fullName || student.studentId || 'Student unavailable';
}

export function studentMeta(student) {
  if (!student) return '';
  return [student.studentId, student.major, student.currentSemester ? `Semester ${student.currentSemester}` : null].filter(Boolean).join(' · ');
}

export function courseLabel(request) {
  const code = request.course?.courseCode || 'Unknown course';
  return request.course?.title ? `${code} — ${request.course.title}` : code;
}

export const currentGroupLabel = request => slotLabel(request.currentSlot) || 'Not recorded';

export function advisorLabel(advisor) {
  return advisor?.fullName || 'No advisor assigned';
}

export function staffResponseText(request) {
  if (request.status === 'Pending') return 'Awaiting a decision.';
  if (request.status === 'Withdrawn') return 'Withdrawn before a decision.';
  return request.response?.note || `No response note was provided with this ${request.status === 'Approved' ? 'approval' : 'rejection'}.`;
}

export function comparisonAvailability(slot) {
  if (slot.isCurrent) return 'Current group';
  const status = [];
  if (!slot.seatCountKnown) status.push('Seat availability unknown');
  else if (slot.remainingSeats === 0) status.push('Full');
  if (slot.clashes?.length) status.push('Timetable clash');
  if (!slot.timetableKnown) status.push('Clash check incomplete');
  return status.length ? status.join(' · ') : 'Available';
}

export function pageRange(data) {
  if (!data?.requests?.length) return '';
  const start = (data.page - 1) * data.pageSize + 1;
  return `Showing ${start}–${start + data.requests.length - 1} of ${data.total}`;
}

// REQ 44: search text as the server applies it, so the box, URL and summary agree.
export const SEARCH_LIMIT = 100;
export const normalizeSearch = value => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, SEARCH_LIMIT);

export function listPath({ page = 1, search = '', status = '', advisor = '', course = '', from = '', to = '' } = {}) {
  const params = new URLSearchParams({ page: String(page) });
  const text = normalizeSearch(search);
  if (text) params.set('search', text);
  for (const [key, value] of Object.entries({ status, advisor, course, from, to })) if (value) params.set(key, value);
  return `/schedules/slot-change-requests?${params}`;
}

export function emptyTitle({ page = 1, search = '' } = {}) {
  if (page > 1) return 'No more requests on this page.';
  return search ? 'No matching slot-change requests' : 'No slot-change requests yet';
}
