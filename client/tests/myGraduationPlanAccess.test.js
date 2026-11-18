import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPage, homeLinksFor, navigationFor } from '../src/workspaceNavigation.js';

test('REQ 114 navigation exposes My graduation plan to Advising Students only', () => {
  const advisingStudent = { role: 'Student', student: { studentType: 'Advising' } };
  assert.equal(canAccessPage(advisingStudent, 'myGraduationPlan'), true);
  assert.ok(navigationFor(advisingStudent).some(page => page.tab === 'myGraduationPlan'));
  assert.ok(homeLinksFor(advisingStudent).some(page => page.tab === 'myGraduationPlan'));

  const normalStudent = { role: 'Student', student: { studentType: 'Normal' } };
  assert.equal(canAccessPage(normalStudent, 'myGraduationPlan'), false);
  assert.equal(navigationFor(normalStudent).some(page => page.tab === 'myGraduationPlan'), false);
  assert.equal(homeLinksFor(normalStudent).some(page => page.tab === 'myGraduationPlan'), false);

  for (const profile of [
    { role: 'Advisor' }, { role: 'Coordinator' }, { role: 'Administrator' }
  ]) {
    assert.equal(canAccessPage(profile, 'myGraduationPlan'), false);
    assert.equal(navigationFor(profile).some(page => page.tab === 'myGraduationPlan'), false);
  }
});
