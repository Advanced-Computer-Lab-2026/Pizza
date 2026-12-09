const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const { ExtraHourRequest } = require('../models/Request');
const PaymentTransaction = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const Announcement = require('../models/Announcement');
const AnnouncementReceipt = require('../models/AnnouncementReceipt');
const AdvisingMessage = require('../models/AdvisingMessage');
const AdvisingConversation = require('../models/AdvisingConversation');
const service = require('../services/advisingAnnouncements');
const chat = require('../services/advisingChat');
const chatRealtime = require('../services/advisingChatRealtime');
const createApp = require('../app');

const advisorId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const studentId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const profileId = 'cccccccccccccccccccccccc';
const announcementId = 'dddddddddddddddddddddddd';
const advisor = { _id: advisorId, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0,
  email: 'advisor@guc.edu.eg', fullName: 'Advisor' };

async function setup(t, currentUser = advisor) {
  t.mock.method(AuthSession, 'findOne', async () => ({ user: currentUser._id || advisorId, authVersion: 0 }));
  t.mock.method(User, 'findById', () => ({ select: async () => currentUser }));
  const server = createApp({ secret: 'announcement-unit-test-secret-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = (path, { method = 'GET', body, loggedIn = true } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/advising-announcements${path}`, {
    method, headers: { 'X-Requested-With': 'GUC-Portal', Cookie: loggedIn ? `guc_session=${'a'.repeat(64)}` : '', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { call };
}

function activeAssignedProfiles() {
  const profiles = [
    { _id: profileId, user: { _id: studentId, role: 'Student', accountStatus: 'Active' } },
    { _id: 'eeeeeeeeeeeeeeeeeeeeeeee', user: { _id: 'ffffffffffffffffffffffff', role: 'Student', accountStatus: 'Inactive' } }
  ];
  return { select() { return this; }, populate() { return this; }, lean: async () => profiles };
}

test('REQ164 validates targeted announcement fields and audience matching', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  assert.throws(() => service.validateAnnouncementInput({ title: ' ', body: 'Body' }, now), { status: 400 });
  assert.throws(() => service.validateAnnouncementInput({ title: 'Title', body: 'Body', extra: true }, now), { status: 400 });
  assert.throws(() => service.validateAnnouncementInput({ title: 'Title', body: 'Body', scheduledAt: 'yesterday' }, now), { status: 400 });
  assert.throws(() => service.normalizeCriteria({ pendingPayment: 'true' }), { status: 400 });
  assert.equal(service.matchesCriteria({ incompleteSchedule: true, pendingPayment: false }, { incompleteSchedule: true, pendingPayment: true, match: 'any' }), true);
  assert.equal(service.matchesCriteria({ incompleteSchedule: true, pendingPayment: false }, { incompleteSchedule: true, pendingPayment: true, match: 'all' }), false);
  assert.equal(service.matchesCriteria({}, { incompleteSchedule: false, pendingPayment: false, match: 'any' }), true);
});

test('REQ164 only previews active advising students assigned to the requesting advisor', async t => {
  t.mock.method(StudentProfile, 'find', filter => {
    assert.deepEqual(filter, { assignedAdvisor: advisorId, studentType: 'Advising' });
    return activeAssignedProfiles();
  });
  const result = await service.previewAudience(advisor, {});
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.term, null);
  assert.equal(JSON.stringify(result).includes(studentId), false, 'preview must not disclose recipient identities');
});

test('REQ164 selects using current-term schedule and outstanding payment records', async t => {
  const termId = 'ffffffffffffffffffffffff';
  const deferredRequestId = '999999999999999999999999';
  t.mock.method(StudentProfile, 'find', () => ({ select() { return this; }, populate() { return this; }, lean: async () => [
    { _id: profileId, user: { _id: studentId, role: 'Student', accountStatus: 'Active' } }
  ] }));
  t.mock.method(Schedule, 'find', filter => {
    assert.deepEqual(filter, { student: { $in: [profileId] }, term: termId, scheduleType: 'Advising' });
    return { select() { return this; }, lean: async () => [] };
  });
  t.mock.method(ExtraHourRequest, 'find', filter => {
    assert.deepEqual(filter, { student: { $in: [profileId] }, term: termId });
    return { select() { return this; }, lean: async () => [
      { _id: '888888888888888888888888', student: profileId, status: 'AwaitingPayment' },
      { _id: deferredRequestId, student: profileId, status: 'Deferred' }
    ] };
  });
  t.mock.method(PaymentTransaction, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  t.mock.method(DeferredCharge, 'find', filter => {
    assert.deepEqual(filter, { request: { $in: [deferredRequestId] }, status: 'Pending' });
    return { select() { return this; }, lean: async () => [{ request: deferredRequestId }] };
  });
  const profiles = await service.eligibleProfiles({ advisorId, termId,
    criteria: { incompleteSchedule: true, pendingPayment: true, match: 'all' } });
  assert.deepEqual(profiles.map(profile => profile._id), [profileId]);
});

test('REQ164 creates durable scheduled announcement and recipient receipts with the authenticated advisor as owner', async t => {
  t.mock.method(StudentProfile, 'find', () => activeAssignedProfiles());
  const transactionSession = { withTransaction: work => work(transactionSession), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => transactionSession);
  const created = { _id: announcementId, advisor: advisorId, term: null, title: 'Office update', body: 'Hours changed',
    criteria: { incompleteSchedule: false, pendingPayment: false, match: 'any' }, scheduledAt: new Date('2027-01-01T10:00:00Z'),
    status: 'Scheduled', createdAt: new Date('2026-12-07T10:00:00Z'), toObject() { return { ...this }; } };
  const create = t.mock.method(Announcement, 'create', async ([document], options) => {
    assert.equal(document.advisor, advisorId);
    assert.equal(document.status, 'Scheduled');
    assert.ok(options.session);
    return [created];
  });
  const insert = t.mock.method(AnnouncementReceipt, 'insertMany', async (receipts, options) => {
    assert.deepEqual(receipts.map(row => [row.studentProfile, row.studentUser, row.status]), [[profileId, studentId, 'Pending']]);
    assert.ok(options.session);
  });
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => []);
  const { call } = await setup(t);
  const response = await call('/', { method: 'POST', body: { title: ' Office update ', body: ' Hours changed ', scheduledAt: '2027-01-01T10:00:00.000Z' } });
  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.announcement.id, announcementId);
  assert.equal(data.announcement.status, 'Scheduled');
  assert.equal(create.mock.callCount(), 1);
  assert.equal(insert.mock.callCount(), 1);
});

