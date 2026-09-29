const mongoose = require('mongoose');

const WalletTransactionSchema = new mongoose.Schema({
  wallet: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Wallet',
    required: true
  },
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  type: {
    type: String,
    enum: ['Credit', 'Debit'],
    required: true
  },
  amount: { type: Number, required: true, min: 0.01 },
  balanceAfter: { type: Number, required: true, min: 0 },
  relatedRequest: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request'
  },
  relatedPayment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PaymentTransaction'
  },
  description: String,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

WalletTransactionSchema.index({ wallet: 1, createdAt: -1 });
WalletTransactionSchema.index({ student: 1, createdAt: -1 });
WalletTransactionSchema.index({ relatedPayment: 1, type: 1 }, {
  unique: true, partialFilterExpression: { relatedPayment: { $type: 'objectId' } }
});

module.exports = mongoose.model('WalletTransaction', WalletTransactionSchema);
