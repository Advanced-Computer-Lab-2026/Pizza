import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationFor, homeLinksFor, canAccessPage } from '../src/workspaceNavigation.js';

const profile = (role, studentType) => ({ role, ...(studentType ? { student: { studentType } } : {}) });
const tabs = account => navigationFor(account).map(page => page.tab);

test('coordinators only see the academic tools authorized by the existing backend', () => {
  const account = profile('Coordinator');
  assert.deepEqual(tabs(account), ['home', 'weeklySchedule', 'students', 'standardSchedules', 'advisors', 'notifications']);
  for (const page of ['courses', 'academicTerms', 'createOffering', 'offerings']) assert.equal(canAccessPage(account, page), false);
});

test('administrator navigation omits coordinator-only templates and student-only tools', () => {
  assert.deepEqual(tabs(profile('Administrator')), ['home', 'weeklySchedule', 'students', 'courses', 'academicTerms', 'advisors', 'notifications']);
  assert.equal(canAccessPage(profile('Administrator'), 'standardSchedules'), false);
  assert.equal(canAccessPage(profile('Administrator'), 'advisingDraft'), false);
});

test('student navigation respects normal versus advising access', () => {
  assert.deepEqual(tabs(profile('Student', 'Normal')), ['home', 'weeklySchedule', 'notifications']);
  assert.deepEqual(tabs(profile('Student', 'Advising')), ['home', 'weeklySchedule', 'wallet', 'academicHistory', 'schedulingPreferences', 'notifications']);
  assert.equal(canAccessPage(profile('Student', 'Normal'), 'wallet'), false);
});

test('home shortcuts follow role permissions and keep profile outside the sidebar', () => {
  for (const account of [profile('Administrator'), profile('Coordinator'), profile('Advisor'), profile('Student', 'Normal'), profile('Student', 'Advising')]) {
    assert.ok(homeLinksFor(account).length >= 2);
    assert.ok(homeLinksFor(account).every(page => canAccessPage(account, page.tab)));
    assert.equal(tabs(account).includes('profile'), false);
    assert.equal(canAccessPage(account, 'profile'), true);
  }
  assert.deepEqual(tabs(profile('Advisor')), ['home', 'weeklySchedule', 'advisingStudents', 'notifications']);
  assert.deepEqual(navigationFor(null), []);
});
