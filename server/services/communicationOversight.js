const AdvisingMessage = require('../models/AdvisingMessage');
const AdvisingConversation = require('../models/AdvisingConversation');
const DiscussionThread = require('../models/DiscussionThread');
const User = require('../models/User');
const { CATEGORY_LABELS } = require('./advisingDiscussions');

// Feature 4 — privacy-preserving communication oversight (REQ 167). Owner: Zeyad.
//
// Coordinators and Administrators get aggregate response-time and resolution metrics only.
// Every query projects timestamps, roles, statuses and categories. Message bodies, attachments,
// thread titles and student identities are never selected, and nothing here can open a conversation.

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = { '7d': 7, '30d': 30, '90d': 90, all: null };
const STALE_DAYS = 3;
const RESPONSE_TARGET_HOURS = 24;

class OversightError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const idOf = value => String(value?._id ?? value ?? '');
const round = (value, digits = 1) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function summarize(samplesMs) {
  const minutes = samplesMs.map(ms => ms / 60000);
  return {
    samples: minutes.length,
    averageMinutes: minutes.length ? round(minutes.reduce((sum, value) => sum + value, 0) / minutes.length) : null,
    medianMinutes: round(median(minutes)),
    withinTargetPercent: minutes.length ? round(100 * minutes.filter(value => value <= RESPONSE_TARGET_HOURS * 60).length / minutes.length) : null
  };
}

// Response time = gap between the first message of one side's turn and the other side's next message.
// Input rows MUST be sorted by conversation then time; only metadata fields are present.
function responseSamples(rows) {
  const advisor = [];
  const student = [];
  const advisorByConversation = new Map();
  let conversation = null;
  let pending = null;
  for (const row of rows) {
    const id = idOf(row.conversation);
    if (id !== conversation) { conversation = id; pending = null; }
    const at = new Date(row.createdAt).getTime();
    if (pending && pending.role !== row.senderRole) {
      const gap = at - pending.at;
      if (gap >= 0) {
        if (row.senderRole === 'Advisor') {
          advisor.push(gap);
          if (!advisorByConversation.has(id)) advisorByConversation.set(id, []);
          advisorByConversation.get(id).push(gap);
        } else student.push(gap);
      }
      pending = { role: row.senderRole, at };
    } else if (!pending) {
      pending = { role: row.senderRole, at };
    }
  }
  return { advisor, student, advisorByConversation };
}

function parseRange(value) {
  const range = value === undefined || value === '' ? '30d' : value;
  if (typeof range !== 'string' || !Object.prototype.hasOwnProperty.call(RANGES, range)) {
    throw new OversightError(400, 'Choose a range of 7d, 30d, 90d or all.');
  }
  const days = RANGES[range];
  return { range, since: days ? new Date(Date.now() - days * DAY_MS) : null };
}

// Trend buckets follow the selected range: daily for 7/30 days, weekly for 90 days, monthly for all time.
const TREND_SHAPES = { '7d': ['day', 7], '30d': ['day', 30], '90d': ['week', 13], all: ['month', 12] };

function trendBuckets(range, now = new Date()) {
  const [unit, count] = TREND_SHAPES[range];
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  if (unit === 'week') start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  if (unit === 'month') start.setUTCDate(1);
  const shift = (date, steps) => {
    const next = new Date(date);
    if (unit === 'day') next.setUTCDate(next.getUTCDate() + steps);
    else if (unit === 'week') next.setUTCDate(next.getUTCDate() + 7 * steps);
    else next.setUTCMonth(next.getUTCMonth() + steps);
    return next;
  };
  return { unit, buckets: Array.from({ length: count }, (_, index) => {
    const from = shift(start, index - count + 1);
    return { from, to: shift(from, 1) };
  }) };
}

