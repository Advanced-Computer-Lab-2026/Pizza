const mongoose = require('mongoose');
const AdvisingMessage = require('../models/AdvisingMessage');
const DiscussionThread = require('../models/DiscussionThread');
const chat = require('./advisingChat');
const context = require('./advisingChatContext');
const { emitToUser } = require('./advisingChatRealtime');

// Feature 4 — contextual cards and request-specific discussion threads (REQ 159, 160, 161). Owner: Zeyad.
//
// Built on Adam's messaging engine: every operation is authorized with `chat.authorizeConversation`
// (current advisor/student assignment) and every message goes through `chat.postMessage`, so cards and
// thread messages are persisted before broadcast and appear in the same history and inbox.
//
// Thread lifecycle: AwaitingAdvisor <-> AwaitingStudent (whoever must reply next) -> Resolved -> reopened.
// It is tracked separately from the formal request decision and never changes the linked record.

const { THREAD_TITLE_MAX } = DiscussionThread;
const { ChatError } = chat;
const THREAD_PAGE = 50;
const RESOLVE_BATCH_MAX = 60;
const READ_BATCH_MAX = 200;
const SEND_LIMIT = 30;
const SEND_WINDOW_MS = 60 * 1000;

const idOf = value => String(value?._id ?? value ?? '');
const sameId = (a, b) => a != null && b != null && idOf(a) === idOf(b);
const isObjectId = chat.isObjectId;

const CATEGORY_LABELS = {
  ExtraHours: 'Extra hours', SlotChange: 'Slot change', MandatoryRemoval: 'Mandatory-course removal',
  Makeup: 'Makeup request', ExitExam: 'Exit exam', GraduationPlan: 'Graduation plan', Payment: 'Payment status',
  DraftSchedule: 'Draft schedule', General: 'General question'
};
const STATUS_LABELS = { AwaitingAdvisor: 'Awaiting advisor', AwaitingStudent: 'Awaiting student', Resolved: 'Resolved' };
const awaitingStatusFor = role => (role === 'Student' ? 'AwaitingAdvisor' : 'AwaitingStudent');

// Small per-user limiter for card/thread posts (Adam's limiter is internal to his send path).
const sendHistory = new Map();
function checkSendRate(userId) {
  const now = Date.now();
  const key = idOf(userId);
  const recent = (sendHistory.get(key) || []).filter(time => now - time < SEND_WINDOW_MS);
  if (recent.length >= SEND_LIMIT) {
    sendHistory.set(key, recent);
    throw new ChatError(429, 'You are sending messages too quickly. Wait a moment and try again.');
  }
  recent.push(now);
  sendHistory.set(key, recent);
}
const resetDiscussionRateLimit = () => sendHistory.clear();

// Translate context errors into the chat error shape used by the routes and the client.
async function asChatError(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof context.ContextError) throw new ChatError(error.status, error.message, error.code);
    throw error;
  }
}

function normalizeTitle(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new ChatError(400, 'The discussion title must be text.');
  const title = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (title.length > THREAD_TITLE_MAX) throw new ChatError(400, `Discussion titles can be at most ${THREAD_TITLE_MAX} characters.`);
  return title;
}

function participantName(ctx, userId) {
  if (sameId(userId, ctx.studentUser._id)) return ctx.studentUser.fullName;
  if (sameId(userId, ctx.advisorUser._id)) return ctx.advisorUser.fullName;
  return 'Former participant';
}

function threadView(thread, ctx, unreadCount = 0, card = null) {
  return {
    id: idOf(thread._id),
    conversationId: idOf(thread.conversation),
    title: thread.title,
    category: thread.category,
    categoryLabel: CATEGORY_LABELS[thread.category] || thread.category,
    status: thread.status,
    statusLabel: STATUS_LABELS[thread.status] || thread.status,
    awaiting: thread.status === 'AwaitingAdvisor' ? 'Advisor' : thread.status === 'AwaitingStudent' ? 'Student' : null,
    reference: thread.reference?.entityType ? { entityType: thread.reference.entityType, entityId: idOf(thread.reference.entityId) } : null,
    card,
    openedByRole: thread.openedByRole,
    openedByName: participantName(ctx, thread.openedBy),
    messageCount: thread.messageCount || 0,
    lastMessageAt: thread.lastMessageAt || null,
    createdAt: thread.createdAt,
    resolvedAt: thread.resolvedAt || null,
    resolvedByName: thread.resolvedBy ? participantName(ctx, thread.resolvedBy) : null,
    reopenCount: thread.reopenCount || 0,
    history: (thread.history || []).map(event => ({
      action: event.action, byRole: event.byRole, byName: participantName(ctx, event.by), at: event.at
    })),
    unreadCount
  };
}

