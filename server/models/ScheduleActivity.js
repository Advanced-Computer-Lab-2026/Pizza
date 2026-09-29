const mongoose = require('mongoose');

const ScheduleActivitySchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  studentIdSnapshot: { type: String, required: true },
  schedule: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Schedule'
  },
  version: { type: Number, required: true },
  action: {
    type: String,
    enum: ['Processed', 'Reopened', 'Updated'],
    required: true
  },
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  actorNameSnapshot: { type: String, required: true },
  actorEmailSnapshot: { type: String, required: true },
  actorRoleSnapshot: { type: String, required: true },
  reopenReason: String,
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

ScheduleActivitySchema.index({ student: 1, createdAt: -1 });
ScheduleActivitySchema.index({ actor: 1, createdAt: -1 });

module.exports = mongoose.model('ScheduleActivity', ScheduleActivitySchema);
