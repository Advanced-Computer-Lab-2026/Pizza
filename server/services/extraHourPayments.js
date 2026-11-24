const mongoose = require('mongoose');
const { ExtraHourRequest } = require('../models/Request');
const Payment = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const RequestHistory = require('../models/RequestHistory');
const Schedule = require('../models/Schedule');
const draftSeats = require('./draftSeats');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const notifications = require('./notificationService');

const egp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EGP', currencyDisplay: 'code' });

function notifySettlement(request, notice, session) {
  return notifications.notifyAdvisingStudent(request.student, {
    ...notice, relatedEntityType: 'Request', relatedEntityId: request._id
  }, session);
}

function requireReference(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('A stable transaction reference is required');
}
function money(value) {
  const cents = Math.round(value * 100);
  if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(cents) || Math.abs(value * 100 - cents) > 1e-6) {
    throw new Error('Amount must be positive EGP with at most two decimal places');
  }
  return cents / 100;
}
async function history(request, oldStatus, actor, action, session, note) {
  await RequestHistory.create([{
    request: request._id, oldStatus, newStatus: request.status, performedBy: actor, action, note
  }], { session });
}
async function eligibleRequest(requestId, session) {
  const request = await ExtraHourRequest.findById(requestId).session(session);
  if (!request || !['Approved', 'AwaitingPayment'].includes(request.status) ||
      ['Processing', 'Settled', 'Refunded', 'Cancelled'].includes(request.settlementStatus)) {
    throw new Error('Request is not available for settlement');
  }
  // Use the same term lock as schedule processing before changing the request's settlement.
  await lockTerms([request.term], session);
  money(request.totalCost);
  // Also protect pre-existing records created before these services were introduced.
  if (await Payment.exists({ request: requestId, status: { $in: ['Pending', 'Successful', 'Refunded'] } }).session(session) ||
      await DeferredCharge.exists({ request: requestId }).session(session)) {
    throw new Error('Request already has a payment or deferred charge');
  }
  return request;
}
async function replay(reference, requestId, method, session) {
  const payment = await Payment.findOne({ paymentReference: reference }).session(session);
  if (payment && (String(payment.request) !== String(requestId) || payment.method !== method)) {
    throw new Error('Transaction reference belongs to another operation');
  }
  return payment;
}
async function changeWallet(request, payment, credit, session) {
  const amount = money(payment.amount);
  const query = { student: request.student, currency: 'EGP' };
  if (!credit) query.balance = { $gte: amount };
  // Rounding occurs inside the atomic update; repeated decimal arithmetic cannot
  // leave an otherwise sufficient wallet a fraction of a piaster short.
  const wallet = await Wallet.findOneAndUpdate(query, [{ $set: {
    balance: { $round: [{ $add: [{ $ifNull: ['$balance', 0] }, credit ? amount : -amount] }, 2] }
  } }], { session, new: true, upsert: credit, updatePipeline: true });
  if (!wallet) throw new Error(credit ? 'EGP wallet is missing' : 'Insufficient EGP wallet balance');
  await WalletTransaction.create([{
    wallet: wallet._id, student: request.student, type: credit ? 'Credit' : 'Debit',
    amount, balanceAfter: wallet.balance, relatedRequest: request._id,
    relatedPayment: payment._id, description: credit ? 'Extra-hours refund' : 'Extra-hours payment'
  }], { session });
}

// These are trusted backend operations, not public HTTP endpoints. The caller must
// authenticate/authorize the actor. Gateway completion requires a verified provider
// result (signature/server verification), never a browser's payment-success claim.
async function payFromWallet({ requestId, paymentReference, actor }) {
  requireReference(paymentReference);
  return transaction(async session => {
    const previous = await replay(paymentReference, requestId, 'Wallet', session);
    if (previous) return previous;
    const request = await eligibleRequest(requestId, session);
    const oldStatus = request.status;
    const [payment] = await Payment.create([{
      student: request.student, request: request._id, amount: money(request.totalCost),
      method: 'Wallet', status: 'Successful', paymentReference, completedAt: new Date()
    }], { session });
    await changeWallet(request, payment, false, session);
    request.status = 'Paid';
    request.settlementStatus = 'Settled';
    request.settlementOption = 'Wallet';
    request.settlementPayment = payment._id;
    await request.save({ session });
    await history(request, oldStatus, actor, 'WalletPayment', session);
    await notifySettlement(request, {
      type: 'ExtraHourPaymentReceived', title: 'Extra-hours payment confirmed',
      message: `Your wallet payment of ${egp.format(payment.amount)} was confirmed. Your approved courses are now available. Open Advising requests for your receipt.`
    }, session);
    return payment;
  });
}

