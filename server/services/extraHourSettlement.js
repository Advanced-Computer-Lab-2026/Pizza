const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const User = require('../models/User');
const Term = require('../models/AcademicTerm');
const Wallet = require('../models/Wallet');
const Payment = require('../models/PaymentTransaction');
const Deferred = require('../models/DeferredCharge');
const { ExtraHourRequest } = require('../models/Request');
const payments = require('./extraHourPayments');
const stripe = require('./stripeCheckout');
const id = value => String(value?._id || value || '');
const fail = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const approvedStatuses = ['Approved', 'AwaitingPayment', 'Paid', 'Deferred', 'Refunded', 'Cancelled'];

async function ownedRequest(user, requestId) {
  if (user.role !== 'Student') fail('Only advising students may settle their requests.', 403);
  if (!mongoose.isObjectIdOrHexString(requestId)) fail('Invalid extra-hours request ID.', 400);
  const student = await Student.findOne({ user: user._id, studentType: 'Advising' }).lean();
  if (!student) fail('Only advising students may settle extra hours.', 403);
  const request = await ExtraHourRequest.findOne({ _id: requestId, student: student._id, status: { $in: approvedStatuses } }).lean();
  if (!request) fail('Approved extra-hours request not found.', 404);
  return { student, request };
}
async function nextInstallment(request) {
  const term = await Term.findById(request.term).select('termCode').lean();
  const reference = process.env.NEXT_INSTALLMENT_REFERENCE || `NEXT-${term?.termCode || id(request.term)}`;
  const due = process.env.NEXT_INSTALLMENT_DUE_DATE;
  if (reference.length > 120 || (due && (!Number.isFinite(Date.parse(due)) || new Date(due) < new Date()))) fail('The next-installment configuration needs updating. Contact administration.', 503);
  return { reference, label: `Next university installment${term?.termCode ? ` (${term.termCode})` : ''}`, dueDate: due ? new Date(due).toISOString() : null };
}
async function ensureCheckout(payment) {
  if (payment.status !== 'Pending') return payment;
  if (payment.checkoutSessionId) return payment;
  const session = await stripe.create(payment);
  await Payment.updateOne({ _id: payment._id, status: 'Pending' }, { $set: {
    checkoutSessionId: session.id, checkoutUrl: session.url, checkoutExpiresAt: new Date(session.expires_at * 1000)
  } });
  return Payment.findById(payment._id).lean();
}
async function reconcile(payment, { cancel = false, failed = false, failureIntentId } = {}) {
  if (!payment || payment.status !== 'Pending' || !payment.checkoutSessionId) return payment;
  let session = await stripe.retrieve(payment);
  if (failureIntentId && session.payment_intent !== failureIntentId) fail('The failed Stripe attempt does not match this checkout.', 409);
  if ((cancel || failed) && session.status === 'open' && session.payment_status !== 'paid') session = await stripe.expire(payment);
  let status;
  if (session.payment_status === 'paid' && session.status === 'complete') status = 'Successful';
  else if (session.status === 'expired') status = failed ? 'Failed' : 'Cancelled';
  else if (failed && session.status === 'complete' && session.payment_status === 'unpaid') status = 'Failed';
  if (!status) return payment; // Open/pending asynchronous payments are never treated as paid.
  const student = await Student.findById(payment.student).select('user').lean();
  if (!student) fail('Student profile unavailable for payment reconciliation.');
  await payments.finishGatewayPayment({ paymentId: payment._id, status, gatewayReference: session.id,
    amount: payment.amount, currency: 'EGP', actor: student.user,
    failureReason: status === 'Failed' ? 'Stripe test payment failed.' : status === 'Cancelled' ? 'Stripe checkout was cancelled or expired.' : undefined });
  return Payment.findById(payment._id).lean();
}
async function startGateway({ user, requestId, attemptKey }) {
  const { request } = await ownedRequest(user, requestId);
  stripe.requireConfig();
  if (typeof attemptKey !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(attemptKey)) fail('Enter a valid payment attempt reference.', 400);
  let payment = await Payment.findOne({ request: request._id, method: 'Gateway', status: 'Pending' }).lean();
  if (!payment) {
    try { payment = await payments.beginGatewayPayment({ requestId: request._id, paymentReference: `extra-stripe-${request._id}-${attemptKey}`, actor: user._id }); }
    catch (error) {
      // Concurrent double clicks must resume the one reserved attempt.
      payment = await Payment.findOne({ request: request._id, method: 'Gateway', status: 'Pending' }).lean();
      if (!payment) throw error;
    }
  }
  payment = await ensureCheckout(payment);
  payment = await reconcile(payment);
  return { message: payment.status === 'Pending' ? 'Stripe test checkout is ready. Payment is not confirmed until Stripe verifies it.' : 'The payment status has been refreshed.',
    payment: safePayment(payment) };
}
const safePayment = payment => payment ? { id: id(payment), method: payment.method, status: payment.status,
  amount: payment.amount, reference: payment.paymentReference, gatewayReference: payment.gatewayReference,
  checkoutUrl: payment.status === 'Pending' ? payment.checkoutUrl : null, createdAt: payment.createdAt, completedAt: payment.completedAt,
  failureReason: payment.failureReason || null } : null;

