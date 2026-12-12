const crypto = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const PaymentTransaction = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const { ExtraHourRequest } = require('../models/Request');
const Announcement = require('../models/Announcement');
const AnnouncementReceipt = require('../models/AnnouncementReceipt');
const AdvisingMessage = require('../models/AdvisingMessage');
const AdvisingConversation = require('../models/AdvisingConversation');
const transaction = require('./transactions');
const chat = require('./advisingChat');
const chatRealtime = require('./advisingChatRealtime');
const { getCurrentTerm } = require('../utils/currentTerm');

const TITLE_MAX = 120;
const BODY_MAX = 4000;
const MAX_ATTEMPTS = 5;
const ANNOUNCEMENT_LEASE_MS = 60_000;
const RECEIPT_LEASE_MS = 120_000;
const RECEIPT_BATCH_SIZE = 20;
const RETRY_DELAYS_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000];
const PENDING_EXTRA_HOUR_STATUSES = new Set(['Approved', 'AwaitingPayment']);
const TERMINAL_SETTLEMENT_STATUSES = new Set(['Settled', 'Refunded', 'Cancelled']);

class AnnouncementError extends Error {
  constructor(status, message, code = 'INVALID_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const idOf = value => String(value?._id ?? value ?? '');
const sameId = (a, b) => idOf(a) === idOf(b);

function requireAdvisor(user) {
  if (user?.role !== 'Advisor' || user.accountStatus !== 'Active' || user.inAdvisingSystem !== true) {
    throw new AnnouncementError(403, 'Only active advisors in the advising system can manage announcements.', 'FORBIDDEN');
  }
}

function normalizeCriteria(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !['incompleteSchedule', 'pendingPayment', 'match'].includes(key))) {
    throw new AnnouncementError(400, 'Choose supported announcement audience conditions.');
  }
  for (const key of ['incompleteSchedule', 'pendingPayment']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      throw new AnnouncementError(400, 'Audience conditions must be selected as true or false.');
    }
  }
  const match = input.match ?? 'any';
  if (!['any', 'all'].includes(match)) throw new AnnouncementError(400, 'Audience match must be any or all.');
  return { incompleteSchedule: input.incompleteSchedule === true, pendingPayment: input.pendingPayment === true, match };
}

function validateAnnouncementInput(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !['title', 'body', 'scheduledAt', 'criteria'].includes(key))) {
    throw new AnnouncementError(400, 'Invalid announcement fields.');
  }
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!title || title.length > TITLE_MAX) throw new AnnouncementError(400, `Announcement title must be between 1 and ${TITLE_MAX} characters.`);
  if (!body || body.length > BODY_MAX) throw new AnnouncementError(400, `Announcement message must be between 1 and ${BODY_MAX} characters.`);
  if (title.length + body.length + 2 > BODY_MAX) throw new AnnouncementError(400, 'The title and message together must be at most 4,000 characters.');
  const criteria = normalizeCriteria(input.criteria ?? {});
  let scheduledAt = new Date(now);
  if (input.scheduledAt !== undefined && input.scheduledAt !== null && input.scheduledAt !== '') {
    if (typeof input.scheduledAt !== 'string' || Number.isNaN(new Date(input.scheduledAt).getTime())) {
      throw new AnnouncementError(400, 'Choose a valid delivery date and time.');
    }
    scheduledAt = new Date(input.scheduledAt);
  }
  if (scheduledAt.getTime() < now.getTime() - 60_000) throw new AnnouncementError(400, 'Delivery time cannot be in the past.');
  return { title, body, criteria, scheduledAt };
}

function matchesCriteria(values, criteria) {
  const selected = [];
  if (criteria.incompleteSchedule) selected.push(values.incompleteSchedule === true);
  if (criteria.pendingPayment) selected.push(values.pendingPayment === true);
  if (!selected.length) return true;
  return criteria.match === 'all' ? selected.every(Boolean) : selected.some(Boolean);
}

