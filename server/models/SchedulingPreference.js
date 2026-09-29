const mongoose = require('mongoose');

const SchedulingPreferenceSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  term: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicTerm',
    required: true
  },
  preferences: [{
    type: {
      type: String,
      enum: ['PreferredDay', 'AvoidedDay', 'PreferredTimeRange', 'AvoidedTimeRange', 'PreferredGroup', 'DesiredDayOff'],
      required: true
    },
    day: String,
    startTime: String,
    endTime: String,
    groupNumber: Number,
    value: String,
    priority: { type: Number, default: 1 }
  }],
  note: String,
  lastUpdatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

SchedulingPreferenceSchema.index({ student: 1, term: 1 }, { unique: true });

module.exports = mongoose.model('SchedulingPreference', SchedulingPreferenceSchema);
