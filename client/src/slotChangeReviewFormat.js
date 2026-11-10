// REQ 43: display helpers for the staff list of advising-student slot-change requests.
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

export function pageRange(data) {
  if (!data?.requests?.length) return '';
  const start = (data.page - 1) * data.pageSize + 1;
  return `Showing ${start}–${start + data.requests.length - 1} of ${data.total}`;
}