async function deferToInstallment({ requestId, installmentReference, deferredChargeReference, installmentLabel, installmentDueDate, actor }) {
  requireReference(installmentReference);
  requireReference(deferredChargeReference);
  return transaction(async session => {
    const previous = await DeferredCharge.findOne({ deferredChargeReference }).session(session);
    if (previous) {
      if (String(previous.request) !== String(requestId) || previous.installmentReference !== installmentReference) {
        throw new Error('Deferred reference belongs to another operation');
      }
      return previous;
    }
    const request = await eligibleRequest(requestId, session);
    const oldStatus = request.status;
    const [charge] = await DeferredCharge.create([{
      student: request.student, request: request._id, amount: money(request.totalCost),
      installmentReference, deferredChargeReference, confirmedAt: new Date(), installmentLabel, installmentDueDate
    }], { session });
    request.status = 'Deferred';
    request.settlementStatus = 'Settled';
    request.settlementOption = 'Deferred';
    await request.save({ session });
    await history(request, oldStatus, actor, 'DeferredPayment', session);
    await notifySettlement(request, {
      type: 'ExtraHourChargeDeferred', title: 'Extra-hours charge deferred',
      message: `${egp.format(charge.amount)} is due on your next university installment. Your approved courses are now available. Open Advising requests for the deferral confirmation.`
    }, session);
    return charge;
  });
}

async function beginGatewayPayment({ requestId, paymentReference, actor }) {
  requireReference(paymentReference);
  return transaction(async session => {
    const previous = await replay(paymentReference, requestId, 'Gateway', session);
    if (previous) return previous;
    const request = await eligibleRequest(requestId, session);
    const oldStatus = request.status;
    const [payment] = await Payment.create([{
      student: request.student, request: request._id, amount: money(request.totalCost),
      method: 'Gateway', paymentReference, status: 'Pending', provider: 'Stripe'
    }], { session });
    request.status = 'AwaitingPayment';
    request.settlementStatus = 'Processing';
    request.settlementOption = 'Gateway';
    request.settlementPayment = payment._id;
    await request.save({ session });
    await history(request, oldStatus, actor, 'GatewayPaymentStarted', session);
    return payment;
  });
}

async function finishGatewayPayment({ paymentId, status, gatewayReference, amount, currency, actor, failureReason }) {
  if (!['Successful', 'Failed', 'Cancelled'].includes(status)) throw new Error('Invalid gateway result');
  requireReference(gatewayReference);
  money(amount);
  if (currency !== 'EGP') throw new Error('Unexpected gateway currency');
  return transaction(async session => {
    const payment = await Payment.findById(paymentId).session(session);
    if (!payment || payment.method !== 'Gateway' || payment.amount !== amount) throw new Error('Gateway payment mismatch');
    if (payment.status !== 'Pending') {
      if ((payment.status === status || (payment.status === 'Refunded' && status === 'Successful')) &&
          payment.gatewayReference === gatewayReference) return payment;
      throw new Error('Gateway payment already finalized');
    }
    const request = await ExtraHourRequest.findById(payment.request).session(session);
    if (!request || request.settlementStatus !== 'Processing' ||
        String(request.settlementPayment) !== String(payment._id)) throw new Error('Payment is not the active attempt');
    await lockTerms([request.term], session);
    const oldStatus = request.status;
    payment.status = status;
    payment.gatewayReference = gatewayReference;
    payment.completedAt = new Date();
    payment.failureReason = failureReason;
    request.status = status === 'Successful' ? 'Paid' : 'AwaitingPayment';
    request.settlementStatus = status === 'Successful' ? 'Settled' : 'Pending';
    await payment.save({ session });
    await request.save({ session });
    await history(request, oldStatus, actor, `GatewayPayment${status}`, session);
    const paid = status === 'Successful';
    await notifySettlement(request, {
      type: paid ? 'ExtraHourPaymentReceived' : `ExtraHourPayment${status}`,
      title: paid ? 'Extra-hours payment confirmed' : `Extra-hours payment ${status.toLowerCase()}`,
      message: paid
        ? `Your online payment of ${egp.format(payment.amount)} was confirmed. Your approved courses are now available. Open Advising requests for your receipt.`
        : `Your online payment was ${status.toLowerCase()}. Open Advising requests to retry or choose another settlement option.`
    }, session);
    return payment;
  });
}

const conflict = message => { throw Object.assign(new Error(message), { status: 409 }); };

