const mongoose = require('mongoose');

const GraduationPlanSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true
  },
  advisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  status: {
    type: String,
    enum: ['Draft', 'Submitted', 'Accepted', 'Rejected'],
    default: 'Draft'
  },
  terms: [{
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm' },
    courses: [{
      course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
      isExitExam: { type: Boolean, default: false }
    }]
  }],
  responseNote: String,
  submittedAt: Date,
  decidedAt: Date,
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  exitExamRequest: { type: mongoose.Schema.Types.ObjectId, ref: 'Request' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isPrivateDraft: { type: Boolean, default: false }
}, { timestamps: true });

GraduationPlanSchema.index({ student: 1, status: 1 });

module.exports = mongoose.model('GraduationPlan', GraduationPlanSchema);
