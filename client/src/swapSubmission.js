// REQ 35: client-side helpers for choosing desired groups. The server re-validates everything.

export function toggleGroup(selected = [], groupNumber) {
  return selected.includes(groupNumber)
    ? selected.filter(group => group !== groupNumber)
    : [...selected, groupNumber].sort((a, b) => a - b);
}

// Keeps only selections that are still eligible after the destination list reloads.
export function keepEligible(selected = [], groups = []) {
  const eligible = new Set(groups.map(group => group.groupNumber));
  return selected.filter(group => eligible.has(group));
}

// Why the submit button is disabled, or null when the request can be submitted.
export function submitBlocker({ submission, selected = [], currentGroup, submitting = false } = {}) {
  if (!submission) return 'Swap request details are still loading.';
  if (!submission.canSubmit) return submission.reason || 'Swap requests cannot be submitted right now.';
  if (submitting) return 'Your request is being submitted.';
  if (!selected.length) return 'Select at least one desired group.';
  if (selected.includes(currentGroup)) return 'Your current group cannot be a desired group.';
  return null;
}

const list = groups => groups.map(group => `Group ${group}`).join(', ');

export function reviewSummary(currentGroup, selected = []) {
  return `You are asking to move from Group ${currentGroup} to ${selected.length === 1 ? '' : 'any of '}${list(selected)}. ` +
    'Your complete current schedule is attached automatically. If an eligible student completes your request, ' +
    'you will exchange every lecture, tutorial and lab with them.';
}

export function activeRequestSummary(activeRequest) {
  if (!activeRequest) return '';
  return `Your open request asks to move from Group ${activeRequest.currentGroup} to ${list(activeRequest.desiredGroups)}.`;
}
