const mongoose = require('mongoose');

const PaymentTransactionSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  request: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request',
    required: true
  },
  amount: { type: Number, required: true, min: 0.01 },
  method: {
    type: String,
    enum: ['Wallet', 'Gateway'],
    required: true
  },
  status: {
    type: String,
    enum: ['Pending', 'Successful', 'Failed', 'Cancelled', 'Refunded'],
    default: 'Pending'
  },
  paymentReference: { type: String, unique: true, sparse: true },
  gatewayReference: { type: String, unique: true, sparse: true },
  failureReason: String,
  checkoutSessionId: { type: String, unique: true, sparse: true },
  checkoutUrl: String,
  checkoutExpiresAt: Date,
  provider: { type: String, enum: ['Stripe'] },
  createdAt: { type: Date, default: Date.now },
  completedAt: Date,
  refundedAt: Date,
  originalPayment: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentTransaction' }
}, { timestamps: true });

PaymentTransactionSchema.index({ request: 1 });
PaymentTransactionSchema.index({ request: 1 }, {
  unique: true,
  partialFilterExpression: { status: { $in: ['Successful', 'Refunded'] } },
  name: 'one_successful_payment_per_request'
});
PaymentTransactionSchema.index({ student: 1, createdAt: -1 });
PaymentTransactionSchema.index({ status: 1, method: 1 });

module.exports = mongoose.model('PaymentTransaction', PaymentTransactionSchema);
