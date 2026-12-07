const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AdvisorOutOfOffice = require('../models/AdvisorOutOfOffice');
const AdvisorAutoReplyJob = require('../models/AdvisorAutoReplyJob');
const AdvisingConversation = require('../models/AdvisingConversation');
const AdvisingMessage = require('../models/AdvisingMessage');
const chat = require('../services/advisingChat');
const service = require('../services/advisorOutOfOffice');
const createApp = require('../app');

const advisorId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const studentId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const conversationId = 'cccccccccccccccccccccccc';
const configId = 'dddddddddddddddddddddddd';
const messageId = 'eeeeeeeeeeeeeeeeeeeeeeee';
const advisor = { _id: advisorId, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0,
  email: 'advisor@guc.edu.eg', fullName: 'Advisor' };
const activeConfig = (startAt = new Date(Date.now() - 60_000), endAt = new Date(Date.now() + 3_600_000)) => ({
  _id: configId, advisor: advisorId, startAt, endAt, autoReply: 'I am away. I will reply when I return.', enabled: true, status: 'Active'
});

function mockReplyPipeline(t, config = activeConfig(), {
  duplicate = false, advisorUser = advisor, configResponses = [config], initialJob = null, storedConfig = config, onPost
} = {}) {
  const conversation = { _id: conversationId, studentUser: studentId, advisor: advisorId };
  const sourceMessage = { _id: messageId, conversation: conversationId, sender: studentId,
    senderRole: 'Student', kind: 'Text', automated: false, thread: null };
  let job = initialJob;
  let configRead = 0;
  const jobId = '999999999999999999999999';
  t.mock.method(AdvisingConversation, 'findById', () => ({ lean: async () => conversation }));
  t.mock.method(AdvisingMessage, 'findById', id => ({ select() { return this; }, lean: async () => ({ ...sourceMessage, _id: id }) }));
  t.mock.method(AdvisorOutOfOffice, 'findOne', filter => ({ lean: async () => {
    if (filter._id) {
      assert.equal(String(filter._id), String(config._id), 'a job lookup uses its referenced out-of-office config ID, not its own job ID');
      assert.equal(String(filter.advisor), String(config.advisor));
      assert.equal(new Date(filter.startAt.$eq).getTime(), new Date(config.startAt).getTime());
    }
    const value = configResponses[Math.min(configRead, configResponses.length - 1)]; configRead++; return value;
  } }));
  t.mock.method(AdvisorOutOfOffice, 'findById', () => ({ select() { return this; }, lean: async () => storedConfig }));
  t.mock.method(User, 'findById', () => ({ select() { return this; }, lean: async () => advisorUser }));
  const authorize = t.mock.method(chat, 'authorizeConversation', async (user, id) => {
    assert.equal(user, advisorUser); assert.equal(id, conversationId); return { conversation };
  });
  const post = t.mock.method(chat, 'postMessage', async options => {
    onPost?.(options);
    return { duplicate, message: { id: 'f'.repeat(24), kind: options.kind } };
  });
  const jobFindOneAndUpdate = t.mock.method(AdvisorAutoReplyJob, 'findOneAndUpdate', (filter, update) => {
    if (filter.status === 'Pending') {
      if (job?.status !== 'Pending') return { lean: async () => null };
      job = { ...job, ...update.$set, attempts: job.attempts + 1 };
      return { lean: async () => job };
    }
    if (!job) job = { _id: jobId, ...update.$setOnInsert };
    return { lean: async () => job };
  });
  t.mock.method(AdvisorAutoReplyJob, 'findById', () => ({ lean: async () => job }));
  const jobUpdate = t.mock.method(AdvisorAutoReplyJob, 'updateOne', async (filter, update) => {
    if (job && filter.claimToken === job.claimToken) job = { ...job, ...update.$set };
    return { modifiedCount: 1 };
  });
  return { conversation, sourceMessage, get job() { return job; }, authorize, post, jobFindOneAndUpdate, jobUpdate };
}

