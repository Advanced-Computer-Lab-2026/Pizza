const staff = ['Administrator', 'Coordinator'];
const pages = [
  { tab: 'home', label: 'Home', icon: 'home', roles: ['Student', 'Advisor', ...staff] },
  { tab: 'weeklySchedule', label: 'Weekly schedules', studentLabel: 'My weekly schedule', icon: 'calendar', roles: ['Student', 'Advisor', ...staff], excludeNormal: true },
  { tab: 'registeredCourses', label: 'Registered courses', icon: 'book', roles: ['Student'] },
  { tab: 'myExaminations', label: 'My examinations', icon: 'calendar', roles: ['Student'] },
  { tab: 'swaps', label: 'Swaps', icon: 'swap', normalOnly: true },
  { tab: 'wallet', label: 'Finances', icon: 'wallet', advisingOnly: true },
  { tab: 'academicHistory', label: 'Academic History', icon: 'book', advisingOnly: true },
  { tab: 'schedulingPreferences', label: 'Scheduling preferences', icon: 'clock', advisingOnly: true },
  { tab: 'appointmentBooking', label: 'Advisor appointments', icon: 'calendar', advisingOnly: true },
  { tab: 'consultationHistory', label: 'Consultation history', icon: 'clock', advisingOnly: true },
  { tab: 'advisorAppointments', label: 'Advisor appointments', icon: 'calendar', roles: ['Advisor'] },
  { tab: 'consultationOverview', label: 'Consultation overview', icon: 'grid', roles: ['Administrator'] },
  { tab: 'myExitExams', label: 'My exit-exam requests', icon: 'book', advisingOnly: true },
  { tab: 'myGraduationPlan', label: 'My graduation plan', icon: 'book', advisingOnly: true },
  { tab: 'advisingStudents', label: 'Advising students', icon: 'people', roles: ['Advisor'] },
  { tab: 'advisorAvailability', label: 'My availability', icon: 'clock', roles: ['Advisor'] },
  { tab: 'submittedGraduationPlans', label: 'Graduation plans', icon: 'book', roles: ['Advisor', 'Coordinator'] },
  { tab: 'students', label: 'Students', icon: 'people', roles: staff },
  { tab: 'financialRecords', label: 'Records', studentLabel: 'My extra-hours financial history', icon: 'clock', roles: staff, includeAdvising: true },
  { tab: 'scheduleActivity', label: 'Schedule activity history', icon: 'clock', roles: staff },
  { tab: 'standardSchedules', label: 'Standard schedules', icon: 'grid', roles: ['Coordinator'] },
  { tab: 'examPreparation', label: 'Exam preparation', icon: 'calendar', roles: ['Coordinator'] },
  { tab: 'qualityPolicies', label: 'Schedule quality policy', icon: 'check', roles: ['Coordinator'] },
  { tab: 'courses', label: 'Course catalogue', icon: 'book', roles: ['Administrator'] },
  { tab: 'academicTerms', label: 'Academic terms', icon: 'calendar', roles: ['Administrator'] },
  { tab: 'examPeriods', label: 'Examination periods', icon: 'calendar', roles: ['Administrator'] },
  { tab: 'advisors', label: 'Advisors', icon: 'people', roles: staff },
  { tab: 'advisingRequests', label: 'Requests', icon: 'inbox', roles: ['Advisor', 'Coordinator'], requestPage: true },
  // REQ 156-158, 162: private messages between an advising student and their assigned advisor only.
  { tab: 'messages', label: 'Messages', icon: 'chat', roles: ['Advisor'], messagingPage: true },
  { tab: 'announcements', label: 'Announcements', icon: 'chat', roles: ['Advisor'] },
  // REQ 167: aggregate, metadata-only communication metrics (no access to private messages).
  { tab: 'communicationOversight', label: 'Communication oversight', icon: 'chat', roles: ['Administrator'] },
  { tab: 'notifications', label: 'Notifications', icon: 'bell', roles: ['Student', 'Advisor', ...staff] }
];

export function isNormalStudent(profile) {
  return profile?.role === 'Student' && profile.student?.studentType === 'Normal';
}

export function navigationFor(profile) {
  if (!profile) return [];
  const normal = isNormalStudent(profile);
  const advising = profile.role === 'Student' && profile.student?.studentType === 'Advising';
  return pages.filter(page => {
    if (page.normalOnly) return normal;
    if (page.excludeNormal && normal) return false;
    if (page.requestPage) return advising || ['Advisor', 'Coordinator'].includes(profile.role);
    if (page.messagingPage) return advising || profile.role === 'Advisor';
    if (page.advisingOnly) return advising;
    return page.roles.includes(profile.role) || (page.includeAdvising && advising);
  }).map(page => ({ ...page, label: profile.role === 'Student' && page.studentLabel ? page.studentLabel : page.label }));
}

export function canAccessPage(profile, tab) {
  if (!profile) return false;
  if (tab === 'profile') return true;
  if (['createOffering', 'offerings'].includes(tab)) return profile.role === 'Administrator';
  if (tab === 'advisingDraft') return ['Advisor', 'Coordinator'].includes(profile.role);
  return navigationFor(profile).some(page => page.tab === tab);
}

const navigationGroups = [
  ['Workspace', ['home']],
  ['Scheduling', ['weeklySchedule', 'registeredCourses', 'myExaminations', 'swaps', 'schedulingPreferences', 'standardSchedules', 'examPreparation', 'scheduleActivity']],
  ['Advising & records', ['students', 'advisingStudents', 'advisingRequests', 'myExitExams', 'myGraduationPlan', 'academicHistory', 'wallet', 'financialRecords']],
  ['Administration', ['academicTerms', 'examPeriods', 'courses', 'advisors']]
  ['Scheduling', ['weeklySchedule','registeredCourses','swaps','schedulingPreferences','appointmentBooking','consultationHistory','advisorAppointments','consultationOverview','advisorAvailability','standardSchedules','scheduleActivity']],
  ['Scheduling', ['weeklySchedule', 'registeredCourses', 'swaps', 'schedulingPreferences', 'standardSchedules', 'qualityPolicies', 'scheduleActivity']],
  ['Advising & records', ['students', 'advisingStudents', 'advisingRequests', 'myExitExams', 'myGraduationPlan', 'academicHistory', 'wallet', 'financialRecords']],
  ['Communication', ['messages', 'announcements', 'communicationOversight']],
  ['Administration', ['academicTerms', 'courses', 'advisors']]
];

export function navigationGroupsFor(profile) {
  const pagesByTab = new Map(navigationFor(profile).map(page => [page.tab, page]));
  pagesByTab.delete('weeklySchedule');
  if (staff.includes(profile?.role)) pagesByTab.delete('scheduleActivity');
  if (profile?.role === 'Student' && profile.student?.studentType === 'Advising') {
    pagesByTab.delete('myExitExams');
    pagesByTab.delete('myGraduationPlan');
    pagesByTab.delete('financialRecords');
    pagesByTab.delete('schedulingPreferences');
  }
  return navigationGroups.map(([label, tabs]) => ({ label, pages: tabs.map(tab => pagesByTab.get(tab)).filter(Boolean) }))
    .filter(group => group.pages.length);
}
