const { EventEmitter } = require('node:events');
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AdvisingConversation = require('../models/AdvisingConversation');
const AdvisingMessage = require('../models/AdvisingMessage');
const transaction = require('./transactions');
const files = require('./advisingChatAttachments');

// Feature 4 messaging engine (REQ 156, 157, 158, 162).
//
// Every operation derives identity from the authenticated user (never from client input)
// and re-checks that the conversation belongs to an advising student and their CURRENT
// assigned advisor. Inaccessible and non-existent conversations look identical (404).
//
// Teammate integration (REQ 159-166): call `postMessage` after `authorizeConversation`
// to store and broadcast through the same pipeline, and subscribe to `advisingChatEvents`
// ('message:created', 'messages:read') to react to persisted messages.

const { MESSAGE_BODY_MAX } = AdvisingMessage;
const PAGE_DEFAULT = 30;
const PAGE_MAX = 50;
const SEND_LIMIT = 30;
const SEND_WINDOW_MS = 60 * 1000;
const SNIPPET_LENGTH = 120;
const SEARCH_MAX = 100;
// Captions travel in a request header with the raw upload, so they are kept short.
const CAPTION_MAX = 500;

const advisingChatEvents = new EventEmitter();
advisingChatEvents.setMaxListeners(20);

class ChatError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || ({ 400: 'INVALID_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 429: 'RATE_LIMITED' }[status] || 'ERROR');
  }
}

const notFound = () => new ChatError(404, 'This conversation is not available.', 'NOT_FOUND');
const isObjectId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const idOf = value => String(value?._id ?? value);
const sameId = (a, b) => a != null && b != null && idOf(a) === idOf(b);

function requireParticipantRole(user) {
  if (!user || !['Student', 'Advisor'].includes(user.role)) {
    throw new ChatError(403, 'Private advising messages are available only to advising students and their assigned advisors.');
  }
}

const activeStudentUser = user => user && user.role === 'Student' && user.accountStatus === 'Active';
const activeAdvisorUser = user => user && user.role === 'Advisor' && user.accountStatus === 'Active' && user.inAdvisingSystem === true;

// Normalizes a text message: CRLF → LF, control characters removed (except tab/newline), trimmed.
function normalizeBody(value, { required = true } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new ChatError(400, 'The message must be text.');
  const body = value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if (required && !body) throw new ChatError(400, 'Write a message before sending.');
  if (body.length > MESSAGE_BODY_MAX) throw new ChatError(400, `Messages can be at most ${MESSAGE_BODY_MAX} characters.`);
  return body;
}

function normalizeClientMessageId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) {
    throw new ChatError(400, 'Each message needs a valid client message ID.');
  }
  return value;
}

// Simple per-user send limit (in-process) to stop accidental floods or abuse.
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
const resetSendRateLimit = () => sendHistory.clear();

function studentView(profile, studentUser) {
  return {
    profileId: idOf(profile._id),
    studentId: profile.studentId,
    fullName: studentUser?.fullName || '',
    email: studentUser?.email || '',
    major: profile.major,
    currentSemester: profile.currentSemester
  };
}

const advisorView = advisor => ({ id: idOf(advisor._id), fullName: advisor.fullName, email: advisor.email });

function lastMessageView(lastMessage) {
  if (!lastMessage?.message) return null;
  return {
    id: idOf(lastMessage.message),
    sender: idOf(lastMessage.sender),
    kind: lastMessage.kind,
    snippet: lastMessage.snippet || '',
    createdAt: lastMessage.createdAt
  };
}

// Client-facing message shape. Storage identifiers (GridFS id, stored name, hash) are never exposed.
function messageView(message) {
  return {
    id: idOf(message._id),
    conversationId: idOf(message.conversation),
    sender: idOf(message.sender),
    senderRole: message.senderRole,
    kind: message.kind,
    body: message.body || '',
    clientMessageId: message.clientMessageId || null,
    attachments: (message.attachments || []).map(file => ({
      id: idOf(file._id), name: file.originalName, mimeType: file.mimeType, size: file.size, extension: file.extension
    })),
    createdAt: message.createdAt,
    readAt: message.readAt || null,
    automated: message.automated === true,
    // REQ 159-161: only the reference (type + ID) and thread ID; card details are resolved live per viewer.
    reference: message.reference?.entityType ? { entityType: message.reference.entityType, entityId: idOf(message.reference.entityId) } : null,
    thread: message.thread ? idOf(message.thread) : null
  };
}

