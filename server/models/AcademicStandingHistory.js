const mongoose = require('mongoose');

const AcademicStandingHistorySchema = new mongoose.Schema({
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
  standing: {
    type: String,
    enum: ['Probation', 'Good Standing'],
    required: true
  },
  warningEmailSentAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

AcademicStandingHistorySchema.index(
  { student: 1, term: 1 },
  { unique: true }
);

module.exports = mongoose.model(
  'AcademicStandingHistory',
  AcademicStandingHistorySchema
);