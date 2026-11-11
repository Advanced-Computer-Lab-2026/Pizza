import test from 'node:test';
import assert from 'node:assert/strict';
import {
  swapStatuses, swapStatusInfo, statusCounts, filterByStatus, groupList, termLabel,
  requestSummary, relationLabel, groupRoleLabel, formatDateTime, canWithdraw, withdrawConfirmation
} from '../src/swapRequestFormat.js';

// REQ 38 display helpers.

const request = (status, extra = {}) => ({ id: status, status, relation: 'Submitted', currentGroup: '1', desiredGroups: ['2', '3'], ...extra });
const requests = [request('Open'), request('Completed', { outcome: { fromGroup: '1', toGroup: '2' } }),
  request('Withdrawn'), request('Expired'), request('Expired', { id: 'e2' })];

test('REQ38 defines exactly the four statuses, each with a distinct badge and explanation', () => {
  assert.deepEqual(swapStatuses, ['Open', 'Completed', 'Withdrawn', 'Expired']);
  const badges = swapStatuses.map(status => swapStatusInfo[status].badge);
  assert.equal(new Set(badges).size, 4);
  for (const status of swapStatuses) assert.ok(swapStatusInfo[status].hint.length > 10);
});

test('REQ38 counts and filters requests by status', () => {
  assert.deepEqual(statusCounts(requests), { Open: 1, Completed: 1, Withdrawn: 1, Expired: 2 });
  assert.deepEqual(statusCounts([]), { Open: 0, Completed: 0, Withdrawn: 0, Expired: 0 });
  assert.equal(filterByStatus(requests, 'All').length, 5);
  assert.deepEqual(filterByStatus(requests, 'Expired').map(item => item.id), ['Expired', 'e2']);
  assert.deepEqual(filterByStatus(requests, 'Open').map(item => item.status), ['Open']);
});

test('REQ38 summarises each status from the student\'s point of view', () => {
  assert.equal(requestSummary(request('Open')), 'You asked to move from Group 1 to Group 2, Group 3.');
  assert.equal(requestSummary(requests[1]), 'Your swap was completed: you moved from Group 1 into Group 2.');
  assert.equal(requestSummary(request('Completed', { outcome: { fromGroup: '1', toGroup: null } })),
    'Your swap was completed: you moved from Group 1 into one of your desired groups (Group 2, Group 3).');
  assert.match(requestSummary(request('Withdrawn')), /^You withdrew/);
  assert.equal(requestSummary(request('Withdrawn', { note: 'Closed automatically.' })), 'Your request to move from Group 1 to Group 2, Group 3 was closed.');
  assert.match(requestSummary(request('Expired')), /expired without being completed/);
  assert.equal(requestSummary(request('Completed', { relation: 'CompletedByYou', currentGroup: '3', desiredGroups: ['1'],
    outcome: { fromGroup: '1', toGroup: '3' } })), "You completed another student's request and moved from Group 1 into Group 3.");
});

test('REQ38 labels relation, groups and terms', () => {
  assert.equal(relationLabel(request('Open')), 'Submitted by you');
  assert.equal(relationLabel(request('Completed', { relation: 'CompletedByYou' })), 'Completed by you');
  assert.equal(groupRoleLabel(request('Open'), { role: 'Current' }), 'Your group when you submitted');
  assert.equal(groupRoleLabel(request('Open'), { role: 'Desired' }), 'Desired group');
  assert.equal(groupRoleLabel({ relation: 'CompletedByYou' }, { role: 'Current' }), "Requester's group — you moved here");
  assert.equal(groupList([]), 'None');
  assert.equal(termLabel({ termCode: 'W2026', season: 'Winter', year: 2026 }), 'Winter 2026 (W2026)');
  assert.equal(termLabel(null), 'Unknown term');
  assert.equal(formatDateTime(null), null);
  assert.equal(formatDateTime('not a date'), null);
  assert.ok(formatDateTime('2026-09-05T10:00:00.000Z'));
});

test('REQ39 only the student\'s own open request offers withdrawal', () => {
  assert.equal(canWithdraw(request('Open')), true);
  for (const status of ['Completed', 'Withdrawn', 'Expired']) assert.equal(canWithdraw(request(status)), false, status);
  assert.equal(canWithdraw(request('Open', { relation: 'CompletedByYou' })), false, 'a request completed by the student is not theirs');
  assert.equal(canWithdraw(null), false);
  assert.equal(canWithdraw(undefined), false);
});

test('REQ39 withdrawal confirmation names the groups and explains the effect', () => {
  const text = withdrawConfirmation(request('Open'));
  assert.match(text, /^Withdraw your request to move from Group 1 to Group 2, Group 3\?/);
  assert.match(text, /no longer be able to complete it/);
  assert.match(text, /before the swap deadline/);
});
