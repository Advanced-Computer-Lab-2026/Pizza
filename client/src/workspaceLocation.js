export function readWorkspaceLocation(search) {
  const params = new URLSearchParams(search);
  const page = /^[a-f\d]{24}$/i.test(params.get('payment_request') || '') ? 'advisingRequests'
    : params.has('google_calendar') ? 'weeklySchedule' : params.get('page') || 'home';
  if (page === 'advisorAvailability' || (page === 'advisorAppointments' && params.get('appointmentSection') === 'availability')) {
    return { page: 'advisorAppointments', studentId: '', appointmentSection: 'availability' };
  }
  return { page, studentId: params.get('student') || '' };
}

export function workspaceUrl(href, page, studentId = '', appointmentSection = '') {
  const url = new URL(href);
  if (page === 'home') url.searchParams.delete('page');
  else url.searchParams.set('page', page);
  if (studentId && ['weeklySchedule', 'advisingDraft'].includes(page)) url.searchParams.set('student', studentId);
  else url.searchParams.delete('student');
  if (page === 'advisorAppointments' && appointmentSection === 'availability') url.searchParams.set('appointmentSection', appointmentSection);
  else url.searchParams.delete('appointmentSection');
  return `${url.pathname}${url.search}${url.hash}`;
}
