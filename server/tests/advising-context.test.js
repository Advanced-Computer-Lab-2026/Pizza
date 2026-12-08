const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AdvisingConversation = require('../models/AdvisingConversation');
const AdvisingMessage = require('../models/AdvisingMessage');
const DiscussionThread = require('../models/DiscussionThread');
const context = require('../services/advisingChatContext');
const discussions = require('../services/advisingDiscussions');
const chat = require('../services/advisingChat');
const { responseSamples, summarize, parseRange } = require('../services/communicationOversight');
const createApp = require('../app');

// Feature 4, Zeyad's part (REQ 159, 160, 161, 167): rules that need no database.

const student = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa1', role: 'Student' };
const advisor = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa2', role: 'Advisor' };
const otherAdvisor = { _id: 'aaaaaaaaaaaaaaaaaaaaaaa3', role: 'Advisor' };
const profileId = 'bbbbbbbbbbbbbbbbbbbbbbb1';
const ctx = {
  profile: { _id: profileId, studentType: 'Advising' },
  studentUser: student,
  advisorUser: advisor,
  conversation: { _id: 'ccccccccccccccccccccccc1', studentUser: student._id, advisor: advisor._id }
};

test('REQ159 cards never resolve records that belong to another student', () => {
  const foreign = { _id: 'x', student: 'bbbbbbbbbbbbbbbbbbbbbbb9', status: 'Pending' };
  for (const type of ['ExtraHourRequest', 'SlotChangeRequest', 'PaymentTransaction', 'Schedule', 'GraduationPlan']) {
    assert.equal(context.canView(advisor, type, foreign, ctx), false, type);
    assert.equal(context.canView(student, type, foreign, ctx), false, type);
  }
  assert.equal(context.canView(student, 'ExtraHourRequest', null, ctx), false);
});

test('REQ159 graduation plans follow draft privacy and student visibility rules', () => {
  const plan = status => ({ _id: 'p', student: profileId, status, createdBy: advisor._id });
  assert.equal(context.canView(student, 'GraduationPlan', plan('Draft'), ctx), false);
  assert.equal(context.canView(student, 'GraduationPlan', plan('Submitted'), ctx), false);
  assert.equal(context.canView(student, 'GraduationPlan', plan('Accepted'), ctx), true);
  assert.equal(context.canView(advisor, 'GraduationPlan', plan('Draft'), ctx), true);
  assert.equal(context.canView(otherAdvisor, 'GraduationPlan', plan('Draft'), ctx), false);
});

test('REQ160 a student cannot see an unvalidated draft schedule; the advisor can', () => {
  const draft = { _id: 's', student: profileId, scheduleType: 'Advising', status: 'Draft', version: 1, courses: [], term: 't' };
  assert.equal(context.canView(advisor, 'Schedule', draft, ctx), true);
  assert.equal(context.canView(student, 'Schedule', draft, ctx), false);
});

test('REQ159/160 card views carry live summaries, categories and viewer-specific links', () => {
  const extra = { _id: 'e1', student: profileId, requestType: 'ExtraHour', status: 'AwaitingPayment', decision: 'Approved',
    additionalHours: 3, totalCost: 2400, items: [{ course: { courseCode: 'CSEN 601' }, hours: 3 }], submittedAt: new Date() };
  const card = context.buildCard(student, 'ExtraHourRequest', extra, ctx);
  assert.equal(card.statusLabel, 'Awaiting payment choice');
  assert.equal(card.category, 'ExtraHours');
  assert.deepEqual(card.open, { page: 'advisingRequests', requestType: 'ExtraHour' });
  assert.ok(card.facts.some(fact => fact.value === 'EGP 2,400'));

  const schedule = { _id: 's1', student: profileId, status: 'Draft', version: 2, term: { _id: 't', termCode: 'W26' }, courses: [] };
  const scheduleCard = context.buildCard(advisor, 'Schedule', schedule, ctx);
  assert.equal(scheduleCard.schedule.courseCount, 0);
  assert.equal(scheduleCard.schedule.days.length, 7);
  assert.deepEqual(scheduleCard.open, { page: 'advisingDraft', student: profileId });
  assert.deepEqual(context.buildCard(student, 'Schedule', schedule, ctx).open, { page: 'weeklySchedule' });

  assert.equal(context.categoryFor('MandatoryRemovalRequest', { reasonCode: 'FirstMakeup' }), 'Makeup');
  assert.equal(context.categoryFor('MandatoryRemovalRequest', { reasonCode: 'RestrictedPair' }), 'MandatoryRemoval');
});

