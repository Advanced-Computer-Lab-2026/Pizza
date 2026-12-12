const mongoose = require('mongoose');

const AnnouncementSchema = new mongoose.Schema({
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 4000 },
  criteria: {
    incompleteSchedule: { type: Boolean, default: false },
    pendingPayment: { type: Boolean, default: false },
    match: { type: String, enum: ['any', 'all'], default: 'any' }
  },
  scheduledAt: { type: Date, required: true },
  status: { type: String, enum: ['Scheduled', 'Processing', 'Completed', 'CompletedWithFailures', 'Cancelled'], default: 'Scheduled' },
  startedAt: Date,
  completedAt: Date,
  lockUntil: Date,
  lastError: String
}, { timestamps: true });

AnnouncementSchema.index({ status: 1, scheduledAt: 1, lockUntil: 1 });
AnnouncementSchema.index({ advisor: 1, createdAt: -1 });

module.exports = mongoose.model('Announcement', AnnouncementSchema);