test('REQ164 rejects non-advisors and unauthenticated announcement access', async t => {
  const { call } = await setup(t, { ...advisor, role: 'Coordinator' });
  assert.equal((await call('/')).status, 403);
  assert.equal((await call('/', { method: 'POST', body: { title: 'Title', body: 'Body' } })).status, 403);
  assert.equal((await call('/', { loggedIn: false })).status, 401);
});

test('REQ164 announcement lists are scoped to the advisor and never expose recipient identities', async t => {
  const secondAdvisorId = '777777777777777777777777';
  const secondAdvisor = { ...advisor, _id: secondAdvisorId };
  let filter;
  t.mock.method(Announcement, 'find', query => {
    filter = query;
    return { sort() { return this; }, limit() { return this; }, lean: async () => [{
      _id: announcementId, advisor: secondAdvisorId, title: 'Update', body: 'Text', criteria: {},
      scheduledAt: new Date(), status: 'Completed'
    }] };
  });
  t.mock.method(AnnouncementReceipt, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => []);
  const { call } = await setup(t, secondAdvisor);
  const response = await call('/');
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(filter, { advisor: secondAdvisorId });
  assert.equal(body.announcements.length, 1);
  assert.equal(JSON.stringify(body).includes(studentId), false);
  assert.equal(JSON.stringify(body).includes('studentProfile'), false);
});

