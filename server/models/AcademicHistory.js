const mongoose = require('mongoose');

const AcademicHistorySchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudentProfile',
    required: true,
    unique: true
  },
  records: [{
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    grade: String,
    creditsEarned: Number,
    attemptType: {
      type: String,
      enum: ['Regular', 'FirstMakeup', 'SecondMakeup'],
      required: true
    },
    resultStatus: {
      type: String,
      enum: ['Passed', 'Failed', 'Unattended'],
      required: true
    },
    completionDate: Date
  }],
  cumulativeGPA: { type: Number, default: 0.0 },
  totalHoursCompleted: { type: Number, default: 0 }
}, { timestamps: true });

AcademicHistorySchema.index({ student: 1 });

module.exports = mongoose.model('AcademicHistory', AcademicHistorySchema);
