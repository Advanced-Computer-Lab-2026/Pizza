const staff = ['Administrator', 'Coordinator'];
const pages = [
  { tab: 'home', label: 'Home', icon: 'home', roles: ['Student', 'Advisor', ...staff] },
  { tab: 'weeklySchedule', label: 'Weekly schedules', studentLabel: 'My weekly schedule', icon: 'calendar', roles: ['Student', 'Advisor', ...staff], excludeNormal: true },
  { tab: 'registeredCourses', label: 'Registered courses', icon: 'book', normalOnly: true },
  { tab: 'swaps', label: 'Swaps', icon: 'swap', normalOnly: true },
  { tab: 'wallet', label: 'My wallet', icon: 'wallet', advisingOnly: true },
  { tab: 'academicHistory', label: 'My academic history', icon: 'book', advisingOnly: true },
  { tab: 'schedulingPreferences', label: 'Scheduling preferences', icon: 'clock', advisingOnly: true },
  { tab: 'myExitExams', label: 'My exit-exam requests', icon: 'book', advisingOnly: true },
  { tab: 'myGraduationPlan', label: 'My graduation plan', icon: 'book', advisingOnly: true },
  { tab: 'advisingStudents', label: 'Advising students', icon: 'people', roles: ['Advisor'] },
  { tab: 'exitExams', label: 'Exit-exam requests', icon: 'book', roles: ['Advisor', 'Coordinator'] },
  { tab: 'submittedGraduationPlans', label: 'Graduation plans', icon: 'book', roles: ['Advisor', 'Coordinator'] },
  { tab: 'pendingWorkDashboard', label: 'Pending work', icon: 'people', roles: ['Coordinator'] },
  { tab: 'students', label: 'Students', icon: 'people', roles: staff },
  { tab: 'financialRecords', label: 'Extra-hours financial records', studentLabel: 'My extra-hours financial history', icon: 'wallet', roles: staff, includeAdvising: true },
  { tab: 'scheduleActivity', label: 'Schedule activity history', icon: 'clock', roles: staff },
  { tab: 'standardSchedules', label: 'Standard schedules', icon: 'grid', roles: ['Coordinator'] },
  { tab: 'courses', label: 'Course catalogue', icon: 'book', roles: ['Administrator'] },
  { tab: 'academicTerms', label: 'Academic terms', icon: 'calendar', roles: ['Administrator'] },
  { tab: 'advisors', label: 'Advisors', icon: 'people', roles: staff },
  { tab: 'advisingRequests', label: 'Advising requests', icon: 'book', roles: ['Advisor', 'Coordinator'], requestPage: true },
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

export function homeLinksFor(profile) {
  const targets = profile.role === 'Administrator' ? ['courses', 'academicTerms', 'students']
    : profile.role === 'Coordinator' ? ['pendingWorkDashboard', 'students', 'submittedGraduationPlans', 'standardSchedules', 'advisors']
      : profile.role === 'Advisor' ? ['advisingStudents', 'submittedGraduationPlans', 'weeklySchedule', 'notifications']
        : isNormalStudent(profile) ? ['registeredCourses', 'swaps']
          : profile.student?.studentType === 'Advising' ? ['weeklySchedule', 'myGraduationPlan', 'schedulingPreferences', 'academicHistory']
            : ['weeklySchedule', 'notifications'];
  return navigationFor(profile).filter(page => targets.includes(page.tab)).sort((a, b) => targets.indexOf(a.tab) - targets.indexOf(b.tab));
}

const navigationGroups = [
  ['Workspace', ['home', 'pendingWorkDashboard']],
  ['Scheduling', ['weeklySchedule', 'registeredCourses', 'swaps', 'schedulingPreferences', 'standardSchedules', 'scheduleActivity']],
  ['Advising & records', ['students', 'advisingStudents', 'advisingRequests', 'exitExams', 'myExitExams', 'submittedGraduationPlans', 'myGraduationPlan', 'academicHistory', 'wallet', 'financialRecords']],
  ['Administration', ['academicTerms', 'courses', 'advisors']]
];

export function navigationGroupsFor(profile) {
  const pagesByTab = new Map(navigationFor(profile).map(page => [page.tab, page]));
  return navigationGroups.map(([label, tabs]) => ({ label, pages: tabs.map(tab => pagesByTab.get(tab)).filter(Boolean) }))
    .filter(group => group.pages.length);
}
