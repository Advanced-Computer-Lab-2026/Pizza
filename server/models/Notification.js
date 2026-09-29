const mongoose = require('mongoose');

const NotificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: { type: String, required: true },
  channel: {
    type: String,
    enum: ['InApp', 'Email'],
    default: 'InApp'
  },
  title: { type: String },
  message: { type: String, required: true },
  relatedEntityType: String,
  relatedEntityId: { type: mongoose.Schema.Types.ObjectId },
  isRead: { type: Boolean, default: false },
  readAt: Date,
  sentAt: Date,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

NotificationSchema.index({ recipient: 1, isRead: 1 });
NotificationSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Notification', NotificationSchema);