async function unreadByThread(threadIds, userId) {
  if (!threadIds.length) return new Map();
  const rows = await AdvisingMessage.aggregate([
    { $match: { thread: { $in: threadIds }, sender: { $ne: new mongoose.Types.ObjectId(idOf(userId)) }, readAt: null } },
    { $group: { _id: '$thread', count: { $sum: 1 } } }
  ]);
  return new Map(rows.map(row => [idOf(row._id), row.count]));
}

// Real-time nudge to both participants; clients re-read the thread through the authorized API.
function publishThread(ctx, threadId, extra = {}) {
  const payload = { conversationId: idOf(ctx.conversation._id), threadId: idOf(threadId), ...extra };
  for (const participant of [ctx.conversation.studentUser, ctx.conversation.advisor]) {
    try { emitToUser(participant, 'thread:updated', payload); } catch (error) { console.error('thread:updated emit failed:', error.message); }
  }
}

// REQ 161: authorizes access to a thread through its conversation (same 404 for missing and foreign).
async function authorizeThread(user, threadId) {
  if (!isObjectId(idOf(threadId))) throw new ChatError(404, 'This discussion is not available.', 'NOT_FOUND');
  const thread = await DiscussionThread.findById(idOf(threadId)).lean();
  if (!thread) throw new ChatError(404, 'This discussion is not available.', 'NOT_FOUND');
  let ctx;
  try {
    ctx = await chat.authorizeConversation(user, thread.conversation);
  } catch (error) {
    if (error.status === 404) throw new ChatError(404, 'This discussion is not available.', 'NOT_FOUND');
    throw error;
  }
  return { thread, ctx };
}

// Applies the "who replies next" state after a message is stored in a thread.
async function recordThreadMessage(thread, sender, message) {
  const status = awaitingStatusFor(sender.role);
  const at = new Date(message.createdAt);
  const update = {
    $set: { status, lastMessageAt: at },
    $inc: { messageCount: 1 },
    ...(thread.status !== status ? { $push: { history: { action: status, by: sender._id, byRole: sender.role, at } } } : {})
  };
  await DiscussionThread.updateOne({ _id: thread._id, status: { $ne: 'Resolved' } }, update);
  if (!sameId(sender._id, thread.openedBy)) {
    await DiscussionThread.updateOne({ _id: thread._id, firstResponseAt: null }, { $set: { firstResponseAt: at } });
  }
}

// Shared posting path for text and card messages, in the general chat or inside a thread.
async function post(ctx, sender, { kind, body, clientMessageId, reference, thread }) {
  const existing = await AdvisingMessage.findOne({ conversation: ctx.conversation._id, sender: sender._id, clientMessageId }).lean();
  if (existing) return { message: chat.messageView(existing), duplicate: true };
  checkSendRate(sender._id);
  const result = await chat.postMessage({
    context: ctx, sender, kind, body, clientMessageId,
    extraFields: { ...(reference ? { reference } : {}), ...(thread ? { thread: thread._id } : {}) }
  });
  if (thread && !result.duplicate) {
    await recordThreadMessage(thread, sender, result.message);
    publishThread(ctx, thread._id);
  }
  return result;
}

async function openThreadFor(user, threadId) {
  const { thread, ctx } = await authorizeThread(user, threadId);
  if (thread.status === 'Resolved') {
    throw new ChatError(409, 'This discussion is resolved. Reopen it to continue the discussion.', 'THREAD_RESOLVED');
  }
  return { thread, ctx };
}

// ---------- REQ 159 / 160: share cards ----------

async function listShareable(user, conversationId) {
  const ctx = await chat.authorizeConversation(user, conversationId);
  return { records: await asChatError(() => context.listShareable(user, ctx)) };
}

