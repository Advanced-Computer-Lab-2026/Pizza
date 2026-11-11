// REQ 41: display helpers for an advising student's own slot-change requests.
import { meetingSummary } from './slotChangeRequest.js';

export const slotChangeStatuses = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];

export const slotChangeStatusInfo = {
  Pending: { badge: 'badge-status-pending', hint: 'Waiting for your Advisor or Coordinator. Your current group stays in place until a decision is made.' },
  Approved: { badge: 'badge-status-completed', hint: 'Approved by your Advisor or Coordinator for the replacement group shown above.' },
  Rejected: { badge: 'badge-status-expired', hint: 'Rejected. Your current group stays in place.' },
  Withdrawn: { badge: 'badge-status-withdrawn', hint: 'Withdrawn. This request will not be reviewed.' }
};

export function statusCounts(requests = []) {
  const counts = Object.fromEntries(slotChangeStatuses.map(status => [status, 0]));
  for (const request of requests) if (request?.status in counts) counts[request.status] += 1;
  return counts;
}

export const filterByStatus = (requests = [], filter = 'All') =>
  filter === 'All' ? requests : requests.filter(request => request.status === filter);

export function requestTitle(request) {
  const code = request.course?.courseCode || 'Unknown course';
  return `${code} · ${request.componentType || 'Component'}`;
}

// "Group 4 — Monday 08:30–10:00, room C3.201", or why the group cannot be described.
export function slotLabel(slot) {
  if (!slot) return null;
  if (!slot.available) return `Group ${slot.slotId} (no longer listed in the course offering)`;
  return `Group ${slot.groupNumber} — ${meetingSummary(slot.meetings)}`;
}

// The replacement line of an approved request; an approval without a recorded group says so.
export function replacementLabel(request) {
  if (request.status !== 'Approved') return null;
  return slotLabel(request.replacementSlot) || 'The approved replacement group has not been recorded. Contact your Advisor.';
}

export function responderLabel(response) {
  if (!response?.responderRole) return 'Advisor or Coordinator';
  return response.responderName ? `${response.responderName} (${response.responderRole})` : response.responderRole;
}

// The staff response shown to the student; missing notes are stated, never invented.
export function responseText(request) {
  if (request.status === 'Pending') return 'No response yet. Your request is waiting for review.';
  if (request.status === 'Withdrawn') return 'No response. The request was withdrawn before a decision.';
  return request.response?.note || `No response note was provided with this ${request.status === 'Approved' ? 'approval' : 'rejection'}.`;
}

// REQ 42: only a Pending request may be withdrawn.
export const canWithdraw = request => request?.status === 'Pending';

// The confirmation text names exactly which request is withdrawn and what happens next.
export function withdrawConfirmation(request) {
  const current = slotLabel(request.currentSlot);
  return `Withdraw your request to change the ${requestTitle(request)}${current ? ` (${current})` : ''}? ` +
    'Your Advisor or Coordinator will no longer review it and your current group stays as it is. ' +
    'A withdrawn request cannot be reopened, but you can submit a new one while your schedule is open for review.';
}

export function termLabel(term) {
  if (!term) return 'Unknown term';
  const name = term.season && term.year ? `${term.season} ${term.year}` : '';
  return term.termCode && name ? `${name} (${term.termCode})` : term.termCode || name || 'Unknown term';
}

export function formatDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
