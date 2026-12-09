
const mongoose = require('mongoose');
const {
  APPOINTMENT_STATUSES,
  APPOINTMENT_PURPOSES
} = require('./appointmentContract');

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

  // Appointment date and time
  startAt: {
    type: Date,
    required: true
  },

  endAt: {
    type: Date,
    required: true
  },

  durationMinutes: {
    type: Number,
    required: true,
    min: 1,
    validate: Number.isSafeInteger
  },

  timeZoneAtBooking: {
    type: String,
    required: true
  },

  purpose: {
    type: String,
    enum: APPOINTMENT_PURPOSES,
    required: true
  },

  status: {
    type: String,
    enum: Object.values(APPOINTMENT_STATUSES),
    required: true,
    default: APPOINTMENT_STATUSES.BOOKED
  },

  bookedAt: {
    type: Date,
    required: true,
    default: Date.now
  },

  cancelledAt: Date,
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },

  rescheduledAt: Date,
  rescheduledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },

  rescheduledTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Appointment'
  },

  rescheduledFrom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Appointment'
  },

  // Booking policy snapshot
  policySnapshot: {
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger
    },
    minimumBookingNoticeMinutes: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger
    }
  },

  // REQ 150: Safe delivery status; OAuth credentials stay in CalendarIntegration.
  calendarSync: {
    status: { type: String, enum: ['Pending', 'Synced', 'Failed', 'NotConnected'], default: 'Pending' },
    lastAttemptAt: Date,
    syncedAt: Date,
    errorCode: String
  },

  // REQ 151: Advisor's private consultation notes.
  // select: false prevents these notes from being included
  // in normal Appointment queries by default.
  privateNotes: {
    type: String,
    default: '',
    select: false,
    maxlength: 10000
  },

  // REQ 151 and REQ 152: Summary that may be published
  // and shown to the student.
  publishedSummary: {
    type: String,
    default: '',
    trim: true,
    maxlength: 5000
  },

  // Records when the Advisor submitted the consultation outcome.
  outcomeRecordedAt: {
    type: Date
  },

  // Records which Advisor submitted the outcome.
  outcomeRecordedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }

}, { timestamps: true });

// Existing indexes
AppointmentSchema.index({
  advisor: 1,
  status: 1,
  startAt: 1,
  endAt: 1
});

AppointmentSchema.index({
  student: 1,
  startAt: -1
});

// Validate appointment duration.
AppointmentSchema.pre('validate', function() {
  if (this.startAt && this.endAt && this.endAt <= this.startAt) {
    this.invalidate(
      'endAt',
      'Appointment end must be after its start.'
    );
  }

  if (
    this.startAt &&
    this.endAt &&
    Number.isSafeInteger(this.durationMinutes) &&
    this.endAt.getTime() - this.startAt.getTime() !==
      this.durationMinutes * 60000
  ) {
    this.invalidate(
      'durationMinutes',
      'Appointment duration must match its UTC start and end instants.'
    );
  }
});

module.exports = mongoose.model('Appointment', AppointmentSchema);