test('REQ164 cancellation updates only a Scheduled announcement owned by the advisor', async t => {
  const secondAdvisorId = '777777777777777777777777';
  const session = { withTransaction: work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  const update = t.mock.method(Announcement, 'findOneAndUpdate', (filter, changes, options) => {
    assert.deepEqual(filter, { _id: announcementId, advisor: secondAdvisorId, status: 'Scheduled' });
    assert.ok(options.session);
    return { lean: async () => null };
  });
  const { call } = await setup(t, { ...advisor, _id: secondAdvisorId });
  const response = await call(`/${announcementId}/cancel`, { method: 'POST' });
  assert.equal(response.status, 404);
  assert.equal(update.mock.callCount(), 1);
});

test('REQ164 inactive advisors cannot create, preview, list, or cancel announcements', async t => {
  const { call } = await setup(t, { ...advisor, accountStatus: 'Inactive' });
  for (const request of [
    ['/audience-preview', {}], ['/', {}], ['/', { method: 'POST', body: { title: 'T', body: 'B' } }],
    [`/${announcementId}/cancel`, { method: 'POST' }]
  ]) assert.ok([401, 403].includes((await call(request[0], request[1])).status));
});

test('REQ165 delivery and read totals are calculated from persisted receipt status/readAt', async t => {
  t.mock.method(AnnouncementReceipt, 'aggregate', async pipeline => {
    assert.deepEqual(pipeline[0], { $match: { announcement: { $in: [announcementId] } } });
    return [
      { _id: { announcement: announcementId, status: 'Delivered' }, count: 2, readCount: 1 },
      { _id: { announcement: announcementId, status: 'Failed' }, count: 1, readCount: 0 },
      { _id: { announcement: announcementId, status: 'Skipped' }, count: 2, readCount: 0 },
      { _id: { announcement: announcementId, status: 'Pending' }, count: 1, readCount: 0 },
      { _id: { announcement: announcementId, status: 'Sending' }, count: 1, readCount: 0 }
    ];
  });
  const counts = await service.receiptCounts([announcementId]);
  const view = service.announcementView({ _id: announcementId, title: 'News', body: 'Info', status: 'Processing' }, counts.get(announcementId));
  assert.equal(view.recipientCount, 7);
  assert.equal(view.deliveredCount, 2);
  assert.equal(view.readCount, 1);
  assert.equal(view.unreadCount, 1);
  assert.equal(view.failedCount, 1);
  assert.equal(view.skippedCount, 2);
  assert.equal(view.pendingCount, 2);
});

test('REQ165 persists a recipient read once from the existing messages:read event and sends owner-only live counts', async t => {
  const messageId = 'eeeeeeeeeeeeeeeeeeeeeeee';
  const conversationId = 'ffffffffffffffffffffffff';
  const readAt = new Date('2026-12-07T12:00:00.000Z');
  const receiptId = '999999999999999999999999';
  let persistedReadAt = null;
  const announcement = { _id: announcementId, advisor: advisorId, title: 'News', body: 'Info', status: 'Completed' };
  t.mock.method(AdvisingMessage, 'find', filter => {
    assert.deepEqual(filter, { conversation: conversationId, senderRole: 'Advisor', _id: { $lte: messageId }, readAt });
    return { select() { return this; }, lean: async () => [{ _id: messageId, readAt }] };
  });
  t.mock.method(AnnouncementReceipt, 'find', filter => {
    assert.deepEqual(filter, { studentUser: studentId, status: 'Delivered', readAt: null, message: { $in: [messageId] } });
    return { select() { return this; }, lean: async () => persistedReadAt ? [] : [
      { _id: receiptId, announcement: announcementId, message: messageId }
    ] };
  });
  const bulkWrite = t.mock.method(AnnouncementReceipt, 'bulkWrite', async operations => {
    assert.deepEqual(operations[0].updateOne.filter, { _id: receiptId, status: 'Delivered', readAt: null });
    assert.deepEqual(operations[0].updateOne.update, { $set: { readAt } });
    if (persistedReadAt) return { modifiedCount: 0 };
    persistedReadAt = readAt;
    return { modifiedCount: 1 };
  });
  t.mock.method(Announcement, 'find', filter => {
    assert.deepEqual(filter, { _id: { $in: [announcementId] } });
    return { select() { return this; }, lean: async () => [announcement] };
  });
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => [{
    _id: { announcement: announcementId, status: 'Delivered' }, count: 1, readCount: persistedReadAt ? 1 : 0
  }]);
  let resolveLiveUpdate;
  const liveUpdate = new Promise(resolve => { resolveLiveUpdate = resolve; });
  const emit = t.mock.method(chatRealtime, 'emitToUser', (...args) => resolveLiveUpdate(args));
  assert.ok(chat.advisingChatEvents.listenerCount('messages:read') > 0, 'Req 165 subscribes to the existing read event');
  const readEvent = { conversationId, readerId: studentId, upToMessageId: messageId, readAt, participants: [studentId, advisorId] };
  chat.advisingChatEvents.emit('messages:read', readEvent);
  const liveArgs = await liveUpdate;
  assert.equal(persistedReadAt, readAt);
  assert.equal(await service.recordAnnouncementReads(readEvent), 0, 'duplicate read event does not update the receipt again');
  assert.equal(bulkWrite.mock.callCount(), 1);
  assert.equal(emit.mock.callCount(), 1);
  assert.equal(String(liveArgs[0]), advisorId);
  assert.equal(liveArgs[1], 'announcement:updated');
  assert.equal(liveArgs[2].announcement.readCount, 1);
  assert.equal(liveArgs[2].announcement.unreadCount, 0);
  assert.equal(JSON.stringify(liveArgs[2]).includes(studentId), false);
});

