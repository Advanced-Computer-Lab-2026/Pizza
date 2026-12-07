const mongoose = require('mongoose');

const AdvisorOutOfOfficeSchema = new mongoose.Schema({
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  autoReply: { type: String, required: true, trim: true, maxlength: 4000 },
  enabled: { type: Boolean, default: true, required: true },
  status: { type: String, enum: ['Disabled', 'Scheduled', 'Active', 'Ended'], default: 'Scheduled', required: true }
}, { timestamps: true });

AdvisorOutOfOfficeSchema.index({ enabled: 1, startAt: 1, endAt: 1, status: 1 });

module.exports = mongoose.model('AdvisorOutOfOffice', AdvisorOutOfOfficeSchema);