function conversationView(context, viewer, unreadCount) {
  const { conversation, profile, studentUser, advisorUser } = context;
  const student = studentView(profile, studentUser);
  const advisor = advisorView(advisorUser);
  const viewerIsStudent = sameId(viewer._id, conversation.studentUser);
  return {
    id: idOf(conversation._id),
    student,
    advisor,
    counterpart: viewerIsStudent
      ? { id: advisor.id, fullName: advisor.fullName, email: advisor.email, role: 'Advisor' }
      : { id: idOf(studentUser._id), fullName: student.fullName, email: student.email, role: 'Student', studentId: student.studentId },
    lastMessage: lastMessageView(conversation.lastMessage),
    lastMessageAt: conversation.lastMessageAt || null,
    unreadCount
  };
}

const unreadFor = (conversationId, userId) => AdvisingMessage.countDocuments({
  conversation: conversationId, sender: { $ne: userId }, readAt: null
});

async function loadParticipants(conversation) {
  const users = await User.find({ _id: { $in: [conversation.studentUser, conversation.advisor] } })
    .select('fullName email role accountStatus inAdvisingSystem').lean();
  return {
    studentUser: users.find(user => sameId(user._id, conversation.studentUser)),
    advisorUser: users.find(user => sameId(user._id, conversation.advisor))
  };
}

// REQ 156: the single authorization gate for every conversation operation (REST and socket).
async function authorizeConversation(user, conversationId) {
  requireParticipantRole(user);
  if (!isObjectId(idOf(conversationId))) throw notFound();
  const conversation = await AdvisingConversation.findById(idOf(conversationId)).lean();
  if (!conversation) throw notFound();
  const member = user.role === 'Student' ? sameId(conversation.studentUser, user._id) : sameId(conversation.advisor, user._id);
  if (!member) throw notFound();
  const profile = await StudentProfile.findById(conversation.student)
    .select('user studentId studentType assignedAdvisor major currentSemester').lean();
  // The pair must still be the student's CURRENT assignment.
  if (!profile || profile.studentType !== 'Advising' || !sameId(profile.user, conversation.studentUser) ||
    !sameId(profile.assignedAdvisor, conversation.advisor)) throw notFound();
  const { studentUser, advisorUser } = await loadParticipants(conversation);
  if (!activeStudentUser(studentUser) || !activeAdvisorUser(advisorUser)) throw notFound();
  return { conversation, profile, studentUser, advisorUser };
}

