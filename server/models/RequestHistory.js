const mongoose = require('mongoose');

const RequestHistorySchema = new mongoose.Schema({
  request: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Request',
    required: true
  },
  action: { type: String, required: true },
  oldStatus: String,
  newStatus: String,
  performedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  note: String,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

RequestHistorySchema.index({ request: 1, createdAt: 1 });

module.exports = mongoose.model('RequestHistory', RequestHistorySchema);
