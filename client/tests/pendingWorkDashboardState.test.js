import test from 'node:test';
import assert from 'node:assert/strict';
import { localDateLabel, pendingWorkViewState, requestTypeLabel, workflowStatusLabel } from '../src/pendingWorkDashboardState.js';
import { canAccessPage, navigationFor } from '../src/workspaceNavigation.js';

test('pending-work page has distinct loading, empty, error, and ready states', () => {
  assert.equal(pendingWorkViewState({ loading: true, error: '', data: null }), 'loading');
  assert.equal(pendingWorkViewState({ loading: false, error: '', data: { totals: { students: 0 } } }), 'empty');
  assert.equal(pendingWorkViewState({ loading: false, error: 'offline', data: null }), 'error');
  assert.equal(pendingWorkViewState({ loading: false, error: '', data: { totals: { students: 1 } } }), 'ready');
});

test('dashboard labels use the workflow and request types already stored by the server', () => {
  assert.equal(workflowStatusLabel('ReadyForReview'), 'Ready for student review');
  assert.equal(workflowStatusLabel('AwaitingPaymentChoice'), 'Awaiting payment choice');
  assert.equal(workflowStatusLabel('Processed'), 'Processed');
  assert.equal(requestTypeLabel('WholeSwap'), 'Group swap');
  assert.equal(requestTypeLabel('MandatoryRemoval'), 'Mandatory course removal');
  assert.equal(localDateLabel(null), 'Not recorded');
  assert.equal(localDateLabel('invalid'), 'Not recorded');
});

test('REQ 122 navigation is available to Coordinators only', () => {
  for (const profile of [
    { role: 'Coordinator' },
    { role: 'Advisor' },
    { role: 'Administrator' },
    { role: 'Student', student: { studentType: 'Normal' } },
    { role: 'Student', student: { studentType: 'Advising' } }
  ]) {
    const canView = profile.role === 'Coordinator';
    assert.equal(canAccessPage(profile, 'pendingWorkDashboard'), canView);
    assert.equal(navigationFor(profile).some(page => page.tab === 'pendingWorkDashboard'), canView);
  }
});