test('REQ159 card references are validated before any lookup', () => {
  assert.throws(() => context.normalizeReference({ entityType: 'User', entityId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }), /supported/);
  assert.throws(() => context.normalizeReference({ entityType: 'Schedule', entityId: '../x' }), /valid/);
  assert.deepEqual(context.normalizeReference({ entityType: 'Schedule', entityId: 'aaaaaaaaaaaaaaaaaaaaaaaa' }),
    { entityType: 'Schedule', entityId: 'aaaaaaaaaaaaaaaaaaaaaaaa' });
});

test('REQ159/161 messages expose only the reference and thread IDs, and cards get an inbox snippet', () => {
  const view = chat.messageView({ _id: 'm', conversation: 'c', sender: 's', senderRole: 'Advisor', kind: 'RecordCard', body: '',
    reference: { entityType: 'ExtraHourRequest', entityId: 'e' }, thread: 't', attachments: [] });
  assert.deepEqual(view.reference, { entityType: 'ExtraHourRequest', entityId: 'e' });
  assert.equal(view.thread, 't');
  assert.equal(chat.snippetFor('RecordCard', ''), 'Shared an academic record');
  assert.equal(chat.snippetFor('ScheduleCard', 'see Sunday'), 'Shared a draft schedule — see Sunday');
  assert.ok(AdvisingMessage.MESSAGE_KINDS.includes('RecordCard') && AdvisingMessage.MESSAGE_KINDS.includes('ScheduleCard'));
});

test('REQ161 the next awaited participant is the one who did not just write', () => {
  assert.equal(discussions.awaitingStatusFor('Student'), 'AwaitingAdvisor');
  assert.equal(discussions.awaitingStatusFor('Advisor'), 'AwaitingStudent');
  const thread = new DiscussionThread({ conversation: ctx.conversation._id, student: profileId, studentUser: student._id, advisor: advisor._id,
    title: 'x', category: 'General', status: 'Approved', openedBy: student._id, openedByRole: 'Student' });
  assert.ok(thread.validateSync()?.errors.status, 'thread status is independent of request decisions (no "Approved")');
});

test('REQ167 response times pair each turn with the other side\'s next reply', () => {
  const at = minutes => new Date(Date.UTC(2026, 0, 1, 0, minutes));
  const rows = [
    { conversation: 'a', senderRole: 'Student', createdAt: at(0) },
    { conversation: 'a', senderRole: 'Student', createdAt: at(5) },
    { conversation: 'a', senderRole: 'Advisor', createdAt: at(30) },
    { conversation: 'a', senderRole: 'Student', createdAt: at(40) },
    { conversation: 'b', senderRole: 'Advisor', createdAt: at(0) },
    { conversation: 'b', senderRole: 'Student', createdAt: at(60) }
  ];
  const { advisor: advisorMs, student: studentMs } = responseSamples(rows);
  assert.deepEqual(advisorMs.map(ms => ms / 60000), [30]);
  assert.deepEqual(studentMs.map(ms => ms / 60000), [10, 60]);
  assert.deepEqual(summarize([600000, 1200000]), { samples: 2, averageMinutes: 15, medianMinutes: 15, withinTargetPercent: 100 });
  assert.equal(summarize([]).medianMinutes, null);
  assert.throws(() => parseRange('1y'), /range/);
});

async function startApp(t, role, { studentType = 'Advising' } = {}) {
  t.mock.method(AuthSession, 'findOne', async () => ({ user: 'aaaaaaaaaaaaaaaaaaaaaaaa', authVersion: 0 }));
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role, accountStatus: 'Active', authVersion: 0,
    inAdvisingSystem: true, email: role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  t.mock.method(StudentProfile, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: 'p1', user: 'aaaaaaaaaaaaaaaaaaaaaaaa', studentType }) }) }));
  const conversations = t.mock.method(AdvisingConversation, 'findById', () => { throw new Error('no database in this test'); });
  const server = createApp({ secret: 'advising-context-unit-test-secret-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const call = (path, { method = 'GET', body } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method,
    headers: { 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  });
  return { call, conversations };
}

