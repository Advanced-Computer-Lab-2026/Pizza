const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHmac } = require('node:crypto');
const { once } = require('node:events');
const mongoose = require('mongoose');
const User = require('../models/User');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const Payment = require('../models/PaymentTransaction');
const Deferred = require('../models/DeferredCharge');
const History = require('../models/RequestHistory');
const Notification = require('../models/Notification');
const Schedule = require('../models/Schedule');
const AuthSession = require('../models/AuthSession');
const { ExtraHourRequest } = require('../models/Request');
const stripe = require('../services/stripeCheckout');
const settlement = require('../services/extraHourSettlement');
const payments = require('../services/extraHourPayments');
const { renderSettlementDocument } = require('../services/settlementDocument');
const createApp = require('../app');
const ids = { user: '111111111111111111111111', student: '222222222222222222222222', request: '333333333333333333333333', term: '444444444444444444444444' };
const user = { _id: ids.user, role: 'Student' };
const chain = value => ({ session() { return this; }, select() { return this; }, sort() { return this; }, limit() { return this; }, populate() { return this; },
  lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });
const matches = (row, query) => Object.entries(query).every(([key, value]) => value && typeof value === 'object' && '$in' in value ? value.$in.includes(row[key]) : String(row[key]) === String(value));
const clean = value => JSON.parse(JSON.stringify(value));