async function reversalScheduleChange(request, session) {
  const schedule = await Schedule.findOne({ student: request.student, term: request.term }).session(session);
  if (!schedule) return;
  const courses = new Set(request.items.filter(item => !item.alreadyScheduled).map(item => String(item.course)));
  const remaining = schedule.courses.filter(entry => !courses.has(String(entry.course)));
  if (remaining.length === schedule.courses.length) return;
  if (schedule.status === 'Processed') conflict('This charge has already been applied to a processed schedule.');
  return { schedule, remaining };
}

async function revokeScheduleAdditions(request, actor, session) {
  const change = await reversalScheduleChange(request, session);
  if (!change) return;
  const { schedule, remaining } = change;
  await draftSeats(schedule.courses, remaining, session);
  schedule.courses = remaining;
  schedule.reviewValidation = undefined;
  schedule.status = schedule.status === 'Reopened' ? 'Reopened' : 'Draft';
  schedule.version += 1;
  schedule.lastUpdatedBy = actor;
  await schedule.save({ session });
}

async function reversalRecord({ requestId, recordId }, session) {
  const request = await ExtraHourRequest.findById(requestId).session(session);
  if (!request) throw Object.assign(new Error('Extra-hours request not found.'), { status: 404 });
  await lockTerms([request.term], session);
  const deferred = request.settlementOption === 'Deferred';
  const model = deferred ? DeferredCharge : Payment;
  const record = await model.findOne({ _id: recordId, request: request._id, student: request.student }).session(session);
  if (!record) conflict('This financial record does not match the request.');
  return { request, record, deferred, terminal: deferred ? 'Cancelled' : 'Refunded' };
}

function requireReversible({ request, deferred, record }) {
  if (!['Cancelled', deferred ? 'Deferred' : 'Paid'].includes(request.status) ||
      (request.settlementStatus && request.settlementStatus !== 'Settled') ||
      record.status !== (deferred ? 'Pending' : 'Successful')) {
    conflict('Only a settled payment or an outstanding deferred charge can be reversed.');
  }
}

async function requestReversal({ requestId, recordId, actor, reason }) {
  requiredReversalReason(reason);
  reason = reason.trim();
  return transaction(async session => {
    const change = await reversalRecord({ requestId, recordId }, session);
    requireReversible(change);
    const { request, record } = change;
    if (request.financialReversal && !request.financialReversal.resolvedAt) {
      conflict('This request already has a financial reversal awaiting action.');
    }
    await reversalScheduleChange(request, session);
    const requestedAt = new Date();
    request.financialReversal = { record: record._id, requestedAt, requestedBy: actor, reason };
    await request.save({ session });
    await history(request, request.status, actor, 'FinancialReversalRequested', session, reason);
    await notifications.notifyActiveCoordinators({
      type: 'FinancialReversalRequested', title: 'Financial reversal awaiting action',
      message: `An extra-hours reversal for ${egp.format(record.amount)} requires action. In Extra-hours financial records, search for request ${request._id}.`,
      relatedEntityType: 'Request', relatedEntityId: request._id
    }, session);
    return { requestedAt, reason };
  });
}

function requiredReversalReason(reason) {
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 2000) {
    throw Object.assign(new Error('Enter a reversal reason of up to 2,000 characters.'), { status: 400 });
  }
}

async function reverseSettlement({ requestId, recordId, actor, reason }) {
  return transaction(async session => {
    const change = await reversalRecord({ requestId, recordId }, session);
    const { request, record, deferred, terminal } = change;
    if (request.settlementStatus === terminal && record.status === terminal) return record;
    requireReversible(change);
    const oldStatus = request.status;
    await revokeScheduleAdditions(request, actor, session);
    if (deferred) {
      record.cancelledAt = new Date();
    } else {
      await changeWallet(request, record, true, session);
      record.refundedAt = new Date();
    }
    record.status = terminal;
    await record.save({ session });
    request.status = terminal;
    request.settlementStatus = terminal;
    if (request.financialReversal) request.financialReversal.resolvedAt = new Date();
    await request.save({ session });
    await history(request, oldStatus, actor, 'FinancialReversal', session, reason);
    await notifySettlement(request, {
      type: deferred ? 'ExtraHourDeferredChargeCancelled' : 'ExtraHourPaymentRefunded',
      title: deferred ? 'Deferred extra-hours charge cancelled' : 'Extra-hours payment refunded',
      message: deferred
        ? `The charge of ${egp.format(record.amount)} was removed from your next installment. The related extra hours are no longer available.`
        : `${egp.format(record.amount)} was refunded to your university wallet. The related extra hours are no longer available.`
    }, session);
    return record;
  });
}

module.exports = { payFromWallet, deferToInstallment, beginGatewayPayment, finishGatewayPayment, requestReversal, reverseSettlement };
