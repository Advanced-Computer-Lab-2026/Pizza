import test from 'node:test';
import assert from 'node:assert/strict';
import { exitRequestBody, exitDecisionBody } from '../src/exitExamForm.js';
import { canAccessPage, navigationFor } from '../src/workspaceNavigation.js';

const options = () => ({ canRequest: true, eligibility: { course: { id: 'course-1' } }, selectedPlan: null });
test('108 form: a request sends only the failed course and trimmed explanation', () => {
  assert.deepEqual(exitRequestBody(options(), '  No offering this season.  '), { course: 'course-1', reason: 'No offering this season.' });
});
test('108 form: a supporting draft sends its ID/version without its private contents', () => {
  const data = options(); data.selectedPlan = { id: 'plan-1', version: 3, terms: ['private'] };
  assert.deepEqual(exitRequestBody(data, 'No room after valid placements.'), {
    course: 'course-1', reason: 'No room after valid placements.', planId: 'plan-1', expectedPlanVersion: 3
  });
});
test('108 form: invalid eligibility and missing/oversized explanations cannot produce a submission', () => {
  assert.throws(() => exitRequestBody({ ...options(), canRequest: false }, 'Reason'));
  assert.throws(() => exitRequestBody({ canRequest: true }, 'Reason'));
  for (const value of ['', ' ', null, 'x'.repeat(2001)]) assert.throws(() => exitRequestBody(options(), value));
});
test('109 form: decisions contain an explicit status, required trimmed note and expected version', () => {
  assert.deepEqual(exitDecisionBody({ status: 'Pending', version: 2 }, 'Approved', '  Reviewed.  '), {
    status: 'Approved', responseNote: 'Reviewed.', expectedVersion: 2
  });
  assert.equal(exitDecisionBody({ status: 'Pending', version: 0 }, 'Rejected', 'A valid repeat exists.').status, 'Rejected');
});
test('109 form: decided requests, unsupported statuses and empty notes cannot be submitted', () => {
  for (const status of ['Approved', 'Rejected', 'Withdrawn']) assert.throws(() => exitDecisionBody({ status, version: 0 }, 'Approved', 'Reason'));
  assert.throws(() => exitDecisionBody({ status: 'Pending', version: 0 }, 'Paid', 'Reason'));
  assert.throws(() => exitDecisionBody({ status: 'Pending', version: 0 }, 'Approved', ' '));
});
test('Advisors retain the standalone exit-exam page and Coordinators use Advising requests', () => {
  const advisor = { role: 'Advisor' };
  const coordinator = { role: 'Coordinator' };
  assert.equal(canAccessPage(advisor, 'exitExams'), true);
  assert(navigationFor(advisor).some(page => page.tab === 'exitExams'));
  assert.equal(canAccessPage(coordinator, 'advisingRequests'), true);
  for (const profile of [coordinator, { role: 'Administrator' }, { role: 'Student', student: { studentType: 'Normal' } },
    { role: 'Student', student: { studentType: 'Advising' } }]) {
    assert.equal(canAccessPage(profile, 'exitExams'), false);
    assert(navigationFor(profile).every(page => page.tab !== 'exitExams'));
  }
});