// Posts a RecordCard / ScheduleCard to the general chat, or into a thread when `threadId` is given.
async function shareRecord(user, conversationId, input = {}) {
  const clientMessageId = chat.normalizeClientMessageId(input.clientMessageId);
  const body = chat.normalizeBody(input.body, { required: false });
  const reference = await asChatError(async () => context.normalizeReference(input.reference || input));
  let ctx;
  let thread = null;
  if (input.threadId !== undefined && input.threadId !== null && input.threadId !== '') {
    ({ thread, ctx } = await openThreadFor(user, input.threadId));
    if (!sameId(thread.conversation, conversationId)) throw new ChatError(404, 'This discussion is not available.', 'NOT_FOUND');
  } else {
    ctx = await chat.authorizeConversation(user, conversationId);
  }
  const duplicate = await AdvisingMessage.findOne({ conversation: ctx.conversation._id, sender: user._id, clientMessageId }).lean();
  if (duplicate) return { message: chat.messageView(duplicate), duplicate: true };
  await asChatError(() => context.loadShareable(ctx, user, reference));
  return post(ctx, user, {
    kind: reference.entityType === 'Schedule' ? 'ScheduleCard' : 'RecordCard',
    body, clientMessageId, reference: { entityType: reference.entityType, entityId: reference.entityId }, thread
  });
}

// Live card details for card messages in this conversation, resolved for the current viewer.
async function resolveCards(user, conversationId, input = {}) {
  const ctx = await chat.authorizeConversation(user, conversationId);
  const ids = Array.isArray(input.messageIds) ? [...new Set(input.messageIds.filter(isObjectId))].slice(0, RESOLVE_BATCH_MAX) : [];
  if (!ids.length) return { cards: {} };
  const messages = await AdvisingMessage.find({ _id: { $in: ids }, conversation: ctx.conversation._id, 'reference.entityType': { $exists: true } })
    .select('reference').lean();
  const cache = new Map();
  const cards = {};
  await Promise.all(messages.map(async message => {
    cards[idOf(message._id)] = await context.resolveReference(user, ctx, message.reference, cache);
  }));
  return { cards };
}

async function schedulePreview(user, conversationId, scheduleId) {
  const ctx = await chat.authorizeConversation(user, conversationId);
  return asChatError(() => context.schedulePreview(user, ctx, scheduleId));
}

// ---------- REQ 161: discussion threads ----------

async function listThreads(user, conversationId) {
  const ctx = await chat.authorizeConversation(user, conversationId);
  const threads = await DiscussionThread.find({ conversation: ctx.conversation._id }).sort({ lastMessageAt: -1, _id: -1 }).limit(100).lean();
  const unread = await unreadByThread(threads.map(thread => thread._id), user._id);
  const cache = new Map();
  const views = await Promise.all(threads.map(async thread => threadView(thread, ctx, unread.get(idOf(thread._id)) || 0,
    thread.reference?.entityType ? await context.resolveReference(user, ctx, thread.reference, cache) : null)));
  // Open discussions first (most recent activity first), then resolved ones.
  views.sort((a, b) => (a.status === 'Resolved') - (b.status === 'Resolved') ||
    new Date(b.lastMessageAt || b.createdAt) - new Date(a.lastMessageAt || a.createdAt));
  return {
    threads: views,
    counts: {
      open: views.filter(view => view.status !== 'Resolved').length,
      awaitingYou: views.filter(view => view.awaiting === user.role).length,
      resolved: views.filter(view => view.status === 'Resolved').length,
      unread: views.reduce((sum, view) => sum + view.unreadCount, 0)
    }
  };
}

async function getThread(user, threadId) {
  const { thread, ctx } = await authorizeThread(user, threadId);
  const unread = await unreadByThread([thread._id], user._id);
  const card = thread.reference?.entityType ? await context.resolveReference(user, ctx, thread.reference) : null;
  return { thread: threadView(thread, ctx, unread.get(idOf(thread._id)) || 0, card) };
}

