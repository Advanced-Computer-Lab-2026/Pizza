export function readWorkspaceLocation(search) {
  const params = new URLSearchParams(search);
  const page = /^[a-f\d]{24}$/i.test(params.get('payment_request') || '') ? 'advisingRequests'
    : params.has('google_calendar') ? 'weeklySchedule' : params.get('page') || 'home';
  return { page, studentId: params.get('student') || '' };
}

export function workspaceUrl(href, page, studentId = '') {
  const url = new URL(href);
  if (page === 'home') url.searchParams.delete('page');
  else url.searchParams.set('page', page);
  if (studentId && ['weeklySchedule', 'advisingDraft'].includes(page)) url.searchParams.set('student', studentId);
  else url.searchParams.delete('student');
  return `${url.pathname}${url.search}${url.hash}`;
}