async function loadPendingPaymentStudents(profiles, termId) {
  const studentIds = profiles.map(profile => profile._id);
  if (!studentIds.length || !termId) return new Set();
  const requests = await ExtraHourRequest.find({ student: { $in: studentIds }, term: termId })
    .select('_id student status settlementStatus').lean();
  const requestById = new Map(requests.map(request => [idOf(request._id), request]));
  const requestsByStudent = new Set(requests.filter(request =>
    PENDING_EXTRA_HOUR_STATUSES.has(request.status) && !TERMINAL_SETTLEMENT_STATUSES.has(request.settlementStatus)
  ).map(request => idOf(request.student)));
  const requestIds = requests.map(request => request._id);
  const deferredRequestIds = requests.filter(request => request.status === 'Deferred').map(request => request._id);
  const [transactions, deferredCharges] = await Promise.all([
    requestIds.length ? PaymentTransaction.find({ request: { $in: requestIds }, status: 'Pending' }).select('request').lean() : [],
    deferredRequestIds.length ? DeferredCharge.find({ request: { $in: deferredRequestIds }, status: 'Pending' }).select('request').lean() : []
  ]);
  const studentIdsWithPendingTransaction = new Set(transactions.map(item => idOf(requestById.get(idOf(item.request))?.student)).filter(Boolean));
  const studentIdsWithPendingDeferred = new Set(deferredCharges.map(item => idOf(requestById.get(idOf(item.request))?.student)).filter(Boolean));
  return new Set([...requestsByStudent, ...studentIdsWithPendingTransaction, ...studentIdsWithPendingDeferred]);
}

async function eligibleProfiles({ advisorId, termId, criteria, onlyProfileId }) {
  const profiles = onlyProfileId
    ? await StudentProfile.find({ _id: onlyProfileId, assignedAdvisor: advisorId, studentType: 'Advising' })
      .select('_id user assignedAdvisor studentType').populate('user', 'role accountStatus').lean()
    : await StudentProfile.find({ assignedAdvisor: advisorId, studentType: 'Advising' })
      .select('_id user assignedAdvisor studentType').populate('user', 'role accountStatus').lean();
  const active = profiles.filter(profile => profile.user?.role === 'Student' && profile.user.accountStatus === 'Active');
  if (!active.length) return [];

  const studentIds = active.map(profile => profile._id);
  const [schedules, pendingPaymentStudents] = await Promise.all([
    criteria.incompleteSchedule && termId
      ? Schedule.find({ student: { $in: studentIds }, term: termId, scheduleType: 'Advising' }).select('student status').lean()
      : [],
    criteria.pendingPayment ? loadPendingPaymentStudents(active, termId) : new Set()
  ]);
  const scheduleByStudent = new Map(schedules.map(schedule => [idOf(schedule.student), schedule]));
  return active.filter(profile => {
    const schedule = scheduleByStudent.get(idOf(profile._id));
    const values = {
      // For the current academic term, only a Processed schedule is complete. No schedule is Not Started.
      incompleteSchedule: !schedule || schedule.status !== 'Processed',
      pendingPayment: pendingPaymentStudents.has(idOf(profile._id))
    };
    return matchesCriteria(values, criteria);
  });
}

async function resolveTerm(criteria) {
  if (!criteria.incompleteSchedule && !criteria.pendingPayment) return null;
  const term = await getCurrentTerm();
  if (!term) throw new AnnouncementError(409, 'A current academic term is required for schedule or payment targeting.', 'NO_CURRENT_TERM');
  return term;
}

function announcementView(announcement, counts = {}) {
  const deliveredCount = counts.Delivered || 0;
  const readCount = counts.readCount || 0;
  return {
    id: idOf(announcement._id), title: announcement.title, body: announcement.body,
    criteria: announcement.criteria, termId: announcement.term ? idOf(announcement.term) : null,
    scheduledAt: announcement.scheduledAt, status: announcement.status,
    createdAt: announcement.createdAt, completedAt: announcement.completedAt,
    recipientCount: counts.total || 0, deliveredCount,
    readCount, unreadCount: Math.max(deliveredCount - readCount, 0),
    skippedCount: counts.Skipped || 0, pendingCount: (counts.Pending || 0) + (counts.Sending || 0),
    failedCount: counts.Failed || 0
  };
}

