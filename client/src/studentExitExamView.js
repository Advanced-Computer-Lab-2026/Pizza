export function responseText(request) {
  if (typeof request.responseNote === 'string' && request.responseNote.trim()) return request.responseNote;
  return request.status === 'Pending' ? 'Awaiting the Coordinator’s decision.' : 'No Coordinator response was recorded.';
}

export function requestDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Not recorded';
}
