
import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationFor, navigationGroupsFor, canAccessPage } from '../src/workspaceNavigation.js';

const profile = (role, studentType) => ({ role, ...(studentType ? { student: { studentType } } : {}) });
const tabs = account => navigationFor(account).map(page => page.tab);

test('coordinators only see the academic tools authorized by the existing backend', () => {
  const account = profile('Coordinator');
  for (const page of ['courses', 'academicTerms', 'createOffering', 'offerings']) assert.equal(canAccessPage(account, page), false);
});

test('administrator navigation omits coordinator-only templates and student-only tools', () => {
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'consultationOverview', 'students', 'financialRecords', 'scheduleActivity', 'courses', 'academicTerms', 'appointmentPolicies', 'advisors', 'notifications']);
  assert.equal(canAccessPage(profile('Administrator'), 'standardSchedules'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'advisingDraft'), false);
});

test('student navigation respects normal versus advising access', () => {
  assert.deepEqual(tabs(profile('Student', 'Normal')), ['home', 'registeredCourses', 'swaps', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'registeredCourses', 'wallet', 'academicHistory', 'schedulingPreferences', 'appointmentBooking', 'consultationHistory', 'consultationFollowUps', 'myExitExams', 'myGraduationPlan', 'financialRecords', 'advisingRequests', 'notifications']);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'wallet'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'myGraduationPlan'), true);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'myGraduationPlan'), false);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'submittedGraduationPlans'), false);
});

test('normal students get separate course and swap links in the sidebar', () => {
  const normal = profile('Student', 'Normal');
  assert.deepEqual(navigationGroupsFor(normal).flatMap(group => group.pages.map(page => page.tab)), ['home', 'registeredCourses', 'swaps']);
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
  assert.deepEqual(tabs(profile('Advisor')), ['home', 'weeklySchedule', 'advisorAppointments', 'consultationFollowUps', 'advisingStudents', 'advisorAvailability', 'submittedGraduationPlans', 'advisingRequests', 'notifications']);
  assert.equal(canAccessPage(profile('Advisor'), 'submittedGraduationPlans'), true);
  assert.equal(canAccessPage(profile('Coordinator'), 'submittedGraduationPlans'), true);
  assert.deepEqual(navigationFor(null), []);
});

test('REQ153–155 follow-up and oversight have distinct role navigation', () => {
  for (const account of [profile('Advisor'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'consultationFollowUps'), true);
    assert.equal(canAccessPage(account, 'consultationOverview'), false);
    assert.ok(navigationGroupsFor(account).flatMap(group => group.pages).some(page => page.tab === 'consultationFollowUps'));
  }
  for (const role of ['Coordinator', 'Administrator']) {
    assert.equal(canAccessPage(profile(role), 'consultationFollowUps'), false);
    assert.equal(canAccessPage(profile(role), 'consultationOverview'), true);
  }
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'consultationFollowUps'), false);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'consultationOverview'), false);
});

test('Advisor availability is available only to Advisors', () => {
  assert.equal(canAccessPage(profile('Advisor'), 'advisorAvailability'), true);
  for (const account of [profile('Student', 'Normal'), profile('Student', 'Advising'), profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'advisorAvailability'), false);
  }
});

test('global appointment policies are available to Coordinators and Administrators only', () => {
  for (const role of ['Coordinator', 'Administrator']) {
    assert.equal(canAccessPage(profile(role), 'appointmentPolicies'), true);
    assert.ok(navigationGroupsFor(profile(role)).flatMap(group => group.pages).some(page => page.tab === 'appointmentPolicies'));
  }
  for (const account of [profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'appointmentPolicies'), false);
  }
});

test('notifications stay available to all accounts through the header without a sidebar entry', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'notifications'), true);
    assert.ok(navigationGroupsFor(account).every(group => group.pages.every(page => page.tab !== 'notifications')));
  }
});