// Opens a discussion, optionally about a shared record, and posts its first message.
async function openThread(user, conversationId, input = {}) {
  const clientMessageId = chat.normalizeClientMessageId(input.clientMessageId);
  const body = chat.normalizeBody(input.body);
  let title = normalizeTitle(input.title);
  const ctx = await chat.authorizeConversation(user, conversationId);
  // A retried request whose first attempt succeeded returns the discussion it already opened.
  const retried = await AdvisingMessage.findOne({ conversation: ctx.conversation._id, sender: user._id, clientMessageId }).lean();
  if (retried?.thread) return { ...(await getThread(user, retried.thread)), message: chat.messageView(retried), duplicate: true };
  if (retried) throw new ChatError(409, 'This message was already sent.', 'CONFLICT');
  const hasReference = input.reference && typeof input.reference === 'object';
  let reference = null;
  let category = 'General';
  if (hasReference) {
    reference = await asChatError(async () => context.normalizeReference(input.reference));
    const doc = await asChatError(() => context.loadShareable(ctx, user, reference));
    category = context.categoryFor(reference.entityType, doc);
    if (!title) title = context.buildCard(user, reference.entityType, doc, ctx).title;
  }
  if (!title) throw new ChatError(400, 'Give the discussion a short title.');
  const conversationKey = idOf(ctx.conversation._id);
  const now = new Date();
  let thread;
  try {
    thread = (await DiscussionThread.create({
      conversation: ctx.conversation._id,
      student: ctx.profile._id,
      studentUser: ctx.conversation.studentUser,
      advisor: ctx.conversation.advisor,
      title, category,
      ...(reference ? { reference, activeKey: `${conversationKey}:${reference.entityType}:${reference.entityId}` } : {}),
      status: awaitingStatusFor(user.role),
      openedBy: user._id,
      openedByRole: user.role,
      history: [{ action: 'Opened', by: user._id, byRole: user.role, at: now }]
    })).toObject();
  } catch (error) {
    if (error.code === 11000) {
      const existing = await DiscussionThread.findOne({ activeKey: `${conversationKey}:${reference.entityType}:${reference.entityId}` }).select('_id').lean();
      throw Object.assign(new ChatError(409, 'An open discussion about this record already exists. Continue it instead.', 'THREAD_EXISTS'),
        { threadId: existing ? idOf(existing._id) : null });
    }
    throw error;
  }
  try {
    const result = await post(ctx, user, {
      kind: reference ? (reference.entityType === 'Schedule' ? 'ScheduleCard' : 'RecordCard') : 'Text',
      body, clientMessageId, reference, thread
    });
    if (result.duplicate) throw new ChatError(409, 'This message was already sent.', 'CONFLICT');
    return { ...(await getThread(user, thread._id)), message: result.message, duplicate: false };
  } catch (error) {
    // Never leave an empty discussion behind if its first message could not be stored.
    await DiscussionThread.deleteOne({ _id: thread._id, messageCount: 0 }).catch(() => {});
    throw error;
  }
}

async function sendThreadMessage(user, threadId, input = {}) {
  const clientMessageId = chat.normalizeClientMessageId(input.clientMessageId);
  const body = chat.normalizeBody(input.body);
  const { thread, ctx } = await authorizeThread(user, threadId);
  const existing = await AdvisingMessage.findOne({ conversation: ctx.conversation._id, sender: user._id, clientMessageId }).lean();
  if (existing) return { message: chat.messageView(existing), duplicate: true };
  if (thread.status === 'Resolved') {
    throw new ChatError(409, 'This discussion is resolved. Reopen it to continue the discussion.', 'THREAD_RESOLVED');
  }
  return post(ctx, user, { kind: 'Text', body, clientMessageId, thread });
}

async function listThreadMessages(user, threadId, { before, limit } = {}) {
  const { thread } = await authorizeThread(user, threadId);
  if (before !== undefined && !isObjectId(before)) throw new ChatError(400, 'Invalid message cursor.');
  let size = THREAD_PAGE;
  if (limit !== undefined) {
    if (!/^\d{1,3}$/.test(String(limit)) || Number(limit) < 1 || Number(limit) > THREAD_PAGE) {
      throw new ChatError(400, `Page size must be between 1 and ${THREAD_PAGE}.`);
    }
    size = Number(limit);
  }
  const rows = await AdvisingMessage.find({ thread: thread._id, ...(before ? { _id: { $lt: before } } : {}) })
    .sort({ _id: -1 }).limit(size + 1).lean();
  return { messages: rows.slice(0, size).reverse().map(chat.messageView), hasMoreBefore: rows.length > size };
}

