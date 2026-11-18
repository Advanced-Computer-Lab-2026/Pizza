import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSubmitGraduationDecision, graduationDecisionHistory, graduationDecisionPayload
} from '../src/graduationPlanDecisionUi.js';

const submittedPlan = { id: 'plan-1', status: 'Submitted', version: 7 };

test('Coordinator accept and reject payloads match the decision API contract', () => {
  assert.deepEqual(graduationDecisionPayload(submittedPlan, 'Accepted', '  Reviewed and approved.  '), {
    status: 'Accepted', responseNote: 'Reviewed and approved.', expectedVersion: 7
  });
  assert.deepEqual(graduationDecisionPayload(submittedPlan, 'Rejected', ' Please correct the course placement. '), {
    status: 'Rejected', responseNote: 'Please correct the course placement.', expectedVersion: 7
  });
});

test('decision note and state validation prevent invalid requests', () => {
  assert.equal(graduationDecisionPayload(submittedPlan, 'Accepted', '  '), null);
  assert.equal(graduationDecisionPayload(submittedPlan, 'Rejected', 'x'.repeat(2001)), null);
  assert.equal(graduationDecisionPayload({ ...submittedPlan, version: undefined }, 'Rejected', 'Revise this.'), null);
  assert.equal(graduationDecisionPayload({ ...submittedPlan, status: 'Accepted' }, 'Rejected', 'Revise this.'), null);
  assert.equal(graduationDecisionPayload(submittedPlan, 'Draft', 'Revise this.'), null);
});

test('decision buttons require Coordinator role, Submitted status, a note, and idle state', () => {
  assert.equal(canSubmitGraduationDecision({ role: 'Coordinator', status: 'Submitted', busy: false, responseNote: 'Approved.' }), true);
  for (const input of [
    { role: 'Advisor', status: 'Submitted', busy: false, responseNote: 'Note' },
    { role: 'Student', status: 'Submitted', busy: false, responseNote: 'Note' },
    { role: 'Administrator', status: 'Submitted', busy: false, responseNote: 'Note' },
    { role: 'Coordinator', status: 'Accepted', busy: false, responseNote: 'Note' },
    { role: 'Coordinator', status: 'Draft', busy: false, responseNote: 'Note' },
    { role: 'Coordinator', status: 'Submitted', busy: true, responseNote: 'Note' },
    { role: 'Coordinator', status: 'Submitted', busy: false, responseNote: '   ' },
    { role: 'Coordinator', status: 'Submitted', busy: false, responseNote: 'x'.repeat(2001) }
  ]) assert.equal(canSubmitGraduationDecision(input), false);
});

test('decision history retains status, response note, date and decision-maker for display', () => {
  const history = [{ status: 'Rejected', responseNote: 'Move CSEN1003 to Spring.', decidedAt: '2026-03-02T10:00:00Z', decidedBy: 'coord-1' }];
  assert.deepEqual(graduationDecisionHistory({ decisionHistory: history }), history);
  assert.deepEqual(graduationDecisionHistory({}), []);
});
