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
  amount: { type: Number, required: true, min: 0.01 },
  installmentReference: { type: String, required: true },
  installmentLabel: String,
  installmentDueDate: Date,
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
DeferredChargeSchema.index({ request: 1 }, { unique: true });

module.exports = mongoose.model('DeferredCharge', DeferredChargeSchema);
