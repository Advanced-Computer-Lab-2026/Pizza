const mongoose = require('mongoose');

const AdvisorAssignmentHistorySchema = new mongoose.Schema({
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
  assignedAt: { type: Date, default: Date.now, required: true },
  // Legacy assignments are recorded when observed; their original start is unknown.
  assignmentStartUnknown: { type: Boolean, default: false },
  removedAt: Date,
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

AdvisorAssignmentHistorySchema.index({ student: 1, assignedAt: -1 });

module.exports = mongoose.model('AdvisorAssignmentHistory', AdvisorAssignmentHistorySchema);
