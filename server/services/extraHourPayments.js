const mongoose = require('mongoose');
const { ExtraHourRequest } = require('../models/Request');
const Payment = require('../models/PaymentTransaction');
const DeferredCharge = require('../models/DeferredCharge');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const RequestHistory = require('../models/RequestHistory');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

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
    balance: { $round: [{ $add: ['$balance', credit ? amount : -amount] }, 2] }
  } }], { session, new: true, updatePipeline: true });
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
    return payment;
  });
}

// Call only after the Coordinator/Administrator has established cancellation
// eligibility. The reason and actor are retained with the financial reversal.
async function reverseSettlement({ requestId, actor, reason }) {
  requireReference(reason);
  if (!mongoose.isValidObjectId(actor)) throw new Error('An authorized actor is required');
  return transaction(async session => {
    const request = await ExtraHourRequest.findById(requestId).session(session);
    if (!request) throw new Error('Unknown extra-hours request');
    if (['Refunded', 'Cancelled'].includes(request.settlementStatus)) return request;
    if (request.settlementStatus !== 'Settled') throw new Error('No settled charge to reverse');
    await lockTerms([request.term], session);
    const oldStatus = request.status;
    if (request.settlementOption === 'Deferred') {
      const charge = await DeferredCharge.findOne({ request: request._id, status: 'Pending' }).session(session);
      if (!charge) throw new Error('Deferred charge is not outstanding');
      charge.status = 'Cancelled';
      charge.cancelledAt = new Date();
      await charge.save({ session });
      request.status = 'Cancelled';
      request.settlementStatus = 'Cancelled';
    } else {
      const payment = await Payment.findOne({ request: request._id, status: 'Successful' }).session(session);
      if (!payment) throw new Error('No successful payment to refund');
      await changeWallet(request, payment, true, session);
      payment.status = 'Refunded';
      payment.refundedAt = new Date();
      await payment.save({ session });
      request.status = 'Refunded';
      request.settlementStatus = 'Refunded';
    }
    await request.save({ session });
    await history(request, oldStatus, actor, 'FinancialReversal', session, reason);
    return request;
  });
}

module.exports = { payFromWallet, deferToInstallment, beginGatewayPayment, finishGatewayPayment, reverseSettlement };
