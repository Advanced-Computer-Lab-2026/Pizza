const mongoose = require('mongoose');

const AnnouncementReceiptSchema = new mongoose.Schema({
  announcement: { type: mongoose.Schema.Types.ObjectId, ref: 'Announcement', required: true },
  studentProfile: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
  studentUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['Pending', 'Sending', 'Delivered', 'Skipped', 'Failed'], default: 'Pending' },
  attempts: { type: Number, default: 0, min: 0 },
  nextAttemptAt: { type: Date, required: true },
  claimToken: String,
  claimUntil: Date,
  message: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingMessage', default: null },
  deliveredAt: Date,
  readAt: Date,
  skippedReason: String,
  lastError: String
}, { timestamps: true });

AnnouncementReceiptSchema.index({ announcement: 1, studentProfile: 1 }, { unique: true, name: 'one_announcement_receipt_per_student' });
AnnouncementReceiptSchema.index({ announcement: 1, status: 1, nextAttemptAt: 1 });
AnnouncementReceiptSchema.index({ announcement: 1, claimUntil: 1 });
AnnouncementReceiptSchema.index({ studentUser: 1, status: 1, readAt: 1, message: 1 });

module.exports = mongoose.model('AnnouncementReceipt', AnnouncementReceiptSchema);
