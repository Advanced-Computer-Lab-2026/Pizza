const { createHmac, timingSafeEqual } = require('node:crypto');
const fail = (message, status = 502) => { throw Object.assign(new Error(message), { status }); };
const apiVersion = '2026-10-28.endive';
function configured() { return /^sk_test_/.test(process.env.STRIPE_SECRET_KEY || '') && /^whsec_/.test(process.env.STRIPE_WEBHOOK_SECRET || ''); }
function requireConfig() {
  if (!configured()) fail('Stripe test Checkout is not configured. Add a test secret key and webhook signing secret to the backend environment.', 503);
}
async function call(path, { body, idempotencyKey } = {}) {
  requireConfig();
  let response;
  try {
    response = await fetch(`https://api.stripe.com/v1${path}`, { method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Stripe-Version': apiVersion,
        ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      ...(body ? { body: new URLSearchParams(body).toString() } : {}), signal: AbortSignal.timeout(15000) });
  } catch { fail('Stripe could not be reached. Your payment is not confirmed. Refresh or resume this same attempt; do not create another payment.'); }
  let data;
  try { data = await response.json(); } catch { fail('Stripe returned an unreadable response. Refresh the payment status before trying again.'); }
  if (!response.ok) fail('Stripe could not complete this operation. Check the test-account configuration or refresh the existing attempt.');
  return data;
}
function origin() {
  const value = new URL(process.env.CLIENT_ORIGIN || 'http://localhost:5173');
  if (!['http:', 'https:'].includes(value.protocol) || value.username || value.password) fail('Configure a valid CLIENT_ORIGIN for payment returns.', 503);
  return value.origin;
}
function verifySession(session, payment) {
  if (!session || session.livemode !== false || session.mode !== 'payment' || !/^cs_test_/.test(session.id || '') ||
      (payment.checkoutSessionId && session.id !== payment.checkoutSessionId) || session.client_reference_id !== String(payment._id) ||
      session.metadata?.paymentId !== String(payment._id) || session.metadata?.requestId !== String(payment.request) ||
      session.currency !== 'egp' || session.amount_total !== Math.round(payment.amount * 100)) fail('Stripe session does not match this approved payment.', 409);
  if (session.url) {
    const url = new URL(session.url);
    if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') fail('Stripe returned an unexpected checkout address.');
  }
  return session;
}
async function create(payment) {
  const returnUrl = `${origin()}/?payment_request=${payment.request}&payment_return=${payment._id}`;
  const data = await call('/checkout/sessions', { idempotencyKey: payment.paymentReference, body: {
    mode: 'payment', client_reference_id: String(payment._id),
    success_url: returnUrl, cancel_url: `${returnUrl}&payment_cancel=1`,
    'metadata[paymentId]': String(payment._id), 'metadata[requestId]': String(payment.request),
    'payment_intent_data[metadata][paymentId]': String(payment._id),
    'payment_intent_data[metadata][requestId]': String(payment.request),
    'line_items[0][price_data][currency]': 'egp', 'line_items[0][price_data][unit_amount]': String(Math.round(payment.amount * 100)),
    'line_items[0][price_data][product_data][name]': 'GUC approved extra credit hours', 'line_items[0][quantity]': '1'
  } });
  return verifySession(data, payment);
}
async function retrieve(payment) {
  if (!/^cs_test_/.test(payment.checkoutSessionId || '')) fail('The checkout session is not ready. Resume the current payment attempt.', 409);
  return verifySession(await call(`/checkout/sessions/${encodeURIComponent(payment.checkoutSessionId)}`), payment);
}
async function expire(payment) {
  const before = await retrieve(payment);
  if (before.status !== 'open' || before.payment_status === 'paid') return before;
  try { return verifySession(await call(`/checkout/sessions/${encodeURIComponent(payment.checkoutSessionId)}/expire`, { body: {}, idempotencyKey: `cancel-${payment.paymentReference}` }), payment); }
  catch {
    // It may have completed concurrently; the provider's current state is authoritative.
    const current = await retrieve(payment);
    if (current.status === 'open') fail('Stripe checkout is still open. Resume it or refresh before choosing another settlement option.', 409);
    return current;
  }
}
function verifyEvent(rawBody, header, now = Date.now()) {
  requireConfig();
  if (!Buffer.isBuffer(rawBody) || typeof header !== 'string' || header.length > 4096) fail('Invalid Stripe webhook signature.', 400);
  const parts = header.split(',').map(part => part.trim().split('='));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  if (!/^\d+$/.test(timestamp || '') || Math.abs(now / 1000 - Number(timestamp)) > 300) fail('Expired Stripe webhook signature.', 400);
  const expected = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.`).update(rawBody).digest();
  const valid = parts.filter(([key]) => key === 'v1').some(([, signature]) => /^[a-f0-9]{64}$/.test(signature || '') && timingSafeEqual(expected, Buffer.from(signature, 'hex')));
  if (!valid) fail('Invalid Stripe webhook signature.', 400);
  let event; try { event = JSON.parse(rawBody.toString('utf8')); } catch { fail('Invalid Stripe event.', 400); }
  if (event.livemode !== false) fail('Only Stripe test-mode events are accepted.', 400);
  return event;
}
module.exports = { configured, requireConfig, create, retrieve, expire, verifySession, verifyEvent };