async function receiptCounts(announcementIds) {
  if (!announcementIds.length) return new Map();
  const rows = await AnnouncementReceipt.aggregate([
    { $match: { announcement: { $in: announcementIds } } },
    { $group: {
      _id: { announcement: '$announcement', status: '$status' },
      count: { $sum: 1 },
      readCount: { $sum: { $cond: [{ $and: [
        { $eq: ['$status', 'Delivered'] },
        { $ne: [{ $ifNull: ['$readAt', null] }, null] }
      ] }, 1, 0] } }
    } }
  ]);
  const counts = new Map();
  for (const row of rows) {
    const key = idOf(row._id.announcement);
    if (!counts.has(key)) counts.set(key, {});
    counts.get(key)[row._id.status] = row.count;
    counts.get(key).readCount = (counts.get(key).readCount || 0) + row.readCount;
  }
  for (const [, value] of counts) {
    value.total = Object.entries(value).filter(([name]) => name !== 'readCount').reduce((sum, [, count]) => sum + count, 0);
  }
  return counts;
}

async function persistReadReceipts(receipts, messages) {
  if (!receipts.length || !messages.length) return 0;
  const readAtByMessage = new Map(messages.map(message => [idOf(message._id), message.readAt]));
  const writes = receipts.filter(receipt => readAtByMessage.has(idOf(receipt.message))).map(receipt => ({ updateOne: {
    filter: { _id: receipt._id, status: 'Delivered', readAt: null },
    update: { $set: { readAt: readAtByMessage.get(idOf(receipt.message)) } }
  } }));
  if (!writes.length) return 0;
  const result = await AnnouncementReceipt.bulkWrite(writes, { ordered: false });
  return result.modifiedCount || 0;
}

async function emitAnnouncementCounts(announcementIds) {
  const ids = [...new Map(announcementIds.map(id => [idOf(id), id])).values()];
  if (!ids.length) return;
  const [announcements, counts] = await Promise.all([
    Announcement.find({ _id: { $in: ids } })
      .select('advisor title body criteria term scheduledAt status createdAt completedAt').lean(),
    receiptCounts(ids)
  ]);
  for (const announcement of announcements) {
    chatRealtime.emitToUser(announcement.advisor, 'announcement:updated', {
      announcement: announcementView(announcement, counts.get(idOf(announcement._id)))
    });
  }
}

// Repairs the small gap between chat's durable message.readAt update and this
// feature's receipt update if the process stops before handling messages:read.
async function reconcileAnnouncementReads(announcementIds) {
  if (!announcementIds.length) return 0;
  const receipts = await AnnouncementReceipt.find({
    announcement: { $in: announcementIds }, status: 'Delivered', readAt: null, message: { $ne: null }
  }).select('_id announcement studentProfile studentUser message').lean();
  if (!receipts.length) return 0;
  const [announcements, messages] = await Promise.all([
    Announcement.find({ _id: { $in: announcementIds } }).select('_id advisor').lean(),
    AdvisingMessage.find({
      _id: { $in: receipts.map(receipt => receipt.message) }, senderRole: 'Advisor', readAt: { $ne: null }
    }).select('_id sender conversation readAt').lean()
  ]);
  if (!messages.length) return 0;
  const conversations = await AdvisingConversation.find({
    _id: { $in: messages.map(message => message.conversation) }
  }).select('_id student studentUser advisor').lean();
  const announcementById = new Map(announcements.map(item => [idOf(item._id), item]));
  const messageById = new Map(messages.map(message => [idOf(message._id), message]));
  const conversationById = new Map(conversations.map(conversation => [idOf(conversation._id), conversation]));
  const exactReceipts = receipts.filter(receipt => {
    const announcement = announcementById.get(idOf(receipt.announcement));
    const message = messageById.get(idOf(receipt.message));
    const conversation = message && conversationById.get(idOf(message.conversation));
    return announcement && message && conversation &&
      sameId(conversation.advisor, announcement.advisor) &&
      sameId(message.sender, announcement.advisor) &&
      sameId(conversation.student, receipt.studentProfile) &&
      sameId(conversation.studentUser, receipt.studentUser);
  });
  return persistReadReceipts(exactReceipts, messages);
}

