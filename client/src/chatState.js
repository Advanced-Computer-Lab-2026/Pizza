// Pure helpers for the private advising chat (REQ 156, 157, 158, 162).
// Kept free of React so they can be unit tested with node:test.

export const MESSAGE_MAX_LENGTH = 4000;
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'png', 'jpg', 'jpeg'];
export const ATTACHMENT_ACCEPT = ATTACHMENT_EXTENSIONS.map(extension => '.' + extension).join(',');
const PREVIEWABLE = new Set(['application/pdf', 'image/png', 'image/jpeg']);

export function newClientMessageId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

// Server ids are MongoDB ObjectIds (same-length hex), so string order is chronological.
const compareIds = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Merges server messages into the current list: no duplicates (by id, or by clientMessageId for
// optimistic copies), chronological, with still-pending local messages kept at the end.
export function mergeMessages(current, incoming) {
  const byId = new Map();
  const pendingByClientId = new Map();
  for (const message of current) {
    if (message.id) byId.set(message.id, message);
    else pendingByClientId.set(message.clientMessageId, message);
  }
  for (const message of incoming) {
    if (!message?.id) continue;
    const previous = byId.get(message.id);
    // Never lose a read receipt that arrived before a stale copy of the message.
    byId.set(message.id, previous?.readAt && !message.readAt ? { ...message, readAt: previous.readAt } : message);
    if (message.clientMessageId) pendingByClientId.delete(message.clientMessageId);
  }
  const confirmed = [...byId.values()].sort((a, b) => compareIds(a.id, b.id));
  const pending = [...pendingByClientId.values()].sort((a, b) => (a.localCreatedAt || 0) - (b.localCreatedAt || 0));
  return [...confirmed, ...pending];
}

export function pendingMessage({ clientMessageId, body, sender, senderRole, attachmentName }) {
  return {
    id: null, clientMessageId, sender, senderRole, body,
    kind: attachmentName ? 'Attachment' : 'Text',
    attachments: attachmentName ? [{ id: null, name: attachmentName }] : [],
    createdAt: new Date().toISOString(), localCreatedAt: Date.now(), readAt: null, state: 'sending'
  };
}

export function markPendingFailed(messages, clientMessageId, error) {
  return messages.map(message => !message.id && message.clientMessageId === clientMessageId
    ? { ...message, state: 'failed', error: error || 'Not sent.' } : message);
}

export function markPendingSending(messages, clientMessageId) {
  return messages.map(message => !message.id && message.clientMessageId === clientMessageId
    ? { ...message, state: 'sending', error: undefined } : message);
}

export function removePending(messages, clientMessageId) {
  return messages.filter(message => message.id || message.clientMessageId !== clientMessageId);
}

// REQ 157: applies a read receipt — the reader has read the OTHER participant's messages up to an id.
export function applyReadReceipt(messages, { readerId, upToMessageId, readAt }) {
  return messages.map(message => message.id && message.sender !== readerId && !message.readAt &&
    compareIds(message.id, upToMessageId) <= 0 ? { ...message, readAt } : message);
}

// Delivery state of one of the viewer's own messages. Delivery is never treated as reading.
export function messageStatus(message) {
  if (!message.id) return message.state === 'failed' ? 'failed' : 'sending';
  return message.readAt ? 'read' : 'sent';
}

export const unreadIncoming = (messages, viewerId) =>
  messages.filter(message => message.id && message.sender !== viewerId && !message.readAt);

export function latestIncomingUnreadId(messages, viewerId) {
  const unread = unreadIncoming(messages, viewerId);
  return unread.length ? unread[unread.length - 1].id : null;
}

export const lastConfirmedId = messages => [...messages].reverse().find(message => message.id)?.id || null;

// REQ 162: most recent activity first; students without messages follow alphabetically.
export function sortInbox(items) {
  return [...items].sort((a, b) => {
    const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : -Infinity;
    const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : -Infinity;
    if (timeA !== timeB) return timeB - timeA;
    return (a.student?.fullName || '').localeCompare(b.student?.fullName || '');
  });
}

// Applies a live `conversation:updated` event. Returns null when the conversation is not listed
// (the caller should then reload the inbox from the server).
export function applyConversationUpdate(items, update) {
  const index = items.findIndex(item => item.conversationId === update.conversationId);
  if (index < 0) return null;
  const next = [...items];
  next[index] = {
    ...next[index],
    ...(update.lastMessage ? { lastMessage: update.lastMessage, lastMessageAt: update.lastMessageAt } : {}),
    ...(Number.isFinite(update.unreadCount) ? { unreadCount: update.unreadCount } : {})
  };
  return sortInbox(next);
}

export const totalUnread = items => items.reduce((sum, item) => sum + (item.unreadCount || 0), 0);

// Client-side pre-check (the server re-validates type, content and size).
export function attachmentProblem(file) {
  if (!file) return 'Choose a file to share.';
  const extension = (file.name || '').includes('.') ? file.name.split('.').pop().toLowerCase() : '';
  if (!ATTACHMENT_EXTENSIONS.includes(extension)) {
    return 'Only PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text (.txt), PNG or JPEG files can be shared.';
  }
  if (!file.size) return 'The selected file is empty.';
  if (file.size > ATTACHMENT_MAX_BYTES) return 'Attachments must be 10 MB or smaller.';
  return '';
}

export const canPreviewAttachment = attachment => PREVIEWABLE.has(attachment?.mimeType);

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CAIRO = 'Africa/Cairo';
const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO, hour: '2-digit', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: CAIRO, day: 'numeric', month: 'short' });

const validDate = value => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

export const dayKey = value => (validDate(value) ? dayKeyFormat.format(validDate(value)) : '');
export const formatMessageTime = value => (validDate(value) ? timeFormat.format(validDate(value)) : '');

export function formatDayLabel(value, now = new Date()) {
  const date = validDate(value);
  if (!date) return '';
  const key = dayKey(date);
  if (key === dayKey(now)) return 'Today';
  if (key === dayKey(new Date(now.getTime() - 86400000))) return 'Yesterday';
  return dayFormat.format(date);
}

// Short inbox timestamp: time today, otherwise the date.
export function formatInboxTime(value, now = new Date()) {
  const date = validDate(value);
  if (!date) return '';
  return dayKey(date) === dayKey(now) ? formatMessageTime(date) : shortDayFormat.format(date);
}

// Groups messages into day sections for date separators.
export function groupByDay(messages) {
  const groups = [];
  for (const message of messages) {
    const key = dayKey(message.createdAt) || 'pending';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.messages.push(message);
    else groups.push({ key, date: message.createdAt, messages: [message] });
  }
  return groups;
}

export function initials(name) {
  const parts = String(name || '').replace(/^(dr|prof)\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map(part => part[0]).join('') || '?').toUpperCase();
}
