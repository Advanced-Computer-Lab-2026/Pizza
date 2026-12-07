import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyThreadRead, awaitingLabel, filterThreads, findOpenThread, formatDuration, groupShareable, isCardMessage, threadTone, unresolvedCardIds
} from '../src/chatContext.js';

test('REQ 159/160: only sent card messages with a reference need resolving', () => {
  const messages = [
    { id: 'a', kind: 'RecordCard', reference: { entityType: 'ExtraHourRequest', entityId: '1' } },
    { id: 'b', kind: 'Text', reference: null },
    { id: null, kind: 'ScheduleCard', reference: { entityType: 'Schedule', entityId: '2' } },
    { id: 'c', kind: 'ScheduleCard', reference: { entityType: 'Schedule', entityId: '2' } }
  ];
  assert.equal(isCardMessage(messages[1]), false);
  assert.deepEqual(unresolvedCardIds(messages, { c: { available: true } }), ['a']);
});

test('shareable records are grouped by kind in a fixed order', () => {
  const groups = groupShareable([
    { entityType: 'PaymentTransaction' }, { entityType: 'Schedule' }, { entityType: 'SlotChangeRequest' }, { entityType: 'DeferredCharge' }
  ]);
  assert.deepEqual(groups.map(group => [group.key, group.records.length]), [['Schedule', 1], ['Request', 1], ['Payment', 2]]);
});

test('REQ 161: awaiting labels are phrased for the viewer and resolved threads are filtered', () => {
  const thread = { status: 'AwaitingAdvisor', awaiting: 'Advisor' };
  assert.equal(awaitingLabel(thread, 'Advisor'), 'Awaiting your reply');
  assert.equal(awaitingLabel(thread, 'Student'), 'Awaiting advisor');
  assert.equal(threadTone(thread, 'Advisor'), 'attention');
  assert.equal(awaitingLabel({ status: 'Resolved', awaiting: null }, 'Student'), 'Resolved');
  const threads = [{ id: 1, status: 'Resolved' }, { id: 2, status: 'AwaitingStudent' }];
  assert.deepEqual(filterThreads(threads).map(item => item.id), [2]);
  assert.deepEqual(filterThreads(threads, 'resolved').map(item => item.id), [1]);
  assert.equal(filterThreads(threads, 'all').length, 2);
});

test('REQ 161: finds only the open discussion about a record', () => {
  const reference = { entityType: 'Schedule', entityId: 'x' };
  const threads = [{ id: 'old', status: 'Resolved', reference }, { id: 'open', status: 'AwaitingAdvisor', reference }];
  assert.equal(findOpenThread(threads, reference).id, 'open');
  assert.equal(findOpenThread(threads, { entityType: 'Schedule', entityId: 'y' }), null);
});

test('thread read receipts mark only the listed messages from the other participant', () => {
  const messages = [{ id: '1', sender: 'me', readAt: null }, { id: '2', sender: 'me', readAt: null }, { id: '3', sender: 'them', readAt: null }];
  const result = applyThreadRead(messages, { readerId: 'them', messageIds: ['2', '3'], readAt: 'now' });
  assert.deepEqual(result.map(message => message.readAt), [null, 'now', null]);
});

test('durations read naturally', () => {
  assert.equal(formatDuration(null), '—');
  assert.equal(formatDuration(0.4), '< 1 min');
  assert.equal(formatDuration(45), '45 min');
  assert.equal(formatDuration(90), '1.5 h');
  assert.equal(formatDuration(60 * 72), '3 days');
});
