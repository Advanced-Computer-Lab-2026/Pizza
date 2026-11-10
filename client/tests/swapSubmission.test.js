import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleGroup, keepEligible, submitBlocker, reviewSummary, activeRequestSummary } from '../src/swapSubmission.js';

// REQ 35 desired-group selection helpers.

test('REQ35 toggles desired groups without duplicates and keeps them sorted', () => {
  assert.deepEqual(toggleGroup([], 3), [3]);
  assert.deepEqual(toggleGroup([3], 2), [2, 3]);
  assert.deepEqual(toggleGroup([2, 3], 3), [2]);
  assert.deepEqual(toggleGroup(toggleGroup([2], 2), 2), [2]);
});

test('REQ35 drops selections that are no longer eligible', () => {
  assert.deepEqual(keepEligible([2, 3, 9], [{ groupNumber: 3 }, { groupNumber: 2 }]), [2, 3]);
  assert.deepEqual(keepEligible([2], []), []);
});

test('REQ35 explains why a request cannot be submitted', () => {
  const open = { canSubmit: true, reason: null };
  assert.equal(submitBlocker({ submission: undefined }), 'Swap request details are still loading.');
  assert.equal(submitBlocker({ submission: { canSubmit: false, reason: 'The deadline has passed.' }, selected: [2] }), 'The deadline has passed.');
  assert.equal(submitBlocker({ submission: open, selected: [] }), 'Select at least one desired group.');
  assert.equal(submitBlocker({ submission: open, selected: [1], currentGroup: 1 }), 'Your current group cannot be a desired group.');
  assert.equal(submitBlocker({ submission: open, selected: [2], currentGroup: 1, submitting: true }), 'Your request is being submitted.');
  assert.equal(submitBlocker({ submission: open, selected: [2, 3], currentGroup: 1 }), null);
});

test('REQ35 summarises the request before and after submission', () => {
  assert.match(reviewSummary(1, [2]), /^You are asking to move from Group 1 to Group 2\./);
  assert.match(reviewSummary(1, [2, 3]), /to any of Group 2, Group 3\./);
  assert.equal(activeRequestSummary({ currentGroup: '1', desiredGroups: ['2', '3'] }), 'Your open request asks to move from Group 1 to Group 2, Group 3.');
  assert.equal(activeRequestSummary(null), '');
});