test('REQ165 reconciles a persisted chat read if the read-event handler was interrupted', async t => {
  const messageId = 'eeeeeeeeeeeeeeeeeeeeeeee';
  const conversationId = 'ffffffffffffffffffffffff';
  const receiptId = '999999999999999999999999';
  const readAt = new Date('2026-12-07T12:00:00.000Z');
  const announcement = { _id: announcementId, advisor: advisorId, title: 'News', body: 'Info', status: 'Completed' };
  const message = { _id: messageId, sender: advisorId, conversation: conversationId, readAt };
  t.mock.method(Announcement, 'find', filter => filter.advisor ? ({
    sort() { return this; }, limit() { return this; }, lean: async () => [announcement]
  }) : ({ select() { return this; }, lean: async () => [announcement] }));
  t.mock.method(AnnouncementReceipt, 'find', filter => {
    assert.deepEqual(filter, { announcement: { $in: [announcementId] }, status: 'Delivered', readAt: null, message: { $ne: null } });
    return { select(fields) { assert.equal(fields, '_id announcement studentProfile studentUser message'); return this; },
      lean: async () => [{ _id: receiptId, announcement: announcementId, studentProfile: profileId, studentUser: studentId, message: messageId }] };
  });
  t.mock.method(AdvisingMessage, 'find', filter => {
    assert.deepEqual(filter, { _id: { $in: [messageId] }, senderRole: 'Advisor', readAt: { $ne: null } });
    return { select() { return this; }, lean: async () => [message] };
  });
  t.mock.method(AdvisingConversation, 'find', filter => {
    assert.deepEqual(filter, { _id: { $in: [conversationId] } });
    return { select() { return this; }, lean: async () => [{
      _id: conversationId, student: profileId, studentUser: studentId, advisor: advisorId
    }] };
  });
  const bulkWrite = t.mock.method(AnnouncementReceipt, 'bulkWrite', async operations => {
    assert.deepEqual(operations[0].updateOne, {
      filter: { _id: receiptId, status: 'Delivered', readAt: null }, update: { $set: { readAt } }
    });
    return { modifiedCount: 1 };
  });
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => [{
    _id: { announcement: announcementId, status: 'Delivered' }, count: 1, readCount: 1
  }]);
  const [item] = (await service.listAnnouncements(advisor)).announcements;
  assert.equal(item.readCount, 1);
  assert.equal(bulkWrite.mock.callCount(), 1);
});