// REQ 165: the chat engine persists message readAt, then emits messages:read.
// Match those message IDs and only transition unread Delivered receipts, so a
// retry or duplicate event cannot inflate the persisted read count.
async function recordAnnouncementReads({ conversationId, readerId, upToMessageId, readAt } = {}) {
  if (![conversationId, readerId, upToMessageId].every(mongoose.isValidObjectId) ||
    !(readAt instanceof Date) || Number.isNaN(readAt.getTime())) return 0;

  const messages = await AdvisingMessage.find({
    conversation: conversationId, senderRole: 'Advisor', _id: { $lte: upToMessageId }, readAt
  }).select('_id readAt').lean();
  if (!messages.length) return 0;

  const receipts = await AnnouncementReceipt.find({
    studentUser: readerId, status: 'Delivered', readAt: null, message: { $in: messages.map(message => message._id) }
  }).select('_id announcement message').lean();
  if (!receipts.length) return 0;

  const updated = await persistReadReceipts(receipts, messages);
  if (!updated) return 0;
  await emitAnnouncementCounts(receipts.map(receipt => receipt.announcement));
  return updated;
}

chat.advisingChatEvents.on('messages:read', payload => {
  recordAnnouncementReads(payload).catch(error => {
    console.error('Announcement read receipt update failed:', error.message);
  });
});

async function previewAudience(user, criteriaInput) {
  requireAdvisor(user);
  const criteria = normalizeCriteria(criteriaInput);
  const term = await resolveTerm(criteria);
  const recipients = await eligibleProfiles({ advisorId: user._id, termId: term?._id, criteria });
  return { eligibleCount: recipients.length, term: term ? { id: idOf(term._id), termCode: term.termCode } : null, criteria };
}

async function createAnnouncement(user, input, { now = new Date() } = {}) {
  requireAdvisor(user);
  const values = validateAnnouncementInput(input, now);
  const term = await resolveTerm(values.criteria);
  const recipients = await eligibleProfiles({ advisorId: user._id, termId: term?._id, criteria: values.criteria });
  if (!recipients.length) throw new AnnouncementError(409, 'No active assigned advising students match this audience.', 'EMPTY_AUDIENCE');

  const created = await transaction(async session => {
    const [announcement] = await Announcement.create([{
      advisor: user._id, term: term?._id || null, title: values.title, body: values.body,
      criteria: values.criteria, scheduledAt: values.scheduledAt,
      status: 'Scheduled'
    }], { session });
    await AnnouncementReceipt.insertMany(recipients.map(profile => ({
      announcement: announcement._id, studentProfile: profile._id, studentUser: profile.user._id,
      status: 'Pending', attempts: 0, nextAttemptAt: values.scheduledAt
    })), { session, ordered: true });
    return announcement.toObject();
  });
  const counts = await receiptCounts([created._id]);
  return announcementView(created, counts.get(idOf(created._id)));
}

async function listAnnouncements(user) {
  requireAdvisor(user);
  const announcements = await Announcement.find({ advisor: user._id }).sort({ createdAt: -1, _id: -1 }).limit(100).lean();
  try { await reconcileAnnouncementReads(announcements.map(item => item._id)); }
  catch (error) { console.error('Announcement read receipt reconciliation failed:', error.message); }
  const counts = await receiptCounts(announcements.map(item => item._id));
  return { announcements: announcements.map(item => announcementView(item, counts.get(idOf(item._id)))) };
}

async function cancelAnnouncement(user, announcementId) {
  requireAdvisor(user);
  if (!mongoose.isValidObjectId(announcementId)) throw new AnnouncementError(404, 'Announcement not found.', 'NOT_FOUND');
  const result = await transaction(async session => {
    const announcement = await Announcement.findOneAndUpdate(
      { _id: announcementId, advisor: user._id, status: 'Scheduled' },
      { $set: { status: 'Cancelled', completedAt: new Date(), lockUntil: null } },
      { new: true, session }
    ).lean();
    if (!announcement) return null;
    await AnnouncementReceipt.updateMany({ announcement: announcement._id, status: 'Pending' }, {
      $set: { status: 'Skipped', skippedReason: 'Cancelled by advisor.' }
    }, { session });
    return announcement;
  });
  if (!result) throw new AnnouncementError(404, 'Announcement not found or it is already being delivered.', 'NOT_FOUND');
  const counts = await receiptCounts([result._id]);
  return announcementView(result, counts.get(idOf(result._id)));
}

function clientMessageIdFor(announcementId, profileId) {
  return `announcement_${idOf(announcementId)}_${idOf(profileId)}`;
}

