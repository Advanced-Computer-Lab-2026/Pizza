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
  // Written by the advising workflow only after validating this exact version.
  // Missing or stale validation keeps non-final schedules private from students.
  reviewValidation: {
    type: new mongoose.Schema({
      version: { type: Number, required: true },
      validatedAt: { type: Date, required: true },
      validatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      requiredCourses: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
      blockingIssues: { type: [String], default: [] }
    }, { _id: false }),
    default: undefined
  },
  courses: [{
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
    category: {
      type: String,
      enum: ['Mandatory', 'Regular', 'Extra'],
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
  // A saved season indicates the student is taking the bachelor project.
  bachelorSeason: { type: String, enum: ['Winter', 'Spring'] },
  reopenReason: String,
  aiDraftFingerprint: String,
  lastUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

ScheduleSchema.index({ student: 1, term: 1 }, { unique: true });

ScheduleSchema.pre('save', async function () {
  if (this.aiDraftFingerprint && (this.isModified('courses') || this.isModified('bachelorSeason'))) {
    const { markAiDraftModified } = require('../services/aiDraftAudit');
    await markAiDraftModified(this, this.$session());
  }
});

module.exports = mongoose.model('Schedule', ScheduleSchema);