test('REQ165 reconciliation rejects a receipt linked to a message from another conversation recipient', async t => {
  const messageId = 'eeeeeeeeeeeeeeeeeeeeeeee';
  const conversationId = 'ffffffffffffffffffffffff';
  const receiptId = '999999999999999999999999';
  const readAt = new Date('2026-12-07T12:00:00.000Z');
  const announcement = { _id: announcementId, advisor: advisorId, title: 'News', body: 'Info', status: 'Completed' };
  t.mock.method(Announcement, 'find', filter => filter.advisor ? ({
    sort() { return this; }, limit() { return this; }, lean: async () => [announcement]
  }) : ({ select() { return this; }, lean: async () => [announcement] }));
  t.mock.method(AnnouncementReceipt, 'find', () => ({ select() { return this; }, lean: async () => [{
    _id: receiptId, announcement: announcementId, studentProfile: profileId, studentUser: studentId, message: messageId
  }] }));
  t.mock.method(AdvisingMessage, 'find', () => ({ select() { return this; }, lean: async () => [{
    _id: messageId, sender: advisorId, conversation: conversationId, readAt
  }] }));
  t.mock.method(AdvisingConversation, 'find', () => ({ select() { return this; }, lean: async () => [{
    _id: conversationId, student: profileId, studentUser: '777777777777777777777777', advisor: advisorId
  }] }));
  const bulkWrite = t.mock.method(AnnouncementReceipt, 'bulkWrite', async () => ({ modifiedCount: 1 }));
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => []);
  const [item] = (await service.listAnnouncements(advisor)).announcements;
  assert.equal(item.readCount, 0);
  assert.equal(bulkWrite.mock.callCount(), 0);
});

async function setupWorker(t, { eligible = true, failDelivery = false, failDeliveredReceiptOnce = false,
  crashAfterMessageBeforeReceipt = false, atomicAnnouncementClaim = false, expiredAnnouncementLease = false, expiredReceiptLease = false,
  advisorActive = true, studentActive = true,
  criteria = { incompleteSchedule: false, pendingPayment: false, match: 'any' }, term = null } = {}) {
  const now = new Date('2026-12-07T10:00:00Z');
  const announcement = { _id: announcementId, advisor: advisorId, term, title: 'Office update', body: 'Hours changed',
    criteria, scheduledAt: now, status: 'Processing' };
  const receipt = { _id: 'eeeeeeeeeeeeeeeeeeeeeeee', announcement: announcementId, studentProfile: profileId, studentUser: studentId,
    status: expiredReceiptLease ? 'Sending' : 'Pending', attempts: 1, claimToken: 'claim-token',
    claimUntil: expiredReceiptLease ? new Date(now.getTime() - 1) : null };
  let claims = 0;
  let receiptState = 'Sending';
  let failedDeliveredMark = false;
  let interruptedReceiptWrites = 0;
  let announcementState = expiredAnnouncementLease ? 'Processing' : 'Scheduled';
  let announcementLockUntil = expiredAnnouncementLease ? new Date(now.getTime() - 1) : null;
  t.mock.method(Announcement, 'findOneAndUpdate', filter => ({ lean: async () => {
    if (filter.$or) {
      if (!atomicAnnouncementClaim) return announcement;
      const scheduledDue = announcementState === 'Scheduled' && filter.$or.some(option => option.status === 'Scheduled' && option.scheduledAt.$lte <= now);
      const expired = announcementState === 'Processing' && announcementLockUntil <= now && filter.$or.some(option => option.status === 'Processing' && option.lockUntil.$lte <= now);
      if (!scheduledDue && !expired) return null;
      announcementState = 'Processing';
      announcementLockUntil = new Date(now.getTime() + 60_000);
      return announcement;
    }
    if (filter.status === 'Scheduled' && filter.advisor) {
      if (announcementState !== 'Scheduled') return null;
      announcementState = 'Cancelled';
      return { ...announcement, status: 'Cancelled' };
    }
    return { ...announcement, status: 'Completed' };
  } }));
  t.mock.method(Announcement, 'updateOne', async () => ({}));
  t.mock.method(AnnouncementReceipt, 'findOneAndUpdate', filter => ({ lean: async () => {
    const claimNumber = ++claims;
    if (expiredReceiptLease || crashAfterMessageBeforeReceipt) assert.ok(filter.$or.some(option => option.status === 'Sending' && option.claimUntil.$lte instanceof Date));
    if (failDeliveredReceiptOnce) assert.ok(filter.$or.some(option => option.status === 'Failed'));
    const claimed = crashAfterMessageBeforeReceipt ? claimNumber <= 2 : claimNumber % 2 === 1;
    return claimed ? { ...receipt, attempts: crashAfterMessageBeforeReceipt ? claimNumber : Math.ceil(claimNumber / 2) } : null;
  } }));
  const receiptUpdate = t.mock.method(AnnouncementReceipt, 'updateOne', async (filter, update) => {
    const nextStatus = update.$set.status;
    if (crashAfterMessageBeforeReceipt && interruptedReceiptWrites < 2) {
      interruptedReceiptWrites++;
      throw new Error('simulated worker interruption');
    }
    if (failDeliveredReceiptOnce && nextStatus === 'Delivered' && !failedDeliveredMark) {
      failedDeliveredMark = true;
      throw new Error('receipt write interrupted');
    }
    receiptState = nextStatus;
    return {};
  });
  t.mock.method(AnnouncementReceipt, 'countDocuments', async filter => filter.status === 'Failed' && receiptState === 'Failed' ? 1 : 0);
  t.mock.method(AnnouncementReceipt, 'findOne', () => ({ sort() { return this; }, select() { return this; }, lean: async () => ({ nextAttemptAt: new Date(now.getTime() + 15_000) }) }));
  t.mock.method(AnnouncementReceipt, 'aggregate', async () => []);
  t.mock.method(User, 'findOne', () => ({ select() { return this; }, lean: async () => advisorActive ? advisor : null }));
  t.mock.method(StudentProfile, 'find', () => ({ select() { return this; }, populate() { return this; }, lean: async () => eligible ? [
    { _id: profileId, user: { _id: studentId, role: 'Student', accountStatus: studentActive ? 'Active' : 'Inactive' } }
  ] : [] }));
  t.mock.method(AdvisingMessage, 'findById', () => ({ select() { return this; }, lean: async () => null }));
  const opened = t.mock.method(chat, 'openConversation', async () => {
    if (failDelivery) throw new Error('temporary delivery failure');
    return { conversation: { id: 'conversation-id' } };
  });
  const authorized = t.mock.method(chat, 'authorizeConversation', async (user, id) => {
    assert.equal(user._id, advisorId); assert.equal(id, 'conversation-id'); return { conversation: { _id: id } };
  });
  const posted = t.mock.method(chat, 'postMessage', async args => ({ message: { id: 'message-id', createdAt: now }, duplicate: posted.mock.callCount() > 0 }));
  return { now, opened, authorized, posted, receiptUpdate };
}