async function cancelGateway({ user, requestId }) {
  const { request } = await ownedRequest(user, requestId);
  let payment = await Payment.findOne({ request: request._id, method: 'Gateway', status: 'Pending' }).lean();
  if (!payment) fail('There is no active gateway attempt to cancel. Refresh its status.');
  payment = await ensureCheckout(payment); // Resolve an ambiguous create response using the SAME idempotency key.
  payment = await reconcile(payment, { cancel: true });
  if (payment.status === 'Pending') fail('Stripe is still processing this payment. Wait for confirmation before selecting another method.');
  return { message: payment.status === 'Successful' ? 'Stripe already confirmed payment. Your hours are active.' : 'Checkout cancelled. You may retry or choose another settlement option.', payment: safePayment(payment) };
}
async function settle({ user, requestId, body }) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['method', 'attemptKey'].includes(key)) ||
    !['Wallet', 'Gateway', 'Deferred'].includes(body.method)) fail('Choose wallet payment, Stripe test Checkout or next-installment deferral.', 400);
  const { request } = await ownedRequest(user, requestId);
  if (['Refunded', 'Cancelled'].includes(request.status)) fail('This reversed request cannot be settled again.');
  if (body.method === 'Gateway') return startGateway({ user, requestId, attemptKey: body.attemptKey });
  if (body.method === 'Wallet') {
    await payments.payFromWallet({ requestId: request._id, actor: user._id, paymentReference: `extra-wallet-${request._id}` });
    return { message: 'Wallet payment confirmed. The approved hours and courses are now active.' };
  }
  const installment = await nextInstallment(request);
  await payments.deferToInstallment({ requestId: request._id, actor: user._id, installmentReference: installment.reference,
    installmentLabel: installment.label, installmentDueDate: installment.dueDate || undefined, deferredChargeReference: `extra-deferred-${request._id}` });
  return { message: 'Deferral confirmed. The amount is outstanding on your next installment; the approved hours and courses are now active.' };
}
async function settlementView({ user, requestId, refresh = false }) {
  let { student, request } = await ownedRequest(user, requestId);
  let gatewayNotice = null;
  if (refresh) {
    const active = await Payment.findOne({ request: request._id, student: student._id, method: 'Gateway', status: 'Pending' }).lean();
    if (active?.checkoutSessionId && stripe.configured()) {
      try { await reconcile(active); request = (await ownedRequest(user, requestId)).request; }
      catch (error) { if (![502, 503].includes(error.status)) throw error; gatewayNotice = error.message; }
    }
  }
  const wallet = await Wallet.findOne({ student: student._id, currency: 'EGP' }).select('balance currency').lean();
  const attempts = await Payment.find({ request: request._id, student: student._id }).sort({ createdAt: -1, _id: -1 }).limit(10).lean();
  const deferred = await Deferred.findOne({ request: request._id, student: student._id }).lean();
  const active = attempts.find(attempt => attempt.status === 'Pending');
  const canChoose = ['Approved', 'AwaitingPayment'].includes(request.status) && !active && !['Settled', 'Refunded', 'Cancelled'].includes(request.settlementStatus);
  const installment = canChoose ? await nextInstallment(request) : null;
  const receipt = await documentData({ request, student, attempts, deferred });
  return { requestId: id(request), status: request.status, amount: request.totalCost, currency: 'EGP',
    wallet, canChoose, walletSufficient: Boolean(wallet && wallet.balance >= request.totalCost),
    gatewayConfigured: stripe.configured(), gatewayNotice, activePayment: safePayment(active),
    attempts: attempts.map(safePayment), installment, receipt,
    canRetry: canChoose && attempts.some(attempt => attempt.method === 'Gateway' && ['Failed', 'Cancelled'].includes(attempt.status)) };
}
async function documentData({ request, student, attempts, deferred }) {
  const payment = attempts.find(attempt => attempt.status === 'Successful');
  const isPaid = request.status === 'Paid' && payment;
  const isDeferred = request.status === 'Deferred' && deferred && deferred.status !== 'Cancelled';
  if (!isPaid && !isDeferred) return null;
  const populated = await ExtraHourRequest.findById(request._id).populate('items.course', 'courseCode title').lean();
  const user = await User.findById(student.user).select('fullName').lean();
  return { kind: isPaid ? 'PaidReceipt' : 'DeferredConfirmation', title: isPaid ? 'Payment receipt' : 'Deferred-payment confirmation',
    studentId: student.studentId, studentName: user?.fullName || student.studentId, requestId: id(request),
    reference: isPaid ? payment.paymentReference : deferred.deferredChargeReference,
    amount: isPaid ? payment.amount : deferred.amount, currency: 'EGP', date: isPaid ? payment.completedAt : deferred.confirmedAt,
    method: isPaid ? payment.method === 'Gateway' ? 'Stripe test Checkout' : 'Wallet' : 'Next-installment deferral',
    transactionReference: isPaid ? payment.gatewayReference || payment.paymentReference : null,
    installmentReference: isDeferred ? deferred.installmentReference : null,
    installmentLabel: isDeferred ? deferred.installmentLabel || 'Next university installment' : null,
    installmentDueDate: isDeferred ? deferred.installmentDueDate : null,
    amountDue: isDeferred ? deferred.amount : 0, paid: Boolean(isPaid),
    items: (populated.items || []).map(item => ({ code: item.course?.courseCode || 'Unavailable', title: item.course?.title || '',
      hours: item.hours, rate: item.pricePerHour, subtotal: item.subtotal })) };
}
async function handleStripeEvent(rawBody, signature) {
  const event = stripe.verifyEvent(rawBody, signature);
  const supported = ['checkout.session.completed', 'checkout.session.expired', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'payment_intent.payment_failed'];
  if (!supported.includes(event.type)) return { received: true };
  const object = event.data?.object;
  if (!mongoose.isObjectIdOrHexString(object?.metadata?.paymentId)) return { received: true };
  let payment = await Payment.findById(object.metadata.paymentId).lean();
  if (!payment || payment.provider !== 'Stripe' || id(payment.request) !== object.metadata.requestId) fail('Stripe event does not match a payment.', 400);
  if (payment.status !== 'Pending') return { received: true }; // Finalized attempts are replay-safe.
  if (!payment.checkoutSessionId) payment = await ensureCheckout(payment);
  const failed = ['payment_intent.payment_failed', 'checkout.session.async_payment_failed'].includes(event.type);
  await reconcile(payment, { failed, ...(event.type === 'payment_intent.payment_failed' ? { failureIntentId: object.id } : {}) });
  return { received: true };
}
module.exports = { ownedRequest, settle, settlementView, cancelGateway, handleStripeEvent, reconcile, ensureCheckout, nextInstallment, safePayment };
