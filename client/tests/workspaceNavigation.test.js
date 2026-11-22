import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationFor, navigationGroupsFor, homeLinksFor, canAccessPage } from '../src/workspaceNavigation.js';

const profile = (role, studentType) => ({ role, ...(studentType ? { student: { studentType } } : {}) });
const tabs = account => navigationFor(account).map(page => page.tab);

test('coordinators only see the academic tools authorized by the existing backend', () => {
  const account = profile('Coordinator');
  assert.ok(tabs(account).includes('pendingWorkDashboard'));
  assert.equal(canAccessPage(account, 'pendingWorkDashboard'), true);
  for (const page of ['courses', 'academicTerms', 'createOffering', 'offerings']) assert.equal(canAccessPage(account, page), false);
});

test('administrator navigation omits coordinator-only templates and student-only tools', () => {
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'students', 'financialRecords', 'scheduleActivity', 'courses', 'academicTerms', 'advisors', 'notifications']);
  assert.equal(canAccessPage(profile('Administrator'), 'standardSchedules'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'pendingWorkDashboard'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'advisingDraft'), false);
});

test('student navigation respects normal versus advising access', () => {
  assert.deepEqual(tabs(profile('Student', 'Normal')), ['home', 'registeredCourses', 'swaps', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'wallet', 'academicHistory', 'schedulingPreferences', 'myExitExams', 'myGraduationPlan', 'financialRecords', 'advisingRequests', 'notifications']);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'wallet'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'myGraduationPlan'), true);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'myGraduationPlan'), false);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'submittedGraduationPlans'), false);
  assert.equal(canAccessPage(profile('Student', 'Advising'), 'pendingWorkDashboard'), false);
});

test('normal students get separate course and swap links in the sidebar and on Home', () => {
  const normal = profile('Student', 'Normal');
  assert.deepEqual(homeLinksFor(normal).map(page => page.tab), ['registeredCourses', 'swaps']);
  assert.deepEqual(navigationGroupsFor(normal).flatMap(group => group.pages.map(page => page.tab)), ['home', 'registeredCourses', 'swaps']);
  assert.equal(canAccessPage(normal, 'weeklySchedule'), false);
  for (const account of [profile('Student', 'Advising'), profile('Advisor'), profile('Coordinator'), profile('Administrator')]) {
    assert.equal(canAccessPage(account, 'weeklySchedule'), true);
    assert.equal(canAccessPage(account, 'registeredCourses'), false);
    assert.equal(canAccessPage(account, 'swaps'), false);
  }
});

test('home shortcuts follow role permissions and keep profile outside the sidebar', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.ok(homeLinksFor(account).length >= 2);
    assert.ok(homeLinksFor(account).every(page => canAccessPage(account, page.tab)));
    assert.equal(tabs(account).includes('profile'), false);
    assert.equal(canAccessPage(account, 'profile'), true);
  }
  assert.deepEqual(tabs(profile('Advisor')), ['home', 'weeklySchedule', 'advisingStudents', 'exitExams', 'submittedGraduationPlans', 'advisingRequests', 'notifications']);
  assert.equal(canAccessPage(profile('Advisor'), 'submittedGraduationPlans'), true);
  assert.equal(canAccessPage(profile('Advisor'), 'pendingWorkDashboard'), false);
  assert.equal(canAccessPage(profile('Coordinator'), 'submittedGraduationPlans'), true);
  assert.equal(canAccessPage(profile('Coordinator'), 'pendingWorkDashboard'), true);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'pendingWorkDashboard'), false);
  assert.deepEqual(navigationFor(null), []);
});

test('notifications stay available to all accounts through the header without a sidebar entry', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.equal(canAccessPage(account, 'notifications'), true);
    assert.ok(navigationGroupsFor(account).every(group => group.pages.every(page => page.tab !== 'notifications')));
  }
});
