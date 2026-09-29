const mongoose = require('mongoose');

const DeferredChargeSchema = new mongoose.Schema({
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
  amount: { type: Number, required: true },
  installmentReference: { type: String, required: true },
  deferredChargeReference: { type: String, unique: true, sparse: true },
  status: {
    type: String,
    enum: ['Pending', 'Paid', 'Cancelled'],
    default: 'Pending'
  },
  confirmedAt: Date,
  cancelledAt: Date,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

DeferredChargeSchema.index({ student: 1, status: 1 });
DeferredChargeSchema.index({ deferredChargeReference: 1 });

module.exports = mongoose.model('DeferredCharge', DeferredChargeSchema);