// Marks only this thread's incoming messages as read (the general-chat receipt covers the whole conversation).
async function markThreadRead(user, threadId, input = {}) {
  const { thread, ctx } = await authorizeThread(user, threadId);
  const upTo = input.upToMessageId;
  if (!isObjectId(upTo)) throw new ChatError(400, 'Choose the latest message you have read.');
  const unread = await AdvisingMessage.find({ thread: thread._id, sender: { $ne: user._id }, readAt: null, _id: { $lte: upTo } })
    .select('_id').sort({ _id: 1 }).limit(READ_BATCH_MAX).lean();
  if (!unread.length) return { updated: 0, readAt: null, unreadCount: await chat.unreadFor(ctx.conversation._id, user._id) };
  const readAt = new Date();
  const ids = unread.map(message => message._id);
  const result = await AdvisingMessage.updateMany({ _id: { $in: ids }, readAt: null }, { $set: { readAt } });
  const unreadCount = await chat.unreadFor(ctx.conversation._id, user._id);
  const payload = { conversationId: idOf(ctx.conversation._id), threadId: idOf(thread._id), readerId: idOf(user._id), messageIds: ids.map(idOf), readAt };
  for (const participant of [ctx.conversation.studentUser, ctx.conversation.advisor]) emitToUser(participant, 'thread:read', payload);
  // Keeps the reader's inbox and navigation unread badges in step (same shape as the messaging engine's event).
  emitToUser(user._id, 'conversation:updated', { conversationId: idOf(ctx.conversation._id), unreadCount });
  return { updated: result.modifiedCount || 0, readAt, unreadCount };
}

async function changeThreadStatus(user, threadId, action) {
  const { thread, ctx } = await authorizeThread(user, threadId);
  const now = new Date();
  let filter;
  let update;
  if (action === 'resolve') {
    if (thread.status === 'Resolved') throw new ChatError(409, 'This discussion is already resolved.', 'CONFLICT');
    filter = { _id: thread._id, status: { $ne: 'Resolved' } };
    update = {
      $set: { status: 'Resolved', resolvedAt: now, resolvedBy: user._id },
      $unset: { activeKey: '' },
      $inc: { resolutionCount: 1 },
      $push: { history: { action: 'Resolved', by: user._id, byRole: user.role, at: now } }
    };
  } else {
    if (thread.status !== 'Resolved') throw new ChatError(409, 'Only a resolved discussion can be reopened.', 'CONFLICT');
    const activeKey = thread.reference?.entityType ? `${idOf(thread.conversation)}:${thread.reference.entityType}:${idOf(thread.reference.entityId)}` : undefined;
    filter = { _id: thread._id, status: 'Resolved' };
    // Reopening asks the other participant to respond.
    update = {
      $set: { status: awaitingStatusFor(user.role), resolvedAt: null, resolvedBy: null, ...(activeKey ? { activeKey } : {}) },
      $inc: { reopenCount: 1 },
      $push: { history: { action: 'Reopened', by: user._id, byRole: user.role, at: now } }
    };
  }
  try {
    const result = await DiscussionThread.updateOne(filter, update);
    if (!result.modifiedCount) throw new ChatError(409, 'This discussion changed. Refresh and try again.', 'CONFLICT');
  } catch (error) {
    if (error.code === 11000) throw new ChatError(409, 'Another open discussion about this record already exists. Continue that one instead.', 'THREAD_EXISTS');
    throw error;
  }
  publishThread(ctx, thread._id, { status: action === 'resolve' ? 'Resolved' : awaitingStatusFor(user.role) });
  return getThread(user, thread._id);
}

const resolveThread = (user, threadId) => changeThreadStatus(user, threadId, 'resolve');
const reopenThread = (user, threadId) => changeThreadStatus(user, threadId, 'reopen');

module.exports = {
  CATEGORY_LABELS,
  STATUS_LABELS,
  listShareable,
  shareRecord,
  resolveCards,
  schedulePreview,
  listThreads,
  getThread,
  openThread,
  sendThreadMessage,
  listThreadMessages,
  markThreadRead,
  resolveThread,
  reopenThread,
  awaitingStatusFor,
  threadView,
  resetDiscussionRateLimit
};
