const { createHash, randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const AdvisorOutOfOffice = require('../models/AdvisorOutOfOffice');
const AdvisorAutoReplyJob = require('../models/AdvisorAutoReplyJob');
const AdvisingConversation = require('../models/AdvisingConversation');
const AdvisingMessage = require('../models/AdvisingMessage');
const User = require('../models/User');
const chat = require('./advisingChat');

const BODY_MAX = 4000;
const JOB_LEASE_MS = 60_000;
const JOB_BATCH_SIZE = 50;
const MAX_JOB_ATTEMPTS = 5;
const JOB_RETRY_DELAYS_MS = [15_000, 60_000, 5 * 60_000, 15 * 60_000];
const DATE_WITH_ZONE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|([+-])(\d{2}):(\d{2}))$/i;
const idOf = value => String(value?._id ?? value ?? '');
const sameId = (left, right) => left != null && right != null && idOf(left) === idOf(right);

class OutOfOfficeError extends Error {
  constructor(status, message, code = 'INVALID_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function requireActiveAdvisor(user) {
  if (user?.role !== 'Advisor' || user.accountStatus !== 'Active' || user.inAdvisingSystem !== true) {
    throw new OutOfOfficeError(403, 'Only active advisors in the advising system can manage out-of-office settings.', 'FORBIDDEN');
  }
}

function parseDate(value, fieldName) {
  const match = typeof value === 'string' ? DATE_WITH_ZONE.exec(value) : null;
  if (!match) {
    throw new OutOfOfficeError(400, `${fieldName} must include a date, time and time-zone offset.`);
  }
  const [, year, month, day, hour, minute, second = '0', , offsetHour = '0', offsetMinute = '0'] = match;
  const calendarDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (calendarDate.getUTCFullYear() !== Number(year) || calendarDate.getUTCMonth() !== Number(month) - 1 ||
    calendarDate.getUTCDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59 ||
    Number(offsetHour) > 23 || Number(offsetMinute) > 59) {
    throw new OutOfOfficeError(400, `${fieldName} is not a valid date and time.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new OutOfOfficeError(400, `${fieldName} is not a valid date and time.`);
  return date;
}

function validateConfig(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).some(key => !['startAt', 'endAt', 'autoReply', 'enabled'].includes(key))) {
    throw new OutOfOfficeError(400, 'Invalid out-of-office settings.');
  }
  const startAt = parseDate(input.startAt, 'Start time');
  const endAt = parseDate(input.endAt, 'End time');
  const autoReply = typeof input.autoReply === 'string' ? chat.normalizeBody(input.autoReply) : '';
  if (!autoReply) throw new OutOfOfficeError(400, 'Automatic response cannot be empty.');
  if (autoReply.length > BODY_MAX) throw new OutOfOfficeError(400, `Automatic response must be at most ${BODY_MAX} characters.`);
  if (startAt >= endAt) throw new OutOfOfficeError(400, 'End time must be later than start time.');
  if (endAt <= now) throw new OutOfOfficeError(400, 'End time must be in the future.');
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
    throw new OutOfOfficeError(400, 'Enabled must be true or false.');
  }
  return { startAt, endAt, autoReply, ...(input.enabled !== undefined ? { enabled: input.enabled } : {}) };
}

function stateFor({ enabled, startAt, endAt }, now = new Date()) {
  if (!enabled) return 'Disabled';
  if (new Date(startAt) > now) return 'Scheduled';
  if (new Date(endAt) <= now) return 'Ended';
  return 'Active';
}

function view(config, now = new Date()) {
  if (!config) return null;
  return {
    startAt: config.startAt,
    endAt: config.endAt,
    autoReply: config.autoReply,
    enabled: config.enabled,
    status: stateFor(config, now),
    updatedAt: config.updatedAt
  };
}

async function getConfig(user, { now = new Date() } = {}) {
  requireActiveAdvisor(user);
  const config = await AdvisorOutOfOffice.findOne({ advisor: user._id }).lean();
  return { config: view(config, now) };
}

async function saveConfig(user, input, { now = new Date() } = {}) {
  requireActiveAdvisor(user);
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new Error('Invalid out-of-office clock.');
  const values = validateConfig(input, now);
  const existing = await AdvisorOutOfOffice.findOne({ advisor: user._id }).select('enabled').lean();
  const enabled = values.enabled ?? existing?.enabled ?? true;
  const update = { $set: { ...values, enabled, status: stateFor({ ...values, enabled }, now) } };
  let config;
  try {
    config = await AdvisorOutOfOffice.findOneAndUpdate(
      { advisor: user._id }, update, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
  } catch (error) {
    // Concurrent first-time saves can race on the unique advisor index; apply the later settings to that row.
    if (error.code !== 11000) throw error;
    config = await AdvisorOutOfOffice.findOneAndUpdate(
      { advisor: user._id }, update, { new: true, runValidators: true }
    ).lean();
  }
  return { config: view(config, now), message: 'Out-of-office settings saved.' };
}

async function setEnabled(user, input, { now = new Date() } = {}) {
  requireActiveAdvisor(user);
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
    Object.keys(input).length !== 1 || typeof input.enabled !== 'boolean') {
    throw new OutOfOfficeError(400, 'Choose whether out-of-office is enabled.');
  }
  const existing = await AdvisorOutOfOffice.findOne({ advisor: user._id }).lean();
  if (!existing) throw new OutOfOfficeError(404, 'Save an out-of-office period before enabling it.', 'NOT_FOUND');
  if (input.enabled && new Date(existing.endAt) <= now) throw new OutOfOfficeError(400, 'Set a future end time before enabling this period.');
  const config = await AdvisorOutOfOffice.findOneAndUpdate(
    { _id: existing._id, advisor: user._id, startAt: existing.startAt, endAt: existing.endAt },
    { $set: { enabled: input.enabled, status: stateFor({ ...existing, enabled: input.enabled }, now) } },
    { new: true, runValidators: true }
  ).lean();
  if (!config) throw new OutOfOfficeError(409, 'The out-of-office period changed. Reload it and try again.', 'CONFLICT');
  return { config: view(config, now), message: input.enabled ? 'Out-of-office is enabled.' : 'Out-of-office is disabled.' };
}

function autoReplyClientMessageId(config, conversationId) {
  const period = new Date(config.periodStartAt ?? config.startAt).toISOString();
  return `ooo_${createHash('sha256').update(`${idOf(config._id)}:${period}:${idOf(conversationId)}`).digest('base64url').slice(0, 40)}`;
}

async function findActiveConfig(config, now) {
  // Delivery passes an outbox job here. Its `_id` is the job ID; the OOO config ID is `config`.
  const configId = config.config ?? config._id;
  return AdvisorOutOfOffice.findOne({
    _id: configId,
    advisor: config.advisor,
    enabled: true,
    startAt: { $eq: config.periodStartAt ?? config.startAt, $lte: now },
    endAt: { $gt: now }
  }).lean();
}

async function enqueueAutoReplyJob({ config, conversationId, sourceMessage, now = new Date() }) {
  const filter = { config: config._id, periodStartAt: config.startAt, conversation: conversationId };
  const update = { $setOnInsert: {
    ...filter, advisor: config.advisor, sourceMessage, status: 'Pending', attempts: 0, nextAttemptAt: now
  } };
  try {
    return await AdvisorAutoReplyJob.findOneAndUpdate(filter, update, {
      upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true
    }).lean();
  } catch (error) {
    if (error.code !== 11000) throw error;
    return AdvisorAutoReplyJob.findOne(filter).lean();
  }
}

async function recoverMissingAutoReplyJobs(config, now) {
  const conversations = await AdvisingConversation.find({ advisor: config.advisor }).select('_id').lean();
  if (!conversations.length) return 0;
  const conversationIds = conversations.map(conversation => conversation._id);
  const existingJobs = await AdvisorAutoReplyJob.find({ config: config._id, periodStartAt: config.startAt,
    conversation: { $in: conversationIds } }).select('conversation').lean();
  const scheduledConversationIds = new Set(existingJobs.map(job => idOf(job.conversation)));
  const unscheduledConversationIds = conversationIds.filter(id => !scheduledConversationIds.has(idOf(id)));
  if (!unscheduledConversationIds.length) return 0;

  // This repairs the narrow crash window where chat committed the student message but the
  // in-memory `message:created` listener had not yet inserted its durable outbox job.
  const candidates = await AdvisingMessage.aggregate([
    { $match: {
      conversation: { $in: unscheduledConversationIds }, senderRole: 'Student',
      createdAt: { $gte: config.startAt, $lt: config.endAt }
    } },
    { $sort: { createdAt: 1, _id: 1 } },
    { $group: { _id: '$conversation', sourceMessage: { $first: '$_id' } } }
  ]);
  let queued = 0;
  for (const candidate of candidates) {
    await enqueueAutoReplyJob({ config, conversationId: candidate._id, sourceMessage: candidate.sourceMessage, now });
    queued++;
  }
  return queued;
}

async function releaseAutoReplyJob(job, claimToken, now, { status = 'Pending', error } = {}) {
  const failed = Boolean(error);
  const terminal = failed && job.attempts >= MAX_JOB_ATTEMPTS;
  const retryDelay = JOB_RETRY_DELAYS_MS[Math.min(Math.max(job.attempts - 1, 0), JOB_RETRY_DELAYS_MS.length - 1)];
  return AdvisorAutoReplyJob.updateOne({ _id: job._id, status: 'Processing', claimToken }, {
    $set: {
      status: terminal ? 'Failed' : status,
      claimToken: null,
      claimUntil: null,
      nextAttemptAt: new Date(now.getTime() + (failed && !terminal ? retryDelay : 0)),
      ...(error ? { lastError: String(error.message || error).slice(0, 500) } : {})
    }
  });
}

async function processAutoReplyJob(jobId, { now = new Date() } = {}) {
  let current = await AdvisorAutoReplyJob.findById(jobId).lean();
  if (!current || current.status === 'Completed' || ['Expired', 'Failed'].includes(current.status)) {
    return { sent: false, reason: current?.status?.toLowerCase() || 'job-missing' };
  }
  const config = await findActiveConfig(current, now);
  if (!config) {
    // Disabled jobs remain durable but dormant, so re-enabling within the same period can resume them.
    if (current.status === 'Processing') await releaseAutoReplyJob(current, current.claimToken, now);
    const stored = await AdvisorOutOfOffice.findById(current.config).select('enabled endAt startAt').lean();
    if (stored && new Date(stored.endAt) <= now) {
      await AdvisorAutoReplyJob.updateOne({ _id: current._id, status: { $ne: 'Completed' } }, { $set: { status: 'Expired' } });
    }
    return { sent: false, reason: stored?.enabled === false ? 'disabled' : 'period-inactive' };
  }

  const claimToken = randomUUID();
  const job = await AdvisorAutoReplyJob.findOneAndUpdate({
    _id: current._id, status: 'Pending', nextAttemptAt: { $lte: now }
  }, {
    $set: { status: 'Processing', claimToken, claimUntil: new Date(now.getTime() + JOB_LEASE_MS) },
    $inc: { attempts: 1 }
  }, { new: true }).lean();
  if (!job) return { sent: false, reason: 'already-claimed-or-completed' };

  try {
    const deliveryNow = new Date();
    const liveConfig = await findActiveConfig(job, deliveryNow);
    if (!liveConfig) {
      await releaseAutoReplyJob(job, claimToken, deliveryNow);
      return { sent: false, reason: 'disabled-or-expired' };
    }
    const [sourceMessage, conversation] = await Promise.all([
      AdvisingMessage.findById(job.sourceMessage).select('conversation sender senderRole kind automated thread').lean(),
      AdvisingConversation.findById(job.conversation).lean()
    ]);
    if (!sourceMessage || !conversation || !sameId(sourceMessage.conversation, conversation._id) ||
      sourceMessage.senderRole !== 'Student' || sourceMessage.kind === 'AutoReply' || sourceMessage.automated === true ||
      !sameId(sourceMessage.sender, conversation.studentUser)) {
      await releaseAutoReplyJob(job, claimToken, deliveryNow, { status: 'Expired' });
      return { sent: false, reason: 'source-message-invalid' };
    }
    const sender = await User.findById(conversation.advisor).select('role accountStatus inAdvisingSystem').lean();
    if (!sender || sender.role !== 'Advisor' || sender.accountStatus !== 'Active' || sender.inAdvisingSystem !== true) {
      await releaseAutoReplyJob(job, claimToken, deliveryNow, { status: 'Expired' });
      return { sent: false, reason: 'advisor-inactive' };
    }
    const context = await chat.authorizeConversation(sender, conversation._id);
    if (!sameId(context.conversation.studentUser, sourceMessage.sender)) {
      await releaseAutoReplyJob(job, claimToken, deliveryNow, { status: 'Expired' });
      return { sent: false, reason: 'conversation-mismatch' };
    }

    // Final active-period check narrows, but cannot atomically eliminate, the race with a concurrent disable.
    const finalNow = new Date();
    const finalConfig = await findActiveConfig(job, finalNow);
    if (!finalConfig) {
      await releaseAutoReplyJob(job, claimToken, finalNow);
      return { sent: false, reason: 'disabled-or-expired' };
    }
    const result = await chat.postMessage({
      context, sender, kind: 'AutoReply', body: finalConfig.autoReply,
      clientMessageId: autoReplyClientMessageId({ _id: job.config, startAt: job.periodStartAt }, context.conversation._id),
      extraFields: { automated: true, ...(sourceMessage.thread ? { thread: sourceMessage.thread } : {}) }
    });
    await AdvisorAutoReplyJob.updateOne({ _id: job._id, status: 'Processing', claimToken }, {
      $set: { status: 'Completed', autoReplyMessage: result.message.id, claimToken: null, claimUntil: null, lastError: null }
    });
    return { sent: !result.duplicate, duplicate: Boolean(result.duplicate), message: result.message };
  } catch (error) {
    await releaseAutoReplyJob(job, claimToken, new Date(), { error });
    throw error;
  }
}

async function handleIncomingMessage({ message, conversationId, senderId } = {}) {
  if (!message || message.senderRole !== 'Student' || message.kind === 'AutoReply' || message.automated === true ||
    !mongoose.isValidObjectId(conversationId) || !mongoose.isValidObjectId(senderId) ||
    !mongoose.isValidObjectId(message.id) || !sameId(message.sender, senderId)) {
    return { sent: false, reason: 'not-student-message' };
  }

  const conversation = await AdvisingConversation.findById(conversationId).lean();
  if (!conversation || !sameId(conversation.studentUser, senderId)) return { sent: false, reason: 'conversation-mismatch' };
  const now = new Date();
  const config = await AdvisorOutOfOffice.findOne({
    advisor: conversation.advisor, enabled: true, startAt: { $lte: now }, endAt: { $gt: now }
  }).lean();
  if (!config) return { sent: false, reason: 'not-out-of-office' };
  const persisted = await AdvisingMessage.findById(message.id).select('conversation sender senderRole kind automated').lean();
  if (!persisted || !sameId(persisted._id, message.id) || !sameId(persisted.conversation, conversationId) || !sameId(persisted.sender, senderId) ||
    persisted.senderRole !== 'Student' || persisted.kind === 'AutoReply' || persisted.automated === true) {
    return { sent: false, reason: 'source-message-not-persisted' };
  }
  const job = await enqueueAutoReplyJob({ config, conversationId, sourceMessage: persisted._id, now });
  if (!job) return { sent: false, reason: 'job-unavailable' };
  return processAutoReplyJob(job._id);
}

async function processDueAutoReplyJobs(configs, now) {
  let due = 0;
  let processed = 0;
  for (const config of configs) {
    const jobs = await AdvisorAutoReplyJob.find({
      config: config._id, periodStartAt: config.startAt, status: 'Pending', nextAttemptAt: { $lte: now }
    }).sort({ nextAttemptAt: 1, _id: 1 }).limit(JOB_BATCH_SIZE).select('_id').lean();
    due += jobs.length;
    for (const job of jobs) {
      try {
        const result = await processAutoReplyJob(job._id, { now });
        if (result.sent || result.duplicate) processed++;
        else {
          console.info(`[REQ166] auto-reply job ${idOf(job._id)} skipped: ${result.reason}`);
        }
      } catch (error) {
        console.error(`[REQ166] auto-reply job ${idOf(job._id)} failed:`, error.stack || error.message);
      }
    }
  }
  return { due, processed };
}

async function runOutOfOfficeWorker({ now = new Date() } = {}) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new Error('Invalid out-of-office worker time.');
  const configs = await AdvisorOutOfOffice.find({}).select('_id advisor enabled startAt endAt status').lean();
  let updated = 0;
  let queued = 0;
  let due = 0;
  let processed = 0;
  for (const config of configs) {
    const status = stateFor(config, now);
    const result = await AdvisorOutOfOffice.updateOne({
      _id: config._id, enabled: config.enabled, startAt: config.startAt, endAt: config.endAt, status: { $ne: status }
    }, { $set: { status } });
    updated += result.modifiedCount || 0;
    await AdvisorAutoReplyJob.updateMany({ config: config._id, status: 'Pending', periodStartAt: { $ne: config.startAt } }, {
      $set: { status: 'Expired' }
    });
    if (new Date(config.endAt) <= now) {
      await AdvisorAutoReplyJob.updateMany({ config: config._id, status: 'Pending', periodStartAt: config.startAt }, {
        $set: { status: 'Expired' }
      });
    }
  }

  await AdvisorAutoReplyJob.updateMany({ status: 'Processing', claimUntil: { $lte: now } }, {
    $set: { status: 'Pending', claimToken: null, claimUntil: null, nextAttemptAt: now }
  });

  const activeConfigs = configs.filter(config => stateFor(config, now) === 'Active');
  // Process already-durable work before the broader recovery scan. A large or slow
  // conversation scan must not hold an existing due reply until after its period ends.
  const firstPass = await processDueAutoReplyJobs(activeConfigs, now);
  due += firstPass.due;
  processed += firstPass.processed;
  // Recovery only needs to enqueue messages whose in-memory event was missed. The
  // second pass handles them now; live events still process immediately.
  for (const config of activeConfigs) queued += await recoverMissingAutoReplyJobs(config, now);
  const recoveredPass = await processDueAutoReplyJobs(activeConfigs, now);
  due += recoveredPass.due;
  processed += recoveredPass.processed;
  return { checked: configs.length, active: activeConfigs.length, updated, due, queued, processed };
}

function onMessageCreated(event) {
  handleIncomingMessage(event).catch(error => {
    console.error('Advisor automatic response failed:', error.message);
  });
}

chat.advisingChatEvents.on('message:created', onMessageCreated);

module.exports = {
  BODY_MAX, OutOfOfficeError, requireActiveAdvisor, parseDate, validateConfig, stateFor, view,
  getConfig, saveConfig, setEnabled, runOutOfOfficeWorker, autoReplyClientMessageId,
  handleIncomingMessage, processAutoReplyJob, recoverMissingAutoReplyJobs, enqueueAutoReplyJob
};
