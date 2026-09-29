const mongoose = require('mongoose');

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
  providerAccountId: { type: String, required: true },
  calendarId: { type: String, required: true },
  accessToken: { type: String, required: true },
  refreshToken: { type: String },
  expiresAt: Date,
  connectedAt: { type: Date, default: Date.now },
  lastSyncAt: Date
}, { timestamps: true });

module.exports = mongoose.model('CalendarIntegration', CalendarIntegrationSchema);