test('REQ167 staff cannot reach cards, schedules or discussion threads', async t => {
  for (const role of ['Coordinator', 'Administrator']) {
    await t.test(role, async t2 => {
      const { call, conversations } = await startApp(t2, role);
      const id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
      for (const path of [`/advising-context/conversations/${id}/threads`, `/advising-context/conversations/${id}/shareable`,
        `/advising-context/conversations/${id}/schedules/${id}`, `/advising-context/threads/${id}/messages`]) {
        assert.equal((await call(path)).status, 403, path);
      }
      assert.equal((await call(`/advising-context/conversations/${id}/cards/resolve`, { method: 'POST', body: { messageIds: [id] } })).status, 403);
      assert.equal(conversations.mock.callCount(), 0, 'no conversation was read');
    });
  }
});

test('retired out-of-office routes return 404 for Advisors', async t => {
  const { call } = await startApp(t, 'Advisor');
  assert.equal((await call('/advisor-out-of-office')).status, 404);
  assert.equal((await call('/advisor-out-of-office', { method: 'PUT', body: {} })).status, 404);
  assert.equal((await call('/advisor-out-of-office/enabled', { method: 'PATCH', body: { enabled: true } })).status, 404);
});

test('REQ167 only Administrators get metrics, built from metadata only', async t => {
  for (const role of ['Student', 'Advisor', 'Coordinator']) {
    await t.test(`${role} is refused`, async t2 => {
      const { call } = await startApp(t2, role);
      assert.equal((await call('/communication-oversight/metrics')).status, 403);
    });
  }
  await t.test('Administrator gets aggregates using metadata projections', async t2 => {
    const selections = [];
    const chain = rows => ({ select(fields) { selections.push(fields); return this; }, sort() { return this; }, lean: async () => rows });
    let messageFilter;
    t2.mock.method(AdvisingMessage, 'find', filter => {
      messageFilter = filter;
      const rows = [
        { conversation: 'c1', senderRole: 'Student', createdAt: new Date(Date.now() - 3600000) },
        { conversation: 'c1', senderRole: 'Advisor', automated: true, createdAt: new Date(Date.now() - 3540000) },
        { conversation: 'c1', senderRole: 'Advisor', createdAt: new Date(Date.now() - 1800000) },
        { conversation: 'c1', senderRole: 'Student', createdAt: new Date() }
      ];
      return chain(rows.filter(row => row.automated !== true));
    });
    t2.mock.method(DiscussionThread, 'find', () => chain([
      { advisor: 'a1', category: 'ExtraHours', status: 'Resolved', createdAt: new Date(Date.now() - 7200000), resolvedAt: new Date(), reopenCount: 0 },
      { advisor: 'a1', category: 'SlotChange', status: 'AwaitingAdvisor', createdAt: new Date(), reopenCount: 1 }
    ]));
    t2.mock.method(AdvisingConversation, 'find', () => chain([{ _id: 'c1', advisor: 'a1' }]));
    const { call } = await startApp(t2, 'Administrator');
    t2.mock.method(User, 'find', () => chain([{ _id: 'a1', fullName: 'Advisor One', email: 'a1@guc.edu.eg' }]));
    const response = await call('/communication-oversight/metrics?range=30d');
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.responseTimes.advisor.medianMinutes, 30);
    assert.equal(messageFilter.automated.$ne, true, 'explicitly excludes automatic messages while retaining legacy rows');
    assert.equal(data.overview.messages, 3);
    assert.equal(data.overview.advisorMessages, 1);
    assert.equal(data.overview.studentMessages, 2);
    assert.equal(data.trend.reduce((sum, bucket) => sum + bucket.messages, 0), 3);
    assert.equal(data.discussions.total, 2);
    assert.equal(data.discussions.resolutionRate, 50);
    assert.equal(data.discussions.awaitingAdvisor, 1);
    assert.equal(data.byAdvisor[0].fullName, 'Advisor One');
    assert.ok(selections.length >= 3);
    for (const fields of selections) assert.doesNotMatch(fields, /body|attachments|title|reference/);
    assert.equal(JSON.stringify(data).includes('body'), false);
    assert.equal((await call('/communication-oversight/metrics?range=forever')).status, 400);
  });
});

test('REQ167 the trend chart follows the selected range', () => {
  const { trendBuckets } = require('../services/communicationOversight');
  const now = new Date(Date.UTC(2026, 11, 7, 12));
  for (const [range, unit, count] of [['7d', 'day', 7], ['30d', 'day', 30], ['90d', 'week', 13], ['all', 'month', 12]]) {
    const result = trendBuckets(range, now);
    assert.equal(result.unit, unit);
    assert.equal(result.buckets.length, count);
    assert.ok(result.buckets.at(-1).from <= now && now < result.buckets.at(-1).to, `${range} ends with the current ${unit}`);
  }
});
