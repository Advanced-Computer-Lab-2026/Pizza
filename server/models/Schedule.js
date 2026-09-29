const mongoose = require('mongoose');

const ScheduleSchema = new mongoose.Schema({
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
  scheduleType: {
    type: String,
    enum: ['Normal', 'Advising'],
    required: true
  },
  status: {
    type: String,
    enum: [
      'Not Started',
      'Draft',
      'ReadyForReview',
      'ChangeRequestPending',
      'PendingApproval',
      'AwaitingPaymentChoice',
      'Deferred',
      'ReadyToProcess',
      'Processed',
      'Reopened',
      'ScheduleAssigned',
      'SwapRequestOpen',
      'SwapCompleted',
      'SwapWithdrawn',
      'SwapExpired'
    ],
    default: 'Draft'
  },
  version: { type: Number, default: 1 },
  courses: [{
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
    category: {
      type: String,
      enum: ['Mandatory', 'Regular', 'Extra', 'BachelorProject'],
      required: true
    },
    // Each slot identifies a group, including all of that group's weekly meetings.
    lectureSlotId: String,
    tutorialSlotId: String,
    labSlotId: String
  }],
  scheduleTemplate: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ScheduleTemplate'
  },
  groupNumber: Number,
  reopenReason: String,
  lastUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

ScheduleSchema.index({ student: 1, term: 1 }, { unique: true });

module.exports = mongoose.model('Schedule', ScheduleSchema);