async function communicationMetrics({ range: rangeInput } = {}) {
  const { range, since } = parseRange(rangeInput);
  const createdFilter = since ? { createdAt: { $gte: since } } : {};

  // Metadata-only projections (never body, attachments, title or reference).
  const [messageRows, threads, conversations] = await Promise.all([
    // Missing `automated` values on older messages remain eligible; only explicit automatic replies are excluded.
    AdvisingMessage.find({ ...createdFilter, automated: { $ne: true } })
      .select('conversation senderRole createdAt -_id').sort({ conversation: 1, createdAt: 1, _id: 1 }).lean(),
    DiscussionThread.find(createdFilter).select('advisor category status createdAt firstResponseAt resolvedAt reopenCount lastMessageAt -_id').lean(),
    AdvisingConversation.find({}).select('advisor').lean()
  ]);

  const { advisor: advisorSamples, student: studentSamples, advisorByConversation } = responseSamples(messageRows);
  const conversationAdvisor = new Map(conversations.map(conversation => [idOf(conversation._id), idOf(conversation.advisor)]));
  const activeConversations = new Set(messageRows.map(row => idOf(row.conversation)));

  const now = Date.now();
  const isOpen = thread => thread.status !== 'Resolved';
  const resolved = threads.filter(thread => thread.status === 'Resolved');
  const resolutionHours = resolved.filter(thread => thread.resolvedAt)
    .map(thread => (new Date(thread.resolvedAt) - new Date(thread.createdAt)) / 3600000).filter(value => value >= 0);
  const firstResponseHours = threads.filter(thread => thread.firstResponseAt)
    .map(thread => (new Date(thread.firstResponseAt) - new Date(thread.createdAt)) / 3600000).filter(value => value >= 0);
  const average = values => (values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);

  const byCategory = Object.keys(CATEGORY_LABELS).map(category => {
    const rows = threads.filter(thread => thread.category === category);
    const done = rows.filter(thread => thread.status === 'Resolved');
    const hours = done.filter(thread => thread.resolvedAt).map(thread => (new Date(thread.resolvedAt) - new Date(thread.createdAt)) / 3600000);
    return {
      category,
      label: CATEGORY_LABELS[category],
      total: rows.length,
      open: rows.length - done.length,
      resolved: done.length,
      resolutionRate: rows.length ? round(100 * done.length / rows.length) : null,
      averageResolutionHours: average(hours)
    };
  }).filter(row => row.total).sort((a, b) => b.total - a.total);

  // Per-advisor workload (staff identities only; no student is named).
  const advisorIds = new Set([...threads.map(thread => idOf(thread.advisor)), ...[...activeConversations].map(id => conversationAdvisor.get(id)).filter(Boolean)]);
  const advisorUsers = await User.find({ _id: { $in: [...advisorIds] } }).select('fullName email').lean();
  const byAdvisor = advisorUsers.map(user => {
    const id = idOf(user._id);
    const rows = threads.filter(thread => idOf(thread.advisor) === id);
    const samples = [...advisorByConversation.entries()].filter(([conversation]) => conversationAdvisor.get(conversation) === id).flatMap(([, values]) => values);
    const summary = summarize(samples);
    return {
      advisorId: id,
      fullName: user.fullName,
      email: user.email,
      activeConversations: [...activeConversations].filter(conversation => conversationAdvisor.get(conversation) === id).length,
      openThreads: rows.filter(isOpen).length,
      awaitingAdvisor: rows.filter(thread => thread.status === 'AwaitingAdvisor').length,
      resolvedThreads: rows.filter(thread => thread.status === 'Resolved').length,
      resolutionRate: rows.length ? round(100 * rows.filter(thread => thread.status === 'Resolved').length / rows.length) : null,
      medianResponseMinutes: summary.medianMinutes,
      responseSamples: summary.samples
    };
  }).sort((a, b) => b.awaitingAdvisor - a.awaitingAdvisor || b.openThreads - a.openThreads || a.fullName.localeCompare(b.fullName));

  // Opened vs resolved discussions over the selected range.
  const { unit: trendUnit, buckets } = trendBuckets(range, new Date(now));
  const trend = buckets.map(({ from, to }) => {
    const inBucket = date => date && new Date(date) >= from && new Date(date) < to;
    return {
      start: from.toISOString().slice(0, 10),
      opened: threads.filter(thread => inBucket(thread.createdAt)).length,
      resolved: threads.filter(thread => inBucket(thread.resolvedAt)).length,
      messages: messageRows.filter(row => inBucket(row.createdAt)).length
    };
  });

  const firstTimes = [...messageRows.map(row => new Date(row.createdAt).getTime()), ...threads.map(thread => new Date(thread.createdAt).getTime())];
  return {
    range,
    since,
    // Lets the page explain why ranges match (e.g. all activity is newer than the shortest range).
    firstActivityAt: firstTimes.length ? new Date(Math.min(...firstTimes)) : null,
    generatedAt: new Date(),
    responseTargetHours: RESPONSE_TARGET_HOURS,
    overview: {
      activeConversations: activeConversations.size,
      messages: messageRows.length,
      studentMessages: messageRows.filter(row => row.senderRole === 'Student').length,
      advisorMessages: messageRows.filter(row => row.senderRole === 'Advisor').length
    },
    responseTimes: { advisor: summarize(advisorSamples), student: summarize(studentSamples) },
    discussions: {
      total: threads.length,
      open: threads.filter(isOpen).length,
      awaitingAdvisor: threads.filter(thread => thread.status === 'AwaitingAdvisor').length,
      awaitingStudent: threads.filter(thread => thread.status === 'AwaitingStudent').length,
      resolved: resolved.length,
      resolutionRate: threads.length ? round(100 * resolved.length / threads.length) : null,
      reopened: threads.filter(thread => thread.reopenCount > 0).length,
      staleOpen: threads.filter(thread => isOpen(thread) && now - new Date(thread.lastMessageAt || thread.createdAt) > STALE_DAYS * DAY_MS).length,
      staleAfterDays: STALE_DAYS,
      averageResolutionHours: average(resolutionHours),
      medianResolutionHours: round(median(resolutionHours)),
      averageFirstResponseHours: average(firstResponseHours)
    },
    byCategory,
    byAdvisor,
    trendUnit,
    trend
  };
}

module.exports = { communicationMetrics, responseSamples, summarize, parseRange, trendBuckets, OversightError, RANGES };
