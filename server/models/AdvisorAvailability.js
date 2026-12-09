const mongoose = require('mongoose');
const { ADVISOR_TIME_ZONE } = require('./appointmentContract');

const WeeklyWindowSchema = new mongoose.Schema({
  // ISO weekday: Monday = 1 ... Sunday = 7.
  weekday: { type: Number, required: true, min: 1, max: 7 },
  // Local wall-clock time in Cairo.
  startTime: { type: String, required: true },
  endTime: { type: String, required: true }
}, { _id: false });

const BlockedPeriodSchema = new mongoose.Schema({
  // These are absolute UTC instants, unlike recurring weekly window times.
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  reason: { type: String, trim: true }
});

const AdvisorAvailabilitySchema = new mongoose.Schema({
  advisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  timeZone: { type: String, required: true, default: ADVISOR_TIME_ZONE },
  appointmentDurationMinutes: { type: Number, required: true },
  weeklyWindows: { type: [WeeklyWindowSchema], default: [] },
  blockedPeriods: { type: [BlockedPeriodSchema], default: [] },
  version: { type: Number, default: 1, min: 1 },
  // Appointment booking and blocked-period edits increment this in a transaction
  // to serialize schedule-changing writes without invalidating the editor version.
  bookingRevision: { type: Number, default: 0, min: 0, select: false }
}, { timestamps: true });

AdvisorAvailabilitySchema.index({ advisor: 1 }, { unique: true });

module.exports = mongoose.model('AdvisorAvailability', AdvisorAvailabilitySchema);
