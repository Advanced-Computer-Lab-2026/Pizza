// REQ 38: display helpers for a normal student's whole-schedule swap request history.

export const swapStatuses = ['Open', 'Completed', 'Withdrawn', 'Expired'];

export const swapStatusInfo = {
  Open: { badge: 'badge-status-pending', hint: 'Waiting for an eligible student in a desired group to complete it before the swap deadline.' },
  Completed: { badge: 'badge-status-completed', hint: 'The whole-schedule swap was completed and both group assignments were exchanged.' },
  Withdrawn: { badge: 'badge-status-withdrawn', hint: 'The request was withdrawn and can no longer be completed.' },
  Expired: { badge: 'badge-status-expired', hint: 'The swap deadline passed before the request was completed.' }
};

export function statusCounts(requests = []) {
  const counts = Object.fromEntries(swapStatuses.map(status => [status, 0]));
  for (const request of requests) if (request?.status in counts) counts[request.status] += 1;
  return counts;
}

export function filterByStatus(requests = [], filter = 'All') {
  return filter === 'All' ? requests : requests.filter(request => request.status === filter);
}

export const groupLabel = group => (group == null || group === '' ? 'Unknown group' : `Group ${group}`);

export function groupList(groups = []) {
  return groups.length ? groups.map(groupLabel).join(', ') : 'None';
}

export function termLabel(term) {
  if (!term) return 'Unknown term';
  const name = term.season && term.year ? `${term.season} ${term.year}` : '';
  return term.termCode && name ? `${name} (${term.termCode})` : term.termCode || name || 'Unknown term';
}

export function formatDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// One sentence describing what happened, from the signed-in student's point of view.
export function requestSummary(request) {
  const desired = groupList(request.desiredGroups);
  if (request.relation === 'CompletedByYou') {
    const { fromGroup, toGroup } = request.outcome || {};
    return fromGroup
      ? `You completed another student's request and moved from ${groupLabel(fromGroup)} into ${groupLabel(toGroup)}.`
      : `You completed another student's request and moved into ${groupLabel(toGroup ?? request.currentGroup)}.`;
  }
  switch (request.status) {
    case 'Open': return `You asked to move from ${groupLabel(request.currentGroup)} to ${desired}.`;
    case 'Completed': {
      const toGroup = request.outcome?.toGroup;
      return toGroup
        ? `Your swap was completed: you moved from ${groupLabel(request.currentGroup)} into ${groupLabel(toGroup)}.`
        : `Your swap was completed: you moved from ${groupLabel(request.currentGroup)} into one of your desired groups (${desired}).`;
    }
    case 'Withdrawn': return request.note
      ? `Your request to move from ${groupLabel(request.currentGroup)} to ${desired} was closed.`
      : `You withdrew your request to move from ${groupLabel(request.currentGroup)} to ${desired}.`;
    case 'Expired': return `Your request to move from ${groupLabel(request.currentGroup)} to ${desired} expired without being completed.`;
    default: return '';
  }
}

// REQ 39: only the student's own Open request can be withdrawn (the server re-checks this).
export const canWithdraw = request => request?.relation === 'Submitted' && request?.status === 'Open';

export function withdrawConfirmation(request) {
  return `Withdraw your request to move from ${groupLabel(request.currentGroup)} to ${groupList(request.desiredGroups)}?\n\n` +
    'Other students will no longer be able to complete it, and it cannot be reopened. ' +
    'You can submit a new request before the swap deadline.';
}

export const relationLabel = request => (request.relation === 'CompletedByYou' ? 'Completed by you' : 'Submitted by you');

// Labels for the group-details list, which differ when the student completed someone else's request.
export function groupRoleLabel(request, group) {
  if (request.relation === 'CompletedByYou') {
    return group.role === 'Current' ? "Requester's group — you moved here" : 'Requested group';
  }
  return group.role === 'Current' ? 'Your group when you submitted' : 'Desired group';
}