test('REQ164 rechecks assignment at due delivery and uses the shared authorized message pipeline with an idempotency key', async t => {
  const { now, opened, authorized, posted } = await setupWorker(t);
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.delivered, 1);
  assert.equal(opened.mock.callCount(), 1);
  assert.equal(authorized.mock.callCount(), 1);
  const payload = posted.mock.calls[0].arguments[0];
  assert.equal(payload.kind, 'Text');
  assert.equal(payload.body, 'Office update\n\nHours changed');
  assert.equal(payload.clientMessageId, `announcement_${announcementId}_${profileId}`);
});

test('REQ164 skips a student who is no longer assigned/eligible before delivery', async t => {
  const { now, opened, posted } = await setupWorker(t, { eligible: false });
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.skipped, 1);
  assert.equal(opened.mock.callCount(), 0);
  assert.equal(posted.mock.callCount(), 0);
});

test('REQ164 skips a student account that becomes inactive before delivery', async t => {
  const { now, opened } = await setupWorker(t, { studentActive: false });
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.skipped, 1);
  assert.equal(opened.mock.callCount(), 0);
});

test('REQ164 skips delivery when the advisor is no longer active', async t => {
  const { now, opened } = await setupWorker(t, { advisorActive: false });
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.skipped, 1);
  assert.equal(opened.mock.callCount(), 0);
});