async function upsertConversation(profile, advisorId) {
  const filter = { student: profile._id, advisor: advisorId };
  try {
    return await AdvisingConversation.findOneAndUpdate(filter, { $setOnInsert: { studentUser: profile.user } },
      { upsert: true, returnDocument: 'after', lean: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return AdvisingConversation.findOne(filter).lean();
  }
}

// Opens (idempotently creating) the conversation for the current assignment.
// Student: their own assigned advisor. Advisor: one of their assigned advising students.
async function openConversation(user, input = {}) {
  requireParticipantRole(user);
  let profile;
  if (user.role === 'Student') {
    profile = await StudentProfile.findOne({ user: user._id }).select('user studentId studentType assignedAdvisor major currentSemester').lean();
    if (!profile || profile.studentType !== 'Advising') {
      throw new ChatError(403, 'Private advising messages are available only to advising students.');
    }
    if (!profile.assignedAdvisor) {
      throw new ChatError(409, 'You do not have an assigned advisor yet. Messaging opens once a coordinator assigns one.', 'NO_ADVISOR');
    }
    const advisor = await User.findById(profile.assignedAdvisor).select('role accountStatus inAdvisingSystem').lean();
    if (!activeAdvisorUser(advisor)) {
      throw new ChatError(409, 'Your assigned advisor is not available for messaging right now. Contact the coordinator.', 'ADVISOR_UNAVAILABLE');
    }
  } else {
    const studentProfileId = input.studentProfileId;
    if (!isObjectId(studentProfileId)) throw new ChatError(400, 'Choose a valid assigned student.');
    profile = await StudentProfile.findById(studentProfileId).select('user studentId studentType assignedAdvisor major currentSemester').lean();
    if (!profile || profile.studentType !== 'Advising' || !sameId(profile.assignedAdvisor, user._id)) {
      throw new ChatError(404, 'This student is not assigned to you.', 'NOT_FOUND');
    }
    const student = await User.findById(profile.user).select('role accountStatus').lean();
    if (!activeStudentUser(student)) {
      throw new ChatError(409, 'This student account is inactive, so messaging is unavailable.', 'STUDENT_UNAVAILABLE');
    }
  }
  const conversation = await upsertConversation(profile, profile.assignedAdvisor);
  const context = await authorizeConversation(user, conversation._id);
  return { conversation: conversationView(context, user, await unreadFor(conversation._id, user._id)) };
}

// REQ 157: chronological history with cursor pagination.
// `before` loads older pages; `after` fills the gap after a reconnect.
async function listMessages(user, conversationId, { before, after, limit } = {}) {
  const context = await authorizeConversation(user, conversationId);
  if (before !== undefined && after !== undefined) throw new ChatError(400, 'Use either before or after, not both.');
  for (const [name, value] of [['before', before], ['after', after]]) {
    if (value !== undefined && !isObjectId(value)) throw new ChatError(400, `Invalid ${name} message cursor.`);
  }
  let size = PAGE_DEFAULT;
  if (limit !== undefined) {
    if (!/^\d{1,3}$/.test(String(limit)) || Number(limit) < 1 || Number(limit) > PAGE_MAX) {
      throw new ChatError(400, `Page size must be between 1 and ${PAGE_MAX}.`);
    }
    size = Number(limit);
  }
  const conversation = context.conversation._id;
  let messages;
  let hasMoreBefore = false;
  let hasMoreAfter = false;
  if (after !== undefined) {
    messages = await AdvisingMessage.find({ conversation, _id: { $gt: after } }).sort({ _id: 1 }).limit(size + 1).lean();
    hasMoreAfter = messages.length > size;
    messages = messages.slice(0, size);
  } else {
    messages = await AdvisingMessage.find({ conversation, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 }).limit(size + 1).lean();
    hasMoreBefore = messages.length > size;
    messages = messages.slice(0, size).reverse();
  }
  return {
    messages: messages.map(messageView),
    hasMoreBefore,
    hasMoreAfter,
    unreadCount: await unreadFor(conversation, user._id)
  };
}

// Inbox preview text; `attachmentNames` are display names.
const CARD_SNIPPETS = { RecordCard: 'Shared an academic record', ScheduleCard: 'Shared a draft schedule' };

function snippetFor(kind, body, attachmentNames = []) {
  if (CARD_SNIPPETS[kind]) return (body ? `${CARD_SNIPPETS[kind]} — ${body.replace(/\s+/g, ' ')}` : CARD_SNIPPETS[kind]).slice(0, SNIPPET_LENGTH);
  if (kind === 'Attachment' && attachmentNames.length) {
    const label = `Attachment: ${attachmentNames[0]}`;
    return (body ? `${label} — ${body}` : label).slice(0, SNIPPET_LENGTH);
  }
  return (body || '').replace(/\s+/g, ' ').slice(0, SNIPPET_LENGTH);
}

async function findDuplicate(conversationId, senderId, clientMessageId) {
  if (!clientMessageId) return null;
  return AdvisingMessage.findOne({ conversation: conversationId, sender: senderId, clientMessageId }).lean();
}

// Persists a message and updates the conversation activity in one transaction, THEN publishes
// 'message:created' (which the Socket.IO layer broadcasts). Callers must have authorized the
// sender with `authorizeConversation` first.
// Returns { message, duplicate }. A repeated clientMessageId returns the stored message without re-broadcasting.
async function postMessage({ context, sender, kind = 'Text', body = '', clientMessageId, attachments = [], extraFields = {} }) {
  const { conversation } = context;
  const existing = await findDuplicate(conversation._id, sender._id, clientMessageId);
  if (existing) return { message: messageView(existing), duplicate: true };
  let created;
  try {
    created = await transaction(async session => {
      const [message] = await AdvisingMessage.create([{
        ...extraFields,
        conversation: conversation._id,
        sender: sender._id,
        senderRole: sender.role,
        kind,
        body,
        ...(clientMessageId ? { clientMessageId } : {}),
        attachments
      }], { session });
      await AdvisingConversation.updateOne(
        { _id: conversation._id, $or: [{ lastMessageAt: null }, { lastMessageAt: { $lte: message.createdAt } }] },
        { $set: { lastMessageAt: message.createdAt, lastMessage: {
          message: message._id, sender: sender._id, kind, snippet: snippetFor(kind, body, attachments.map(file => file.originalName)), createdAt: message.createdAt
        } } },
        { session }
      );
      return message.toObject();
    });
  } catch (error) {
    if (error.code === 11000 && clientMessageId) {
      const duplicate = await findDuplicate(conversation._id, sender._id, clientMessageId);
      if (duplicate) return { message: messageView(duplicate), duplicate: true };
    }
    throw error;
  }
  const view = messageView(created);
  emitSafely('message:created', {
    message: view,
    conversationId: idOf(conversation._id),
    participants: [idOf(conversation.studentUser), idOf(conversation.advisor)],
    senderId: idOf(sender._id)
  });
  return { message: view, duplicate: false };
}

function emitSafely(event, payload) {
  for (const listener of advisingChatEvents.listeners(event)) {
    try {
      const result = listener(payload);
      if (result && typeof result.catch === 'function') result.catch(error => console.error(`Advising chat ${event} listener failed:`, error.message));
    } catch (error) {
      console.error(`Advising chat ${event} listener failed:`, error.message);
    }
  }
}

// REQ 156: send a text message.
async function sendMessage(user, conversationId, input = {}) {
  const body = normalizeBody(input.body);
  const clientMessageId = normalizeClientMessageId(input.clientMessageId);
  const context = await authorizeConversation(user, conversationId);
  const existing = await findDuplicate(context.conversation._id, user._id, clientMessageId);
  if (existing) return { message: messageView(existing), duplicate: true };
  checkSendRate(user._id);
  return postMessage({ context, sender: user, kind: 'Text', body, clientMessageId });
}

// REQ 158: validate, store and attach a document to a new persisted message.
async function sendAttachment(user, conversationId, { buffer, fileName, contentType, caption, clientMessageId }) {
  const id = normalizeClientMessageId(clientMessageId);
  const body = normalizeBody(caption, { required: false });
  if (body.length > CAPTION_MAX) throw new ChatError(400, `An attachment caption can be at most ${CAPTION_MAX} characters.`);
  const context = await authorizeConversation(user, conversationId);
  const existing = await findDuplicate(context.conversation._id, user._id, id);
  if (existing) return { message: messageView(existing), duplicate: true };
  const meta = files.validateAttachment({ buffer, fileName, contentType });
  checkSendRate(user._id);
  const fileId = await files.storeAttachment(buffer, meta, { conversationId: context.conversation._id, uploadedBy: user._id });
  try {
    const result = await postMessage({
      context, sender: user, kind: 'Attachment', body, clientMessageId: id,
      attachments: [{ ...meta, fileId }]
    });
    // A concurrent retry stored the message first: this copy of the file is never referenced.
    if (result.duplicate) await files.deleteStoredAttachment(fileId);
    return result;
  } catch (error) {
    await files.deleteStoredAttachment(fileId);
    throw error;
  }
}

// REQ 157: marks the other participant's messages up to `upToMessageId` as read.
async function markRead(user, conversationId, input = {}) {
  const context = await authorizeConversation(user, conversationId);
  const upToMessageId = input.upToMessageId;
  if (!isObjectId(upToMessageId)) throw new ChatError(400, 'Choose the latest message you have read.');
  const readAt = new Date();
  const conversation = context.conversation._id;
  const result = await AdvisingMessage.updateMany(
    { conversation, sender: { $ne: user._id }, readAt: null, _id: { $lte: upToMessageId } },
    { $set: { readAt } }
  );
  const updated = result.modifiedCount || 0;
  if (updated) {
    emitSafely('messages:read', {
      conversationId: idOf(conversation),
      readerId: idOf(user._id),
      upToMessageId,
      readAt,
      participants: [idOf(context.conversation.studentUser), idOf(context.conversation.advisor)]
    });
  }
  return { updated, readAt: updated ? readAt : null, unreadCount: await unreadFor(conversation, user._id) };
}

async function unreadByConversation(conversationIds, userId) {
  if (!conversationIds.length) return new Map();
  const rows = await AdvisingMessage.aggregate([
    { $match: { conversation: { $in: conversationIds }, sender: { $ne: new mongoose.Types.ObjectId(idOf(userId)) }, readAt: null } },
    { $group: { _id: '$conversation', count: { $sum: 1 } } }
  ]);
  return new Map(rows.map(row => [idOf(row._id), row.count]));
}

const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// REQ 162: the advisor's unified inbox of CURRENTLY assigned, active advising students.
async function inbox(user, { search } = {}) {
  if (user?.role !== 'Advisor') throw new ChatError(403, 'Only advisors have a student conversation inbox.');
  if (search !== undefined && typeof search !== 'string') throw new ChatError(400, 'Search must be text.');
  const term = (search || '').trim();
  if (term.length > SEARCH_MAX) throw new ChatError(400, `Search can be at most ${SEARCH_MAX} characters.`);
  const profiles = await StudentProfile.find({ assignedAdvisor: user._id, studentType: 'Advising' })
    .select('user studentId major currentSemester').populate('user', 'fullName email role accountStatus').lean();
  const active = profiles.filter(profile => activeStudentUser(profile.user));
  const conversations = await AdvisingConversation.find({ advisor: user._id, student: { $in: active.map(profile => profile._id) } }).lean();
  const byStudent = new Map(conversations.map(conversation => [idOf(conversation.student), conversation]));
  const unread = await unreadByConversation(conversations.map(conversation => conversation._id), user._id);
  const pattern = term ? new RegExp(escapeRegex(term), 'i') : null;
  const items = active
    .filter(profile => !pattern || [profile.user.fullName, profile.user.email, profile.studentId].some(value => pattern.test(value || '')))
    .map(profile => {
      const conversation = byStudent.get(idOf(profile._id));
      return {
        student: studentView(profile, profile.user),
        conversationId: conversation ? idOf(conversation._id) : null,
        lastMessage: lastMessageView(conversation?.lastMessage),
        lastMessageAt: conversation?.lastMessageAt || null,
        unreadCount: conversation ? unread.get(idOf(conversation._id)) || 0 : 0
      };
    })
    .sort(compareInboxItems);
  return {
    items,
    totalAssigned: active.length,
    totalUnread: [...unread.values()].reduce((sum, count) => sum + count, 0)
  };
}

// Most recent activity first; students without messages follow, alphabetically.
function compareInboxItems(a, b) {
  const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : -Infinity;
  const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : -Infinity;
  if (timeA !== timeB) return timeB - timeA;
  return a.student.fullName.localeCompare(b.student.fullName);
}

// Total unread across conversations the user can currently access.
async function unreadTotal(user) {
  requireParticipantRole(user);
  let conversations;
  if (user.role === 'Student') {
    const profile = await StudentProfile.findOne({ user: user._id }).select('studentType assignedAdvisor').lean();
    if (!profile || profile.studentType !== 'Advising' || !profile.assignedAdvisor) return { unreadCount: 0 };
    conversations = await AdvisingConversation.find({ student: profile._id, advisor: profile.assignedAdvisor }).select('_id').lean();
  } else {
    const profiles = await StudentProfile.find({ assignedAdvisor: user._id, studentType: 'Advising' }).select('_id').lean();
    conversations = await AdvisingConversation.find({ advisor: user._id, student: { $in: profiles.map(profile => profile._id) } }).select('_id').lean();
  }
  const unread = await unreadByConversation(conversations.map(conversation => conversation._id), user._id);
  return { unreadCount: [...unread.values()].reduce((sum, count) => sum + count, 0) };
}

// REQ 158: resolves an attachment for download after re-checking conversation access.
async function findAttachmentForDownload(user, attachmentId) {
  requireParticipantRole(user);
  const unavailable = () => new ChatError(404, 'This attachment is not available.', 'NOT_FOUND');
  if (!isObjectId(attachmentId)) throw unavailable();
  const message = await AdvisingMessage.findOne({ 'attachments._id': attachmentId }).select('conversation attachments').lean();
  if (!message) throw unavailable();
  try {
    await authorizeConversation(user, message.conversation);
  } catch (error) {
    if (error.status === 404) throw unavailable();
    throw error;
  }
  const attachment = message.attachments.find(file => sameId(file._id, attachmentId));
  if (!attachment) throw unavailable();
  if (!await files.storedAttachmentExists(attachment.fileId)) {
    throw new ChatError(410, 'This file is no longer stored. Ask the sender to share it again.', 'FILE_MISSING');
  }
  return attachment;
}

module.exports = {
  ChatError,
  advisingChatEvents,
  authorizeConversation,
  openConversation,
  listMessages,
  sendMessage,
  sendAttachment,
  postMessage,
  markRead,
  inbox,
  unreadTotal,
  unreadFor,
  findAttachmentForDownload,
  messageView,
  conversationView,
  snippetFor,
  normalizeBody,
  normalizeClientMessageId,
  compareInboxItems,
  resetSendRateLimit,
  isObjectId,
  PAGE_MAX,
  SEND_LIMIT
};
