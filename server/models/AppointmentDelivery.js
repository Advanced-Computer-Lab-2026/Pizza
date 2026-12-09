const mongoose = require('mongoose');

// Durable work queued in the same transaction as a booking change. Network
// calls happen after commit, so an SMTP/Google outage cannot lose a booking.
const AppointmentDeliverySchema = new mongoose.Schema({
  appointment: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', required: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  channel: { type: String, enum: ['Email', 'Calendar'], required: true },
  kind: { type: String, enum: ['Confirmation', 'Cancellation', 'Reschedule', 'Reminder', 'CalendarSync'], required: true },
  dedupeKey: { type: String, required: true, unique: true },
  leadTimeMinutes: Number,
  policyVersion: Number,
  status: { type: String, enum: ['Pending', 'Processing', 'Sent', 'Skipped'], default: 'Pending', required: true },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  leaseToken: String,
  leaseUntil: Date,
  lastError: String,
  sentAt: Date
}, { timestamps: true });

AppointmentDeliverySchema.index({ status: 1, nextAttemptAt: 1, leaseUntil: 1 });
module.exports = mongoose.model('AppointmentDelivery', AppointmentDeliverySchema);