async function claimAnnouncement(now) {
  const lockUntil = new Date(now.getTime() + ANNOUNCEMENT_LEASE_MS);
  return Announcement.findOneAndUpdate({ $or: [
    { status: 'Scheduled', scheduledAt: { $lte: now } },
    { status: 'Processing', lockUntil: { $lte: now } }
  ] }, { $set: { status: 'Processing', lockUntil, startedAt: now } },
  { new: true, sort: { scheduledAt: 1, _id: 1 } }).lean();
}

async function claimReceipt(announcementId, now) {
  const claimToken = crypto.randomUUID();
  const claimed = await AnnouncementReceipt.findOneAndUpdate({
    announcement: announcementId,
    $or: [
      { status: 'Pending', nextAttemptAt: { $lte: now } },
      { status: 'Failed', attempts: { $lt: MAX_ATTEMPTS }, nextAttemptAt: { $lte: now } },
      { status: 'Sending', claimUntil: { $lte: now } }
    ]
  }, { $set: { status: 'Sending', claimToken, claimUntil: new Date(now.getTime() + RECEIPT_LEASE_MS), lastError: null },
    $inc: { attempts: 1 } }, { new: true, sort: { nextAttemptAt: 1, _id: 1 } }).lean();
  return claimed ? { ...claimed, claimToken } : null;
}

async function setReceiptStatus(receipt, fields) {
  return AnnouncementReceipt.updateOne({ _id: receipt._id, status: 'Sending', claimToken: receipt.claimToken }, {
    $set: { ...fields, claimToken: null, claimUntil: null }
  });
}

function retryAt(now, attempt) {
  const delay = RETRY_DELAYS_MS[Math.min(Math.max(attempt - 1, 0), RETRY_DELAYS_MS.length - 1)];
  return new Date(now.getTime() + delay);
}

async function stillEligible(announcement, receipt) {
  const advisor = await User.findOne({ _id: announcement.advisor, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true })
    .select('_id role accountStatus inAdvisingSystem').lean();
  if (!advisor) return { eligible: false, reason: 'Advisor is no longer active in the advising system.' };
  // Scheduled work may cross a term boundary, so eligibility must use the term
  // current at delivery rather than the term selected when it was created.
  const term = await resolveTerm(announcement.criteria);
  const profiles = await eligibleProfiles({
    advisorId: announcement.advisor, termId: term?._id,
    criteria: announcement.criteria, onlyProfileId: receipt.studentProfile
  });
  if (!profiles.length || !sameId(profiles[0].user?._id, receipt.studentUser)) {
    return { eligible: false, reason: 'Student is no longer eligible for this announcement.' };
  }
  return { eligible: true, advisor, student: profiles[0] };
}

async function deliverReceipt(announcement, receipt, now) {
  const eligibility = await stillEligible(announcement, receipt);
  if (!eligibility.eligible) {
    await setReceiptStatus(receipt, { status: 'Skipped', skippedReason: eligibility.reason });
    return 'Skipped';
  }
  try {
    const opened = await chat.openConversation(eligibility.advisor, { studentProfileId: idOf(receipt.studentProfile) });
    const context = await chat.authorizeConversation(eligibility.advisor, opened.conversation.id);
    const result = await chat.postMessage({
      context, sender: eligibility.advisor, kind: 'Text',
      body: `${announcement.title}\n\n${announcement.body}`,
      clientMessageId: clientMessageIdFor(announcement._id, receipt.studentProfile)
    });
    await setReceiptStatus(receipt, { status: 'Delivered', message: result.message.id, deliveredAt: result.message.createdAt || now });
    // A recipient can read the newly broadcast message before this delivery
    // worker records its receipt. Recheck the persisted chat readAt afterward
    // to close that race without changing the shared messaging engine.
    try {
      const savedMessage = await AdvisingMessage.findById(result.message.id).select('readAt').lean();
      if (savedMessage?.readAt) await recordAnnouncementReads({
        conversationId: context.conversation._id, readerId: receipt.studentUser,
        upToMessageId: result.message.id, readAt: savedMessage.readAt
      });
    } catch (error) {
      console.error('Announcement read receipt update failed:', error.message);
    }
    return 'Delivered';
  } catch (error) {
    if ([403, 404, 409].includes(error.status)) {
      await setReceiptStatus(receipt, { status: 'Skipped', skippedReason: error.message || 'Student is no longer eligible.' });
      return 'Skipped';
    }
    const exhausted = receipt.attempts >= MAX_ATTEMPTS;
    await setReceiptStatus(receipt, {
      status: 'Failed',
      nextAttemptAt: exhausted ? new Date('9999-12-31T00:00:00.000Z') : retryAt(now, receipt.attempts),
      lastError: (error.message || 'Announcement delivery failed.').slice(0, 500)
    });
    return 'Failed';
  }
}

