import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyConversationUpdate, applyReadReceipt, attachmentProblem, canPreviewAttachment, formatDayLabel, formatFileSize,
  groupByDay, initials, lastConfirmedId, latestIncomingUnreadId, markPendingFailed, markPendingSending, mergeMessages,
  messageStatus, pendingMessage, removePending, sortInbox, totalUnread, unreadIncoming
} from '../src/chatState.js';

// REQ 156-158, 162 client state rules for the private advising chat.

const me = 'u-me';
const them = 'u-them';
const id = n => 'a'.repeat(23) + n.toString(16);
const message = (n, sender, extra = {}) => ({ id: id(n), sender, body: `m${n}`, createdAt: `2026-12-0${Math.min(n, 9)}T10:00:00Z`, readAt: null, attachments: [], ...extra });

test('REQ156 merging keeps chronological order and never duplicates a message', () => {
  const merged = mergeMessages([message(3, me), message(1, them)], [message(2, them), message(3, me), message(1, them)]);
  assert.deepEqual(merged.map(entry => entry.body), ['m1', 'm2', 'm3']);
});

test('REQ156 an optimistic message is replaced by the saved copy with the same client ID', () => {
  const pending = pendingMessage({ clientMessageId: 'c-1', body: 'hello', sender: me, senderRole: 'Student' });
  assert.equal(messageStatus(pending), 'sending');
  const withPending = [message(1, them), pending];
  const saved = mergeMessages(withPending, [message(2, me, { clientMessageId: 'c-1', body: 'hello' })]);
  assert.deepEqual(saved.map(entry => [entry.body, Boolean(entry.id)]), [['m1', true], ['hello', true]]);
  // A duplicate broadcast after the ack changes nothing.
  assert.equal(mergeMessages(saved, [message(2, me, { clientMessageId: 'c-1', body: 'hello' })]).length, 2);
});

test('REQ156 failed messages can be retried or discarded without touching saved ones', () => {
  const list = [message(1, them), { ...pendingMessage({ clientMessageId: 'c-9', body: 'retry me', sender: me }) }];
  const failed = markPendingFailed(list, 'c-9', 'Network error');
  assert.equal(messageStatus(failed[1]), 'failed');
  assert.equal(failed[1].error, 'Network error');
  assert.equal(messageStatus(markPendingSending(failed, 'c-9')[1]), 'sending');
  assert.deepEqual(removePending(failed, 'c-9').map(entry => entry.body), ['m1']);
  assert.equal(lastConfirmedId(failed), id(1), 'gap-fill cursor ignores unsaved messages');
});

test('REQ157 read receipts mark only the other participant’s messages up to the cursor', () => {
  const list = [message(1, me), message(2, me), message(3, them), message(4, me)];
  const read = applyReadReceipt(list, { readerId: them, upToMessageId: id(2), readAt: 'T' });
  assert.deepEqual(read.map(entry => entry.readAt), ['T', 'T', null, null]);
  assert.deepEqual([read[0], read[1], read[3]].map(messageStatus), ['read', 'read', 'sent'], 'own messages show Read only once read');
  // An older receipt never overwrites an existing read time.
  assert.equal(applyReadReceipt(read, { readerId: them, upToMessageId: id(4), readAt: 'LATER' })[0].readAt, 'T');
});

test('REQ157 unread counts consider only incoming unread messages; delivery is not reading', () => {
  const list = [message(1, them, { readAt: 'T' }), message(2, them), message(3, me), message(4, them)];
  assert.deepEqual(unreadIncoming(list, me).map(entry => entry.body), ['m2', 'm4']);
  assert.equal(latestIncomingUnreadId(list, me), id(4));
  assert.equal(latestIncomingUnreadId([message(1, me)], me), null);
  assert.equal(messageStatus(message(5, me)), 'sent');
  // Merging a stale copy cannot erase a receipt that already arrived.
  const merged = mergeMessages([message(6, me, { readAt: 'T' })], [message(6, me)]);
  assert.equal(merged[0].readAt, 'T');
});

test('REQ162 inbox sorting and live updates', () => {
  const item = (name, conversationId, lastMessageAt, unreadCount = 0) => ({ student: { fullName: name }, conversationId, lastMessageAt, unreadCount });
  const items = sortInbox([item('Zara', null, null), item('Omar', 'c1', '2026-12-01T09:00:00Z', 2), item('Adam', null, null), item('Laila', 'c2', '2026-12-03T09:00:00Z')]);
  assert.deepEqual(items.map(entry => entry.student.fullName), ['Laila', 'Omar', 'Adam', 'Zara']);
  const updated = applyConversationUpdate(items, { conversationId: 'c1', lastMessage: { snippet: 'new' }, lastMessageAt: '2026-12-05T09:00:00Z', unreadCount: 3 });
  assert.deepEqual(updated.map(entry => entry.student.fullName), ['Omar', 'Laila', 'Adam', 'Zara']);
  assert.equal(updated[0].unreadCount, 3);
  assert.equal(totalUnread(updated), 3);
  const read = applyConversationUpdate(updated, { conversationId: 'c1', unreadCount: 0 });
  assert.equal(read[0].lastMessage.snippet, 'new', 'a read-only update keeps the preview');
  assert.equal(read[0].unreadCount, 0);
  assert.equal(applyConversationUpdate(items, { conversationId: 'unknown', unreadCount: 1 }), null, 'unknown conversations trigger a reload');
});

test('REQ158 client-side attachment pre-checks mirror the server rules', () => {
  assert.equal(attachmentProblem({ name: 'plan.PDF', size: 2048 }), '');
  assert.equal(attachmentProblem({ name: 'scan.jpeg', size: 1 }), '');
  assert.match(attachmentProblem({ name: 'run.exe', size: 10 }), /Only PDF/);
  assert.match(attachmentProblem({ name: 'README', size: 10 }), /Only PDF/);
  assert.match(attachmentProblem({ name: 'empty.txt', size: 0 }), /empty/);
  assert.match(attachmentProblem({ name: 'big.pdf', size: 10 * 1024 * 1024 + 1 }), /10 MB/);
  assert.equal(canPreviewAttachment({ mimeType: 'application/pdf' }), true);
  assert.equal(canPreviewAttachment({ mimeType: 'text/plain' }), false);
  assert.deepEqual([formatFileSize(512), formatFileSize(2048), formatFileSize(3 * 1024 * 1024)], ['512 B', '2.0 KB', '3.0 MB']);
});

test('REQ157 history is grouped by Cairo day with readable labels', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  assert.equal(formatDayLabel('2026-12-06T08:00:00Z', now), 'Today');
  assert.equal(formatDayLabel('2026-12-05T08:00:00Z', now), 'Yesterday');
  assert.match(formatDayLabel('2026-11-20T08:00:00Z', now), /20 November 2026/);
  // 23:30 UTC on 5 Dec is already 6 Dec in Cairo.
  const groups = groupByDay([{ createdAt: '2026-12-05T21:00:00Z' }, { createdAt: '2026-12-05T23:30:00Z' }, { createdAt: '2026-12-06T08:00:00Z' }]);
  assert.deepEqual(groups.map(group => group.messages.length), [1, 2]);
  assert.deepEqual([initials('Dr. Sarah Smith'), initials('laila'), initials('')], ['SS', 'L', '?']);
});
