import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPage, homeLinksFor, navigationFor } from '../src/workspaceNavigation.js';

const profile = role => ({ role });

test('submitted graduation plans are available to Advisors and Coordinators only', () => {
  for (const role of ['Advisor', 'Coordinator']) {
    const account = profile(role);
    assert.ok(navigationFor(account).some(page => page.tab === 'submittedGraduationPlans'));
    assert.equal(canAccessPage(account, 'submittedGraduationPlans'), true);
    assert.ok(homeLinksFor(account).some(page => page.tab === 'submittedGraduationPlans'));
  }
  for (const role of ['Student', 'Administrator']) {
    assert.equal(canAccessPage(profile(role), 'submittedGraduationPlans'), false);
    assert.equal(navigationFor(profile(role)).some(page => page.tab === 'submittedGraduationPlans'), false);
  }
});