async function setup(t, user = advisor) {
  t.mock.method(AuthSession, 'findOne', async () => ({ user: user._id || advisorId, authVersion: 0 }));
  t.mock.method(User, 'findById', () => ({ select: async () => user }));
  const server = createApp({ secret: 'out-of-office-test-secret-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = (path, { method = 'GET', body, loggedIn = true } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/advisor-out-of-office${path}`, {
    method,
    headers: { 'X-Requested-With': 'GUC-Portal', Cookie: loggedIn ? `guc_session=${'a'.repeat(64)}` : '', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { call };
}

test('REQ166 validates explicit time zones, a future end, ordered dates and a nonempty response', () => {
  const valid = { startAt: '2027-01-01T10:00:00+02:00', endAt: '2027-01-05T10:00:00+02:00', autoReply: ' Away ' };
  assert.equal(service.validateConfig(valid, new Date('2026-12-07T00:00:00Z')).autoReply, 'Away');
  for (const value of [
    { ...valid, startAt: '2027-01-01T10:00:00' },
    { ...valid, startAt: '2027-01-06T10:00:00Z' },
    { ...valid, endAt: '2026-12-06T10:00:00Z' },
    { ...valid, autoReply: '  ' },
    { ...valid, enabled: 'yes' },
    { ...valid, extra: 'ignored?' }
  ]) assert.throws(() => service.validateConfig(value, new Date('2026-12-07T00:00:00Z')), { status: 400 });
  assert.equal(service.stateFor({ enabled: false, startAt: valid.startAt, endAt: valid.endAt }, new Date('2027-01-02T00:00:00Z')), 'Disabled');
  assert.equal(service.stateFor({ enabled: true, startAt: valid.startAt, endAt: valid.endAt }, new Date('2026-12-31T00:00:00Z')), 'Scheduled');
  assert.equal(service.stateFor({ enabled: true, startAt: valid.startAt, endAt: valid.endAt }, new Date('2027-01-02T00:00:00Z')), 'Active');
  assert.equal(service.stateFor({ enabled: true, startAt: valid.startAt, endAt: valid.endAt }, new Date('2027-01-06T00:00:00Z')), 'Ended');
});

test('REQ166 advisors create and edit only their own out-of-office configuration through the API', async t => {
  let stored = null;
  const findOne = t.mock.method(AdvisorOutOfOffice, 'findOne', filter => {
    assert.deepEqual(filter, { advisor: advisorId });
    return { select() { return this; }, lean: async () => stored && { enabled: stored.enabled } };
  });
  const write = t.mock.method(AdvisorOutOfOffice, 'findOneAndUpdate', (filter, update) => {
    assert.deepEqual(filter, { advisor: advisorId });
    stored = { _id: configId, ...update.$set, updatedAt: new Date('2026-12-07T00:00:00Z') };
    return { lean: async () => stored };
  });
  const { call } = await setup(t);
  const body = { startAt: new Date(Date.now() + 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), autoReply: 'Away' };
  assert.equal((await call('/', { method: 'PUT', body })).status, 200);
  assert.equal((await call('/', { method: 'PUT', body: { ...body, autoReply: 'Back soon' } })).status, 200);
  assert.equal(stored.autoReply, 'Back soon');
  assert.equal(stored.advisor, undefined, 'the owner filter comes only from the authenticated user');
  assert.equal((await call('/')).status, 200);
  assert.equal(findOne.mock.callCount(), 3);
  assert.equal(write.mock.callCount(), 2);
});

test('REQ166 rejects students, inactive advisors and anonymous callers before reading configuration', async t => {
  const find = t.mock.method(AdvisorOutOfOffice, 'findOne', () => { throw new Error('unauthorized config read'); });
  for (const user of [
    { ...advisor, role: 'Student' },
    { ...advisor, accountStatus: 'Inactive' },
    { ...advisor, inAdvisingSystem: false }
  ]) {
    const { call } = await setup(t, user);
    assert.ok([401, 403].includes((await call('/')).status));
  }
  const { call } = await setup(t);
  assert.equal((await call('/', { loggedIn: false })).status, 401);
  assert.equal(find.mock.callCount(), 0);
});

test('REQ166 enables and disables a saved period and refuses to re-enable an expired period', async t => {
  let stored = { ...activeConfig(), endAt: new Date(Date.now() + 60_000) };
  t.mock.method(AdvisorOutOfOffice, 'findOne', () => ({ lean: async () => stored }));
  t.mock.method(AdvisorOutOfOffice, 'findOneAndUpdate', (filter, update) => {
    assert.equal(String(filter.advisor ?? advisorId), advisorId);
    stored = { ...stored, ...update.$set };
    return { lean: async () => stored };
  });
  const { call } = await setup(t);
  assert.equal((await call('/enabled', { method: 'PATCH', body: { enabled: false } })).status, 200);
  assert.equal(stored.status, 'Disabled');
  assert.equal((await call('/enabled', { method: 'PATCH', body: { enabled: true } })).status, 200);
  stored.endAt = new Date(Date.now() - 1000);
  assert.equal((await call('/enabled', { method: 'PATCH', body: { enabled: true } })).status, 400);
});

test('REQ166 scheduler recovers scheduled, active and ended state from persisted periods', async t => {
  const now = new Date('2027-01-03T12:00:00Z');
  const configs = [
    { _id: '1'.repeat(24), enabled: true, startAt: new Date('2027-01-04T00:00:00Z'), endAt: new Date('2027-01-05T00:00:00Z'), status: 'Ended' },
    { _id: '2'.repeat(24), enabled: true, startAt: new Date('2027-01-01T00:00:00Z'), endAt: new Date('2027-01-05T00:00:00Z'), status: 'Scheduled' },
    { _id: '3'.repeat(24), enabled: true, startAt: new Date('2027-01-01T00:00:00Z'), endAt: new Date('2027-01-02T00:00:00Z'), status: 'Active' },
    { _id: '4'.repeat(24), enabled: false, startAt: new Date('2027-01-01T00:00:00Z'), endAt: new Date('2027-01-05T00:00:00Z'), status: 'Active' }
  ];
  t.mock.method(AdvisorOutOfOffice, 'find', () => ({ select() { return this; }, lean: async () => configs }));
  const changes = [];
  t.mock.method(AdvisorOutOfOffice, 'updateOne', async (filter, update) => {
    changes.push([filter._id, update.$set.status]);
    return { modifiedCount: 1 };
  });
  t.mock.method(AdvisorAutoReplyJob, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(AdvisingConversation, 'find', () => ({ select() { return this; }, lean: async () => [] }));
  t.mock.method(AdvisorAutoReplyJob, 'find', () => ({
    select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => []
  }));
  assert.deepEqual(await service.runOutOfOfficeWorker({ now }), { checked: 4, active: 1, updated: 4, due: 0, queued: 0, processed: 0 });
  assert.deepEqual(changes.map(([, status]) => status), ['Scheduled', 'Active', 'Ended', 'Disabled']);
});

test('REQ166 replies to a student message through postMessage, preserving identity and period metadata', async t => {
  const config = activeConfig();
  const pipeline = mockReplyPipeline(t, config);
  const result = await service.handleIncomingMessage({
    conversationId, senderId: studentId,
    message: { id: messageId, sender: studentId, senderRole: 'Student', kind: 'Text', automated: false }
  });
  assert.equal(result.sent, true);
  assert.ok(chat.advisingChatEvents.listenerCount('message:created') > 0);
  assert.equal(pipeline.authorize.mock.callCount(), 1);
  assert.equal(pipeline.post.mock.callCount(), 1);
  const options = pipeline.post.mock.calls[0].arguments[0];
  assert.deepEqual(options.context, { conversation: pipeline.conversation });
  assert.equal(options.sender, advisor);
  assert.equal(options.kind, 'AutoReply');
  assert.equal(options.body, config.autoReply);
  assert.equal(options.extraFields.automated, true);
  assert.match(options.clientMessageId, /^ooo_[A-Za-z0-9_-]{40}$/);
  assert.equal(pipeline.job.status, 'Completed');
});

test('REQ166 active Cairo-local period delivers from the persisted student message event', async t => {
  const now = new Date();
  const toCairoIso = date => {
    const local = new Date(date.getTime() + 2 * 60 * 60 * 1000);
    return `${local.toISOString().slice(0, 19)}+02:00`;
  };
  const config = activeConfig(
    new Date(toCairoIso(new Date(now.getTime() - 60_000))),
    new Date(toCairoIso(new Date(now.getTime() + 60_000)))
  );
  let resolvePost;
  const replyObserved = new Promise(resolve => { resolvePost = resolve; });
  const pipeline = mockReplyPipeline(t, config, { onPost: resolvePost });

  chat.advisingChatEvents.emit('message:created', {
    message: { id: messageId, sender: studentId, senderRole: 'Student', kind: 'Text', automated: false },
    conversationId, senderId: studentId
  });
  const sentOptions = await replyObserved;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sentOptions.kind, 'AutoReply');
  assert.equal(sentOptions.sender, advisor);
  assert.equal(sentOptions.extraFields.automated, true);
  assert.match(sentOptions.clientMessageId, /^ooo_[A-Za-z0-9_-]{40}$/);
  assert.equal(pipeline.job.status, 'Completed');
});

test('REQ166 resolves a due job against its referenced OOO config rather than the job document ID', async t => {
  const config = activeConfig();
  const pendingJob = { _id: '999999999999999999999999', config: config._id, advisor: advisorId,
    periodStartAt: config.startAt, conversation: conversationId, sourceMessage: messageId,
    status: 'Pending', attempts: 0, nextAttemptAt: new Date() };
  const pipeline = mockReplyPipeline(t, config, { initialJob: pendingJob });

  const result = await service.processAutoReplyJob(pendingJob._id);
  assert.equal(result.sent, true);
  assert.equal(pipeline.post.mock.callCount(), 1);
  assert.equal(pipeline.job.status, 'Completed');
});

test('REQ166 ignores advisor messages, auto-replies and mismatched student senders', async t => {
  const conversationLookup = t.mock.method(AdvisingConversation, 'findById', () => { throw new Error('must not look up ignored events'); });
  for (const event of [
    { senderId: advisorId, message: { sender: advisorId, senderRole: 'Advisor', kind: 'Text' } },
    { senderId: studentId, message: { sender: advisorId, senderRole: 'Student', kind: 'Text' } },
    { senderId: advisorId, message: { sender: advisorId, senderRole: 'Advisor', kind: 'AutoReply', automated: true } },
    { senderId: studentId, message: { sender: studentId, senderRole: 'Student', kind: 'AutoReply', automated: true } }
  ]) {
    const result = await service.handleIncomingMessage({ ...event, conversationId });
    assert.equal(result.sent, false);
  }
  assert.equal(conversationLookup.mock.callCount(), 0);
});

test('REQ166 sends no response outside the active period', async t => {
  const context = { conversation: { _id: conversationId, studentUser: studentId, advisor: advisorId } };
  t.mock.method(AdvisingConversation, 'findById', () => ({ lean: async () => context.conversation }));
  t.mock.method(AdvisorOutOfOffice, 'findOne', () => ({ lean: async () => null }));
  const event = { conversationId, senderId: studentId,
    message: { id: messageId, sender: studentId, senderRole: 'Student', kind: 'Text' } };
  assert.equal((await service.handleIncomingMessage(event)).reason, 'not-out-of-office');
});

test('REQ166 inactive advisors cannot authorize or send an automatic response', async t => {
  const pipeline = mockReplyPipeline(t, activeConfig(), { advisorUser: { ...advisor, accountStatus: 'Inactive' } });
  const result = await service.handleIncomingMessage({
    conversationId, senderId: studentId,
    message: { id: messageId, sender: studentId, senderRole: 'Student', kind: 'Text' }
  });
  assert.equal(result.reason, 'advisor-inactive');
  assert.equal(pipeline.authorize.mock.callCount(), 0);
  assert.equal(pipeline.post.mock.callCount(), 0);
});

test('REQ166 duplicate and concurrent events use one stable per-period message ID', async t => {
  const config = activeConfig();
  const pipeline = mockReplyPipeline(t, config);
  const event = { conversationId, senderId: studentId,
    message: { id: messageId, sender: studentId, senderRole: 'Student', kind: 'Text' } };
  const results = await Promise.all([
    service.handleIncomingMessage(event),
    service.handleIncomingMessage({ ...event, message: { ...event.message, id: '1'.repeat(24) } })
  ]);
  assert.equal(new Set(pipeline.post.mock.calls.map(call => call.arguments[0].clientMessageId)).size, 1);
  assert.equal(pipeline.post.mock.callCount(), 1);
  assert.equal(results.filter(result => result.sent).length, 1);
  assert.equal(pipeline.job.status, 'Completed');
  assert.equal(service.autoReplyClientMessageId(config, conversationId), service.autoReplyClientMessageId(config, conversationId));
});

test('REQ166 recovery queues a persisted student message missed before the in-memory listener ran', async t => {
  const now = new Date();
  const config = activeConfig(new Date(now.getTime() - 60_000), new Date(now.getTime() + 3_600_000));
  const conversation = { _id: conversationId, studentUser: studentId, advisor: advisorId };
  const sourceMessage = { _id: messageId, conversation: conversationId, sender: studentId,
    senderRole: 'Student', kind: 'Text', automated: false, thread: null };
  const queued = [];
  let storedJob = null;
  const jobId = '999999999999999999999999';
  t.mock.method(AdvisorOutOfOffice, 'find', () => ({ select() { return this; }, lean: async () => [config] }));
  t.mock.method(AdvisorOutOfOffice, 'updateOne', async () => ({ modifiedCount: 1 }));
  t.mock.method(AdvisorOutOfOffice, 'findOne', () => ({ lean: async () => config }));
  t.mock.method(AdvisingConversation, 'find', () => ({ select() { return this; }, lean: async () => [conversation] }));
  t.mock.method(AdvisingConversation, 'findById', () => ({ lean: async () => conversation }));
  t.mock.method(AdvisingMessage, 'aggregate', async pipeline => {
    assert.equal(pipeline[0].$match.senderRole, 'Student');
    assert.equal(pipeline[0].$match.createdAt.$gte.getTime(), config.startAt.getTime());
    return [{ _id: conversationId, sourceMessage: messageId }];
  });
  t.mock.method(AdvisingMessage, 'findById', () => ({ select() { return this; }, lean: async () => sourceMessage }));
  t.mock.method(AdvisorAutoReplyJob, 'find', filter => ({
    select() { return this; }, sort() { return this; }, limit() { return this; },
    lean: async () => filter.status === 'Pending' ? (storedJob?.status === 'Pending' ? [{ _id: jobId }] : []) : []
  }));
  t.mock.method(AdvisorAutoReplyJob, 'findOneAndUpdate', (filter, update) => {
    if (!storedJob) { storedJob = { _id: jobId, ...update.$setOnInsert }; queued.push(storedJob); }
    if (filter.status === 'Pending') storedJob = { ...storedJob, ...update.$set, attempts: storedJob.attempts + 1 };
    return { lean: async () => storedJob };
  });
  t.mock.method(AdvisorAutoReplyJob, 'findById', () => ({ lean: async () => storedJob }));
  t.mock.method(AdvisorAutoReplyJob, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(AdvisorAutoReplyJob, 'updateOne', async (filter, update) => {
    storedJob = { ...storedJob, ...update.$set };
    return { modifiedCount: 1 };
  });
  t.mock.method(User, 'findById', () => ({ select() { return this; }, lean: async () => advisor }));
  t.mock.method(chat, 'authorizeConversation', async () => ({ conversation }));
  const post = t.mock.method(chat, 'postMessage', async options => ({ duplicate: false, message: { id: 'f'.repeat(24), kind: options.kind } }));

  const result = await service.runOutOfOfficeWorker({ now });
  assert.deepEqual(result, { checked: 1, active: 1, updated: 1, due: 1, queued: 1, processed: 1 });
  assert.equal(queued.length, 1);
  assert.equal(storedJob.status, 'Completed');
  assert.equal(storedJob.sourceMessage, messageId);
  assert.equal(post.mock.callCount(), 1);
  assert.match(post.mock.calls[0].arguments[0].clientMessageId, /^ooo_[A-Za-z0-9_-]{40}$/);
});

test('REQ166 recovery retries an expired job lease with the same message ID and completes a prior persisted reply as a duplicate', async t => {
  const now = new Date();
  const config = activeConfig(new Date(now.getTime() - 60_000), new Date(now.getTime() + 3_600_000));
  const jobId = '999999999999999999999999';
  const sourceMessage = { _id: messageId, conversation: conversationId, sender: studentId,
    senderRole: 'Student', kind: 'Text', automated: false, thread: null };
  let storedJob = { _id: jobId, config: config._id, advisor: advisorId, periodStartAt: config.startAt,
    conversation: conversationId, sourceMessage: messageId, status: 'Processing', attempts: 1,
    claimUntil: new Date(now.getTime() - 1000), claimToken: 'previous-worker', nextAttemptAt: now };
  const context = { conversation: { _id: conversationId, studentUser: studentId, advisor: advisorId } };
  t.mock.method(AdvisorOutOfOffice, 'find', () => ({ select() { return this; }, lean: async () => [config] }));
  t.mock.method(AdvisorOutOfOffice, 'updateOne', async () => ({ modifiedCount: 0 }));
  t.mock.method(AdvisorOutOfOffice, 'findOne', () => ({ lean: async () => config }));
  t.mock.method(AdvisingConversation, 'find', () => ({ select() { return this; }, lean: async () => [context.conversation] }));
  t.mock.method(AdvisingConversation, 'findById', () => ({ lean: async () => context.conversation }));
  t.mock.method(AdvisingMessage, 'aggregate', async () => []);
  t.mock.method(AdvisingMessage, 'findById', () => ({ select() { return this; }, lean: async () => sourceMessage }));
  t.mock.method(AdvisorAutoReplyJob, 'find', filter => ({
    select() { return this; }, sort() { return this; }, limit() { return this; },
    lean: async () => filter.nextAttemptAt
      ? (storedJob.status === 'Pending' ? [{ _id: jobId }] : [])
      : [{ conversation: conversationId }]
  }));
  t.mock.method(AdvisorAutoReplyJob, 'findOneAndUpdate', (filter, update) => {
    storedJob = { ...storedJob, ...update.$set, attempts: storedJob.attempts + 1 };
    return { lean: async () => storedJob };
  });
  t.mock.method(AdvisorAutoReplyJob, 'findById', () => ({ lean: async () => storedJob }));
  t.mock.method(AdvisorAutoReplyJob, 'updateMany', async (filter, update) => {
    if (filter.status === 'Processing') storedJob = { ...storedJob, ...update.$set };
    return { modifiedCount: 1 };
  });
  t.mock.method(AdvisorAutoReplyJob, 'updateOne', async (filter, update) => {
    storedJob = { ...storedJob, ...update.$set };
    return { modifiedCount: 1 };
  });
  t.mock.method(User, 'findById', () => ({ select() { return this; }, lean: async () => advisor }));
  t.mock.method(chat, 'authorizeConversation', async () => context);
  const post = t.mock.method(chat, 'postMessage', async options => ({ duplicate: true, message: { id: 'f'.repeat(24), kind: options.kind } }));

  const result = await service.runOutOfOfficeWorker({ now });
  assert.deepEqual(result, { checked: 1, active: 1, updated: 0, due: 1, queued: 0, processed: 1 });
  assert.equal(post.mock.callCount(), 1);
  assert.equal(storedJob.status, 'Completed');
  assert.match(post.mock.calls[0].arguments[0].clientMessageId, /^ooo_[A-Za-z0-9_-]{40}$/);
});

test('REQ166 worker claims an existing due job before scanning for missing event jobs', async t => {
  const now = new Date();
  const config = activeConfig(new Date(now.getTime() - 60_000), new Date(now.getTime() + 3_600_000));
  const jobId = '999999999999999999999999';
  const pendingJob = { _id: jobId, config: config._id, advisor: advisorId, periodStartAt: config.startAt,
    conversation: conversationId, sourceMessage: messageId, status: 'Pending', attempts: 0,
    nextAttemptAt: new Date(now.getTime() - 1000) };
  const pipeline = mockReplyPipeline(t, config, { initialJob: pendingJob });
  t.mock.method(AdvisorOutOfOffice, 'find', () => ({ select() { return this; }, lean: async () => [config] }));
  t.mock.method(AdvisorOutOfOffice, 'updateOne', async () => ({ modifiedCount: 0 }));
  t.mock.method(AdvisorAutoReplyJob, 'updateMany', async () => ({ modifiedCount: 0 }));
  t.mock.method(AdvisorAutoReplyJob, 'find', filter => ({
    select() { return this; }, sort() { return this; }, limit() { return this; },
    lean: async () => filter.status === 'Pending'
      ? (pipeline.job.status === 'Pending' ? [{ _id: jobId }] : [])
      : [{ conversation: conversationId }]
  }));
  t.mock.method(AdvisingConversation, 'find', () => ({
    select() { return this; },
    lean: async () => {
      assert.equal(pipeline.job.status, 'Completed', 'due delivery finishes before the broad recovery scan');
      return [{ _id: conversationId }];
    }
  }));
  t.mock.method(AdvisingMessage, 'aggregate', async () => []);

  const result = await service.runOutOfOfficeWorker({ now });
  assert.deepEqual(result, { checked: 1, active: 1, updated: 0, due: 1, queued: 0, processed: 1 });
  assert.equal(pipeline.post.mock.callCount(), 1);
});

test('REQ166 a disable racing with a pending delivery stops it at the final configuration check', async t => {
  const config = activeConfig();
  const pendingJob = { _id: '999999999999999999999999', config: config._id, advisor: advisorId,
    periodStartAt: config.startAt, conversation: conversationId, sourceMessage: messageId,
    status: 'Pending', attempts: 0, nextAttemptAt: new Date() };
  const pipeline = mockReplyPipeline(t, config, { initialJob: pendingJob, configResponses: [config, config, null] });
  const result = await service.processAutoReplyJob(pendingJob._id);
  assert.equal(result.reason, 'disabled-or-expired');
  assert.equal(pipeline.post.mock.callCount(), 0);
  assert.equal(pipeline.job.status, 'Pending');
});

test('REQ166 expiration while a reply is pending expires the job without posting', async t => {
  const now = new Date();
  const config = { ...activeConfig(), endAt: new Date(now.getTime() - 1000) };
  const pendingJob = { _id: '999999999999999999999999', config: config._id, advisor: advisorId,
    periodStartAt: config.startAt, conversation: conversationId, sourceMessage: messageId,
    status: 'Pending', attempts: 0, nextAttemptAt: now };
  const pipeline = mockReplyPipeline(t, config, { initialJob: pendingJob, configResponses: [null], storedConfig: config });
  const result = await service.processAutoReplyJob(pendingJob._id, { now });
  assert.equal(result.reason, 'period-inactive');
  assert.equal(pipeline.post.mock.callCount(), 0);
  assert.equal(pipeline.job.status, 'Expired');
});