test('REQ164 rechecks incomplete schedules against the term current at delivery, including term changes', async t => {
  const currentTermId = 'ffffffffffffffffffffffff';
  const priorTermId = '999999999999999999999999';
  const currentTerm = { _id: currentTermId, termCode: 'S27' };
  const { now, opened } = await setupWorker(t, {
    criteria: { incompleteSchedule: true, pendingPayment: false, match: 'any' }, term: priorTermId
  });
  t.mock.method(AcademicTerm, 'findOne', filter => {
    assert.ok(filter.termStart?.$lte instanceof Date);
    assert.ok(filter.termEnd?.$gte instanceof Date);
    return { sort() { return this; }, then(resolve) { resolve(currentTerm); } };
  });
  t.mock.method(Schedule, 'find', filter => {
    assert.equal(String(filter.term), currentTermId);
    return { select() { return this; }, lean: async () => [{ student: profileId, status: 'Processed' }] };
  });
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.skipped, 1);
  assert.equal(opened.mock.callCount(), 0);
});

test('REQ164 records transient delivery failures for bounded delayed retry', async t => {
  const { now, opened, receiptUpdate } = await setupWorker(t, { failDelivery: true });
  const result = await service.runAnnouncementWorker({ now });
  assert.equal(result.failed, 1);
  assert.equal(result.status, 'Processing');
  assert.equal(opened.mock.callCount(), 1);
  const update = receiptUpdate.mock.calls[0].arguments[1].$set;
  assert.equal(update.status, 'Failed');
  assert.equal(update.lastError, 'temporary delivery failure');
  assert.ok(update.nextAttemptAt > now);
});

test('REQ164 claims due work atomically once and recovers expired announcement and receipt leases', async t => {
  const due = await setupWorker(t, { atomicAnnouncementClaim: true });
  const results = await Promise.all([
    service.runAnnouncementWorker({ now: due.now }),
    service.runAnnouncementWorker({ now: due.now })
  ]);
  assert.equal(results.filter(result => result.claimed).length, 1);
  assert.equal(due.posted.mock.callCount(), 1);

  const expired = await setupWorker(t, { atomicAnnouncementClaim: true, expiredAnnouncementLease: true, expiredReceiptLease: true });
  const recovered = await service.runAnnouncementWorker({ now: expired.now });
  assert.equal(recovered.delivered, 1);
  assert.equal(expired.posted.mock.callCount(), 1);
});

test('REQ164 delivery claim wins a cancellation race without cancelling an in-flight announcement', async t => {
  const worker = await setupWorker(t, { atomicAnnouncementClaim: true });
  const session = { withTransaction: work => work(session), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  const workerRun = service.runAnnouncementWorker({ now: worker.now });
  const cancelRun = service.cancelAnnouncement(advisor, announcementId).then(() => null, error => error.status);
  const [delivered, cancelStatus] = await Promise.all([workerRun, cancelRun]);
  assert.equal(delivered.delivered, 1);
  assert.equal(cancelStatus, 404);
  assert.equal(worker.posted.mock.callCount(), 1);
});

test('REQ164 recovers after message persistence but before receipt update without creating a duplicate message', async t => {
  const { now, posted } = await setupWorker(t, { failDeliveredReceiptOnce: true });
  const first = await service.runAnnouncementWorker({ now });
  assert.equal(first.failed, 1);
  const restartedAt = new Date(now.getTime() + 15_000);
  const second = await service.runAnnouncementWorker({ now: restartedAt });
  assert.equal(second.delivered, 1);
  assert.equal(posted.mock.callCount(), 2);
  const ids = posted.mock.calls.map(call => call.arguments[0].clientMessageId);
  assert.deepEqual(ids, [`announcement_${announcementId}_${profileId}`, `announcement_${announcementId}_${profileId}`]);
});

test('REQ164 restart recovers an expired Sending lease after message success and resolves the retry as a duplicate', async t => {
  const { now, posted } = await setupWorker(t, { crashAfterMessageBeforeReceipt: true });
  t.mock.method(console, 'error', () => {});
  const interrupted = await service.runAnnouncementWorker({ now });
  assert.equal(interrupted.status, 'Processing');
  const restartedAt = new Date(now.getTime() + 120_001);
  const recovered = await service.runAnnouncementWorker({ now: restartedAt });
  assert.equal(recovered.delivered, 1, JSON.stringify(recovered));
  assert.equal(posted.mock.callCount(), 2);
  assert.equal(posted.mock.calls[1].arguments[0].clientMessageId, posted.mock.calls[0].arguments[0].clientMessageId);
});
