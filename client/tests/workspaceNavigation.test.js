
import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationFor, navigationGroupsFor, canAccessPage } from '../src/workspaceNavigation.js';

const profile = (role, studentType) => ({ role, ...(studentType ? { student: { studentType } } : {}) });
const tabs = account => navigationFor(account).map(page => page.tab);

test('coordinators only see the academic tools authorized by the existing backend', () => {
  const account = profile('Coordinator');
  for (const page of ['courses', 'academicTerms', 'createOffering', 'offerings', 'examPeriods', 'myExaminations']) assert.equal(canAccessPage(account, page), false);
  assert.equal(canAccessPage(account, 'examPreparation'), true);
});

test('administrator navigation omits coordinator-only templates and student-only tools', () => {
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'students', 'financialRecords', 'scheduleActivity', 'courses', 'academicTerms', 'examPeriods', 'advisors', 'notifications']);
  assert.equal(canAccessPage(profile('Administrator'), 'examPreparation'), false);
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'consultationOverview', 'students', 'financialRecords', 'scheduleActivity', 'courses', 'academicTerms', 'advisors', 'notifications']);
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'students', 'financialRecords', 'scheduleActivity', 'courses', 'academicTerms', 'advisors', 'communicationOversight', 'notifications']);
  assert.equal(canAccessPage(profile('Administrator'), 'standardSchedules'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'advisingDraft'), false);
});

test('student navigation respects normal versus advising access', () => {
  assert.deepEqual(tabs(profile('Student', 'Normal')), ['home', 'registeredCourses', 'myExaminations', 'swaps', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'registeredCourses', 'myExaminations', 'wallet', 'academicHistory', 'schedulingPreferences', 'myExitExams', 'myGraduationPlan', 'financialRecords', 'advisingRequests', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Normal')), ['home', 'registeredCourses', 'swaps', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'registeredCourses', 'wallet', 'academicHistory', 'schedulingPreferences', 'appointmentBooking', 'consultationHistory', 'myExitExams', 'myGraduationPlan', 'financialRecords', 'advisingRequests', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'registeredCourses', 'wallet', 'academicHistory', 'schedulingPreferences', 'myExitExams', 'myGraduationPlan', 'financialRecords', 'advisingRequests', 'messages', 'notifications']);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'wallet'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'myGraduationPlan'), true);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'myGraduationPlan'), false);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'submittedGraduationPlans'), false);
});

test('normal students get separate course and swap links in the sidebar', () => {
  const normal = profile('Student', 'Normal');
  assert.deepEqual(navigationGroupsFor(normal).flatMap(group => group.pages.map(page => page.tab)), ['home', 'registeredCourses', 'myExaminations', 'swaps']);
  assert.equal(canAccessPage(normal, 'weeklySchedule'), false);
  for (const account of [profile('Student', 'Advising'), profile('Advisor'), profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'weeklySchedule'), true);
    assert.equal(canAccessPage(account, 'registeredCourses'), account.role === 'Student');
    assert.equal(canAccessPage(account, 'swaps'), false);
  }
});

test('staff can view student schedules without a sidebar entry', () => {
  const hasWeeklyScheduleTab = account => navigationGroupsFor(account)
    .some(group => group.pages.some(page => page.tab === 'weeklySchedule'));

  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Advising')]) {
    assert.equal(hasWeeklyScheduleTab(account), false);
    assert.equal(canAccessPage(account, 'weeklySchedule'), true);
  }
});

test('profiles stay accessible outside the sidebar for every role', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.ok(navigationGroupsFor(account).every(group => group.pages.every(page => page.tab !== 'profile')));
    assert.equal(canAccessPage(account, 'profile'), true);
  }
  assert.deepEqual(tabs(profile('Advisor')), ['home', 'weeklySchedule', 'advisorAppointments', 'advisingStudents', 'advisorAvailability', 'submittedGraduationPlans', 'advisingRequests', 'notifications']);
  assert.deepEqual(tabs(profile('Advisor')), ['home', 'weeklySchedule', 'advisingStudents', 'submittedGraduationPlans', 'advisingRequests', 'messages', 'announcements', 'notifications']);
  assert.equal(canAccessPage(profile('Advisor'), 'submittedGraduationPlans'), true);
  assert.equal(canAccessPage(profile('Coordinator'), 'submittedGraduationPlans'), true);
  assert.deepEqual(navigationFor(null), []);
});

test('consultation follow-up is unavailable and the overview is available only to Administrators', () => {
  for (const account of [profile('Advisor'), profile('Student', 'Advising'), profile('Student', 'Normal'),
    profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'consultationFollowUps'), false);
    assert.equal(canAccessPage(account, 'consultationOverview'), account.role === 'Administrator');
  }
});

test('Advisor availability is available only to Advisors', () => {
  assert.equal(canAccessPage(profile('Advisor'), 'advisorAvailability'), true);
  for (const account of [profile('Student', 'Normal'), profile('Student', 'Advising'), profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'advisorAvailability'), false);
  }
});

test('the appointment policy editor is unavailable to every role', () => {
  for (const account of [profile('Coordinator'), profile('Administrator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'appointmentPolicies'), false);
    assert.ok(navigationGroupsFor(account).every(group => group.pages.every(page => page.tab !== 'appointmentPolicies')));
  }
});

test('notifications stay available to all accounts through the header without a sidebar entry', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'notifications'), true);
    assert.ok(navigationGroupsFor(account).every(group => group.pages.every(page => page.tab !== 'notifications')));
  }
});

test('Messages is available to Advisors and advising students, and Announcements is Advisor-only', () => {
  for (const account of [profile('Advisor'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'messages'), true, account.role);
    assert.deepEqual(navigationGroupsFor(account).find(group => group.label === 'Communication')?.pages.map(page => page.tab), account.role === 'Advisor' ? ['messages', 'announcements'] : ['messages']);
    assert.equal(canAccessPage(account, 'announcements'), account.role === 'Advisor');
  }
  for (const account of [profile('Student', 'Normal'), profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'messages'), false, account.role + (account.student?.studentType || ''));
    assert.equal(canAccessPage(account, 'announcements'), false, account.role + (account.student?.studentType || ''));
    assert.equal(navigationGroupsFor(account).some(group => group.pages.some(page => page.tab === 'messages')), false);
  }
});

test('REQ 167: communication oversight is available only to Administrators', () => {
  const admin = profile('Administrator');
  assert.equal(canAccessPage(admin, 'communicationOversight'), true);
  assert.equal(canAccessPage(admin, 'messages'), false);
  for (const account of [profile('Coordinator'), profile('Advisor'), profile('Student', 'Advising'), profile('Student', 'Normal')]) {
    assert.equal(canAccessPage(account, 'communicationOversight'), false);
    assert.ok(!navigationGroupsFor(account).some(group => group.pages.some(page => page.tab === 'communicationOversight')));
  }
});
