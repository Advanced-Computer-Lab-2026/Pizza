const mongoose = require('mongoose');
const { APPOINTMENT_STATUSES, APPOINTMENT_PURPOSES } = require('./appointmentContract');

const AppointmentSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  advisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // Absolute instants. The timezone below is retained for historical display.
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  durationMinutes: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  timeZoneAtBooking: { type: String, required: true },
  purpose: {
    type: String,
    enum: APPOINTMENT_PURPOSES,
    required: true
  },
  // Booked blocks availability. The terminal/future states are part of the
  // shared Feature 3 contract; cancellation/rescheduling transitions are not
  // implemented by REQ 145.
  status: {
    type: String,
    enum: Object.values(APPOINTMENT_STATUSES),
    required: true,
    default: APPOINTMENT_STATUSES.BOOKED
  },
  bookedAt: { type: Date, required: true, default: Date.now },
  cancelledAt: { type: Date },
  cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  rescheduledAt: { type: Date },
  rescheduledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  rescheduledTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment' },
  rescheduledFrom: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment' },
  policySnapshot: {
    version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    minimumBookingNoticeMinutes: { type: Number, required: true, min: 0, validate: Number.isSafeInteger }
  }
}, { timestamps: true });

AppointmentSchema.index({ advisor: 1, status: 1, startAt: 1, endAt: 1 });
AppointmentSchema.index({ student: 1, startAt: -1 });

AppointmentSchema.pre('validate', function() {
  if (this.startAt && this.endAt && this.endAt <= this.startAt) {
    this.invalidate('endAt', 'Appointment end must be after its start.');
  }
  if (this.startAt && this.endAt && Number.isSafeInteger(this.durationMinutes) &&
      this.endAt.getTime() - this.startAt.getTime() !== this.durationMinutes * 60000) {
    this.invalidate('durationMinutes', 'Appointment duration must match its UTC start and end instants.');
  }
});

module.exports = mongoose.model('Appointment', AppointmentSchema);