function fixture(t, balance = 5000) {
  const state = { student: { _id: ids.student, user: ids.user, studentType: 'Advising', studentId: '64-10009' },
    request: { _id: ids.request, student: ids.student, term: ids.term, status: 'Approved', decision: 'Approved', settlementStatus: 'Pending', totalCost: 3200,
      items: [{ course: { courseCode: 'CSEN703', title: 'Algorithms' }, hours: 4, pricePerHour: 800, subtotal: 3200 }] },
    wallet: { _id: '555555555555555555555555', student: ids.student, currency: 'EGP', balance }, attempts: [], charges: [], ledger: [], history: [], notices: [] };
  let counter = 10;
  const session = { withTransaction: async work => { const snapshot = clean(state); try { return await work(session); } catch (error) { Object.assign(state, snapshot); throw error; } }, endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(Term, 'updateOne', async (_filter, _update, options) => { assert.equal(options.session, session); return { matchedCount: 1 }; });
  t.mock.method(Term, 'findById', () => chain({ termCode: 'W2026' }));
  t.mock.method(Student, 'findOne', query => chain(matches(state.student, query) ? state.student : null));
  t.mock.method(Student, 'findById', () => chain(state.student));
  t.mock.method(User, 'findById', () => chain({ fullName: 'Mostafa Ibrahim' }));
  t.mock.method(User, 'find', filter => {
    assert.deepEqual(filter, { role: 'Coordinator', accountStatus: 'Active' });
    return chain([{ _id: ids.term }]);
  });
  t.mock.method(Schedule, 'findOne', () => chain(null));
  t.mock.method(Notification, 'create', async (rows, options) => {
    assert.equal(options.session, session); state.notices.push(...clean(rows)); return rows;
  });
  t.mock.method(ExtraHourRequest, 'findOne', query => chain(matches(state.request, query) ? clean(state.request) : null));
  t.mock.method(ExtraHourRequest, 'findById', () => {
    const doc = { ...clean(state.request), save: async function(options) { assert.equal(options.session, session); state.request = clean(this); } };
    return chain(doc);
  });
  const doc = row => row ? { ...clean(row), save: async function(options) { assert.equal(options.session, session); Object.assign(row, clean(this)); } } : null;
  t.mock.method(Payment, 'findOne', query => chain(doc([...state.attempts].reverse().find(row => matches(row, query)))));
  t.mock.method(Payment, 'findById', id => chain(doc(state.attempts.find(row => String(row._id) === String(id)))));
  t.mock.method(Payment, 'find', query => chain([...state.attempts].reverse().filter(row => matches(row, query)).map(clean)));
  t.mock.method(Payment, 'exists', query => chain(state.attempts.some(row => matches(row, query))));
  t.mock.method(Payment, 'create', async (rows, options) => { assert.equal(options.session, session); return rows.map(row => {
    const saved = { ...clean(row), _id: String(++counter).padStart(24, '0'), createdAt: new Date().toISOString() }; state.attempts.push(saved); return doc(saved);
  }); });
  t.mock.method(Payment, 'updateOne', async (query, update) => { const row = state.attempts.find(row => matches(row, query)); if (row) Object.assign(row, clean(update.$set)); return { matchedCount: row ? 1 : 0 }; });
  t.mock.method(Deferred, 'findOne', query => chain(doc(state.charges.find(row => matches(row, query)))));
  t.mock.method(Deferred, 'exists', query => chain(state.charges.some(row => matches(row, query))));
  t.mock.method(Deferred, 'create', async (rows, options) => { assert.equal(options.session, session); return rows.map(row => { const saved = { ...clean(row), _id: String(++counter).padStart(24, '0'), status: 'Pending' }; state.charges.push(saved); return saved; }); });
  t.mock.method(Wallet, 'findOne', () => chain(clean(state.wallet)));
  t.mock.method(Wallet, 'findOneAndUpdate', async (query, pipeline, options) => {
    assert.equal(options.session, session);
    if (state.wallet.balance < (query.balance?.$gte || 0)) return null;
    state.wallet.balance += pipeline[0].$set.balance.$round[0].$add[1]; return clean(state.wallet);
  });
  t.mock.method(WalletTransaction, 'create', async (rows, options) => { assert.equal(options.session, session); state.ledger.push(...clean(rows)); });
  t.mock.method(History, 'create', async (rows, options) => { assert.equal(options.session, session); state.history.push(...clean(rows)); });
  return state;
}
function fakeStripe(t, state) {
  t.mock.method(stripe, 'configured', () => true); t.mock.method(stripe, 'requireConfig', () => {});
  const sessions = new Map();
  t.mock.method(stripe, 'create', async payment => {
    if (!sessions.has(String(payment._id))) sessions.set(String(payment._id), { id: `cs_test_${payment._id}`, url: `https://checkout.stripe.com/c/pay/cs_test_${payment._id}`, expires_at: 2000000000, status: 'open', payment_status: 'unpaid' });
    return sessions.get(String(payment._id));
  });
  t.mock.method(stripe, 'retrieve', async payment => ({ ...sessions.get(String(payment._id)) }));
  t.mock.method(stripe, 'expire', async payment => { const session = sessions.get(String(payment._id)); if (session.payment_status !== 'paid') session.status = 'expired'; return { ...session }; });
  return { sessions, latest: () => state.attempts.at(-1) };
}

test('REQ90/91 wallet debits once, activates only after successful settlement, and produces a receipt', async t => {
  const state = fixture(t);
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet' } });
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet' } });
  assert.equal(state.wallet.balance, 1800); assert.equal(state.ledger.length, 1); assert.equal(state.attempts.length, 1); assert.equal(state.request.status, 'Paid');
  assert.deepEqual(state.notices.map(row => [row.recipient, row.type]), [[ids.user, 'ExtraHourPaymentReceived']]);
  const view = await settlement.settlementView({ user, requestId: ids.request });
  assert.equal(view.canChoose, false); assert.equal(view.receipt.kind, 'PaidReceipt'); assert.equal(view.receipt.transactionReference, state.attempts[0].paymentReference);
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Deferred' } })); assert.equal(state.charges.length, 0);
});
test('REQ91 insufficient funds roll back every financial write and do not activate hours', async t => {
  const state = fixture(t, 3199);
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet' } }), /Insufficient/);
  assert.equal(state.wallet.balance, 3199); assert.equal(state.attempts.length, 0); assert.equal(state.ledger.length, 0); assert.equal(state.history.length, 0); assert.equal(state.request.status, 'Approved');
  assert.deepEqual(state.notices, []);
});
test('REQ92 deferral creates one outstanding charge, no wallet/payment charge, and a non-paid confirmation', async t => {
  const state = fixture(t);
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Deferred' } });
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Deferred' } });
  assert.equal(state.request.status, 'Deferred'); assert.equal(state.charges.length, 1); assert.equal(state.attempts.length, 0); assert.equal(state.wallet.balance, 5000);
  assert.equal(state.charges[0].installmentReference, 'NEXT-W2026');
  assert.deepEqual(state.notices.map(row => [row.recipient, row.type]), [[ids.user, 'ExtraHourChargeDeferred']]);
  const { receipt } = await settlement.settlementView({ user, requestId: ids.request });
  assert.equal(receipt.kind, 'DeferredConfirmation'); assert.equal(receipt.paid, false); assert.equal(receipt.amountDue, 3200); assert(receipt.date);
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet' } }));
});
for (const method of ['Wallet', 'Deferred']) {
  test(`REQ117/120 ${method} reversal notifies staff on request and only the student on completion`, async t => {
    const state = fixture(t);
    await settlement.settle({ user, requestId: ids.request, body: { method } });
    const financial = method === 'Wallet' ? state.attempts[0] : state.charges[0];
    const input = { requestId: ids.request, recordId: financial._id, actor: ids.term, reason: 'Test duplicate enrolment' };

    const pending = await payments.requestReversal(input);
    assert.equal(pending.reason, input.reason);
    assert.equal(state.request.status, method === 'Wallet' ? 'Paid' : 'Deferred');
    assert.equal(state.wallet.balance, method === 'Wallet' ? 1800 : 5000);
    assert.deepEqual(state.notices.slice(1).map(row => [row.recipient, row.type]), [[ids.term, 'FinancialReversalRequested']]);
    await assert.rejects(payments.requestReversal(input), /already has a financial reversal/);

    await payments.reverseSettlement(input);
    await payments.reverseSettlement(input);
    assert(state.request.financialReversal.resolvedAt);
    assert.equal(state.wallet.balance, 5000);
    const outcome = method === 'Wallet' ? 'ExtraHourPaymentRefunded' : 'ExtraHourDeferredChargeCancelled';
    assert.deepEqual(state.notices.slice(2).map(row => [row.recipient, row.type]), [[ids.user, outcome]]);
  });
}
test('REQ91 Stripe reserves one attempt and verifies provider success before activation', async t => {
  const state = fixture(t), provider = fakeStripe(t, state);
  const first = await settlement.settle({ user, requestId: ids.request, body: { method: 'Gateway', attemptKey: 'first-attempt-123456' } });
  const second = await settlement.settle({ user, requestId: ids.request, body: { method: 'Gateway', attemptKey: 'double-click-123456' } });
  assert.equal(first.payment.id, second.payment.id); assert.equal(state.attempts.length, 1); assert.equal(state.request.status, 'AwaitingPayment');
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Deferred' } }));
  const session = provider.sessions.get(provider.latest()._id); session.status = 'complete'; session.payment_status = 'paid';
  await settlement.reconcile(provider.latest()); await settlement.reconcile(provider.latest());
  assert.equal(state.request.status, 'Paid'); assert.equal(state.wallet.balance, 5000); assert.equal(state.ledger.length, 0);
  assert.equal(state.history.filter(row => row.action === 'GatewayPaymentSuccessful').length, 1);
  assert.deepEqual(state.notices.map(row => [row.recipient, row.type]), [[ids.user, 'ExtraHourPaymentReceived']]);
});
test('REQ93 failed/cancelled Checkout retries use a new attempt only after the old session is closed', async t => {
  const state = fixture(t), provider = fakeStripe(t, state);
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Gateway', attemptKey: 'attempt-cancel-1234' } });
  await settlement.cancelGateway({ user, requestId: ids.request }); assert.equal(state.attempts[0].status, 'Cancelled');
  assert.equal(provider.sessions.get(state.attempts[0]._id).status, 'expired'); assert.equal(state.request.status, 'AwaitingPayment');
  assert((await settlement.settlementView({ user, requestId: ids.request })).canRetry);
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Gateway', attemptKey: 'attempt-retry-12345' } });
  await settlement.reconcile(provider.latest(), { failed: true }); assert.equal(state.attempts[1].status, 'Failed');
  await settlement.settle({ user, requestId: ids.request, body: { method: 'Gateway', attemptKey: 'attempt-success-123' } });
  const session = provider.sessions.get(provider.latest()._id); session.status = 'complete'; session.payment_status = 'paid'; await settlement.reconcile(provider.latest());
  assert.equal(state.request.status, 'Paid'); assert.equal(state.attempts.length, 3); assert.equal(state.attempts.filter(row => row.status === 'Successful').length, 1);
});
test('REQ90 choice is read-only; ownership, approval, reversed requests and card/amount payloads are enforced', async t => {
  const state = fixture(t); const view = await settlement.settlementView({ user, requestId: ids.request });
  assert(view.canChoose); assert.equal(state.request.status, 'Approved'); assert.equal(state.attempts.length, 0);
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet', cardNumber: 'forbidden' } }), /Choose wallet/);
  await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet', amount: 1 } }), /Choose wallet/);
  await assert.rejects(settlement.ownedRequest({ _id: '999999999999999999999999', role: 'Student' }, ids.request), /Only advising/);
  await assert.rejects(settlement.ownedRequest({ ...user, role: 'Advisor' }, ids.request), /Only advising/);
  state.request.status = 'Pending'; await assert.rejects(settlement.ownedRequest(user, ids.request), /not found/);
  state.request.status = 'Refunded'; await assert.rejects(settlement.settle({ user, requestId: ids.request, body: { method: 'Wallet' } }), /reversed/);
});
test('Stripe adapter enforces test mode, amount, currency, metadata, hosted address and signed raw webhook freshness', async t => {
  const oldKey = process.env.STRIPE_SECRET_KEY, oldSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture';
  t.after(() => { if (oldKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = oldKey;
    if (oldSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET; else process.env.STRIPE_WEBHOOK_SECRET = oldSecret; });
  const payment = { _id: 'p1', request: 'r1', amount: 32 };
  const session = { id: 'cs_test_fixture', livemode: false, mode: 'payment', client_reference_id: 'p1', metadata: { paymentId: 'p1', requestId: 'r1' }, amount_total: 3200, currency: 'egp', url: 'https://checkout.stripe.com/test' };
  assert.equal(stripe.verifySession(session, payment), session);
  for (const change of [{ livemode: true }, { amount_total: 1 }, { currency: 'usd' }, { metadata: {} }, { url: 'https://attacker.example' }]) assert.throws(() => stripe.verifySession({ ...session, ...change }, payment));
  const now = Date.now(), timestamp = Math.floor(now / 1000), raw = Buffer.from(JSON.stringify({ livemode: false, type: 'test' }));
  const signature = createHmac('sha256', 'whsec_fixture').update(`${timestamp}.`).update(raw).digest('hex');
  assert.equal(stripe.verifyEvent(raw, `t=${timestamp},v1=${signature}`, now).type, 'test');
  assert.throws(() => stripe.verifyEvent(Buffer.from('{}'), `t=${timestamp},v1=${signature}`, now));
  assert.throws(() => stripe.verifyEvent(raw, `t=${timestamp},v1=${signature}`, now + 301000));
  process.env.STRIPE_SECRET_KEY = 'sk_live_forbidden'; assert.equal(stripe.configured(), false); assert.throws(() => stripe.requireConfig());
});
test('REQ94 documents escape data and distinguish paid transaction reference from outstanding installment debt', async t => {
  const state = fixture(t); await settlement.settle({ user, requestId: ids.request, body: { method: 'Deferred' } });
  const { receipt } = await settlement.settlementView({ user, requestId: ids.request }); receipt.studentName = '<script>bad()</script>';
  const html = renderSettlementDocument(receipt);
  assert(html.includes('Deferred-payment confirmation')); assert(html.includes('NEXT-W2026')); assert(html.includes('OUTSTANDING')); assert(html.includes('EGP 3,200.00'));
  assert(!html.includes('<script>')); assert(html.includes('&lt;script&gt;')); assert(html.includes('not evidence of payment'));
});
test('Settlement HTTP routes authenticate students and reject spoofed completion/card payloads', async t => {
  fixture(t); t.mock.method(AuthSession, 'findOne', async () => ({ user: ids.user, authVersion: 0 }));
  t.mock.method(User, 'findById', () => chain({ _id: ids.user, role: 'Student', email: 's@student.guc.edu.eg', accountStatus: 'Active', authVersion: 0 }));
  const server = createApp({ secret: 'settlement-tests-secret-with-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}/api/schedules/extra-hours-requests/${ids.request}/settlement`;
  assert.equal((await fetch(url)).status, 401);
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` }, body: JSON.stringify({ method: 'Gateway', status: 'Successful', cardNumber: 'forbidden' }) });
  assert.equal(response.status, 400);
});

test('Stripe hosted-session creation uses server-priced EGP and a stable idempotency key without card details', async t => {
  const oldKey = process.env.STRIPE_SECRET_KEY, oldSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture';
  t.after(() => { if (oldKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = oldKey;
    if (oldSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET; else process.env.STRIPE_WEBHOOK_SECRET = oldSecret; });
  const payment = { _id: 'p1', request: 'r1', amount: 3200, paymentReference: 'stable-attempt-reference' };
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions'); assert.equal(options.headers['Idempotency-Key'], payment.paymentReference);
    const body = new URLSearchParams(options.body); assert.equal(body.get('line_items[0][price_data][unit_amount]'), '320000');
    assert.equal(body.get('line_items[0][price_data][currency]'), 'egp'); assert.equal(body.get('metadata[paymentId]'), 'p1');
    assert(!/card_number|cvv|password/.test(options.body));
    return { ok: true, json: async () => ({ id: 'cs_test_fixture', livemode: false, mode: 'payment', client_reference_id: 'p1',
      metadata: { paymentId: 'p1', requestId: 'r1' }, amount_total: 320000, currency: 'egp', url: 'https://checkout.stripe.com/test', expires_at: 2000000000 }) };
  });
  assert.equal((await stripe.create(payment)).id, 'cs_test_fixture');
});

test('Stripe webhook route verifies raw-body signatures before browser CSRF middleware', async t => {
  const oldKey = process.env.STRIPE_SECRET_KEY, oldSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_SECRET_KEY = 'sk_test_fixture'; process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fixture';
  t.after(() => { if (oldKey === undefined) delete process.env.STRIPE_SECRET_KEY; else process.env.STRIPE_SECRET_KEY = oldKey;
    if (oldSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET; else process.env.STRIPE_WEBHOOK_SECRET = oldSecret; });
  const server = createApp({ secret: 'webhook-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening'); t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const raw = JSON.stringify({ livemode: false, type: 'unhandled.test.event' }), timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', 'whsec_fixture').update(`${timestamp}.${raw}`).digest('hex');
  const send = signature => fetch(`http://127.0.0.1:${server.address().port}/api/payments/stripe/webhook`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature }, body: raw });
  assert.equal((await send(`t=${timestamp},v1=${signature}`)).status, 200);
  assert.equal((await send(`t=${timestamp},v1=${'0'.repeat(64)}`)).status, 400);
});
