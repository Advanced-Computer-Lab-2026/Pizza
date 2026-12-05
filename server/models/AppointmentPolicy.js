const mongoose = require('mongoose');

const ReminderRuleSchema = new mongoose.Schema({
  // Minutes before an appointment. Delivery is intentionally handled outside REQ 144.
  leadTimeMinutes: { type: Number, required: true, min: 0 }
});

const AppointmentPolicySchema = new mongoose.Schema({
  scope: { type: String, enum: ['global'], required: true, unique: true },
  bookingNotice: {
    minimumLeadTimeMinutes: { type: Number, required: true, min: 0 }
  },
  cancellationNotice: {
    minimumLeadTimeMinutes: { type: Number, required: true, min: 0 }
  },
  reminders: { type: [ReminderRuleSchema], required: true, default: [] },
  version: { type: Number, required: true, default: 1, min: 1 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

module.exports = mongoose.model('AppointmentPolicy', AppointmentPolicySchema);