async function finishAnnouncement(announcement) {
  const openCount = await AnnouncementReceipt.countDocuments({ announcement: announcement._id,
    status: { $in: ['Pending', 'Sending'] } });
  const retryableCount = await AnnouncementReceipt.countDocuments({ announcement: announcement._id, status: 'Failed', attempts: { $lt: MAX_ATTEMPTS } });
  if (openCount || retryableCount) {
    const retryQuery = AnnouncementReceipt.findOne({ announcement: announcement._id, status: 'Failed', attempts: { $lt: MAX_ATTEMPTS } });
    const nextRetry = retryableCount ? await retryQuery.sort({ nextAttemptAt: 1 }).select('nextAttemptAt').lean() : null;
    const retryTime = nextRetry?.nextAttemptAt && nextRetry.nextAttemptAt > new Date() ? nextRetry.nextAttemptAt : new Date(Date.now() + 15_000);
    await Announcement.updateOne({ _id: announcement._id, status: 'Processing' }, { $set: { lockUntil: retryTime } });
    return null;
  }
  const failedCount = await AnnouncementReceipt.countDocuments({ announcement: announcement._id, status: 'Failed' });
  const status = failedCount ? 'CompletedWithFailures' : 'Completed';
  const result = await Announcement.findOneAndUpdate({ _id: announcement._id, status: 'Processing' }, {
    $set: { status, completedAt: new Date(), lockUntil: null }
  }, { new: true }).lean();
  return result;
}

async function runAnnouncementWorker({ now = new Date() } = {}) {
  const checkedAt = new Date(now);
  if (Number.isNaN(checkedAt.getTime())) throw new Error('Invalid announcement worker time.');
  const announcement = await claimAnnouncement(checkedAt);
  if (!announcement) return { claimed: false, delivered: 0, skipped: 0, failed: 0 };
  let delivered = 0;
  let skipped = 0;
  let failed = 0;
  try {
    for (let count = 0; count < RECEIPT_BATCH_SIZE; count++) {
      const receipt = await claimReceipt(announcement._id, checkedAt);
      if (!receipt) break;
      const result = await deliverReceipt(announcement, receipt, checkedAt);
      if (result === 'Delivered') delivered++;
      else if (result === 'Skipped') skipped++;
      else failed++;
    }
    const finished = await finishAnnouncement(announcement);
    const counts = await receiptCounts([announcement._id]);
    chatRealtime.emitToUser(announcement.advisor, 'announcement:updated', {
      announcement: announcementView(finished || announcement, counts.get(idOf(announcement._id)))
    });
    return { claimed: true, announcementId: idOf(announcement._id), status: finished?.status || 'Processing', delivered, skipped, failed };
  } catch (error) {
    await Announcement.updateOne({ _id: announcement._id, status: 'Processing' }, {
      $set: { lockUntil: new Date(checkedAt.getTime() + RETRY_DELAYS_MS[0]), lastError: (error.message || 'Announcement worker failed.').slice(0, 500) }
    });
    console.error('Announcement delivery worker failed:', error.message);
    return { claimed: true, announcementId: idOf(announcement._id), status: 'Processing', delivered, skipped, failed: failed + 1 };
  }
}

module.exports = {
  AnnouncementError, TITLE_MAX, BODY_MAX, MAX_ATTEMPTS, normalizeCriteria, validateAnnouncementInput,
  matchesCriteria, eligibleProfiles, previewAudience, createAnnouncement, listAnnouncements,
  cancelAnnouncement, announcementView, receiptCounts, recordAnnouncementReads, clientMessageIdFor, runAnnouncementWorker
};
