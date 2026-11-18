
const mongoose = require('mongoose');

const SyncedEventSchema = new mongoose.Schema({
  sourceKey: {
    type: String,
    required: true
  },
  googleEventId: {
    type: String,
    required: true
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, { _id: false });

const CalendarIntegrationSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  provider: {
    type: String,
    enum: ['Google', 'Outlook', 'Apple'],
    required: true
  },
  providerAccountId: {
    type: String,
    required: true
  },
  providerAccountEmail: String,
  calendarUrl: String,
  calendarId: {
    type: String,
    required: true
  },
  accessToken: {
    type: String,
    required: true,
    select: false
  },
  refreshToken: {
    type: String,
    select: false
  },
  expiresAt: Date,
  connectedAt: {
    type: Date,
    default: Date.now
  },
  lastSyncAt: Date,
  lastSyncedSchedule: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Schedule'
  },
  lastSyncedScheduleVersion: Number,
  syncedEvents: {
    type: [SyncedEventSchema],
    default: []
  }
}, { timestamps: true });

module.exports = mongoose.model('CalendarIntegration', CalendarIntegrationSchema);
