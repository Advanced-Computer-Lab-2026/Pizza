const mongoose = require('mongoose');

const metric = new mongoose.Schema({
  key: { type: String, required: true }, label: { type: String, required: true },
  applicable: { type: Boolean, required: true }, score: { type: Number, min: 0, max: 100, default: null },
  value: { type: Number, default: null }, weight: { type: Number, required: true, min: 0 },
  normalizedWeight: { type: Number, required: true, min: 0, max: 1 }, target: Number,
  explanation: { type: String, required: true }
}, { _id: false });

const schema = new mongoose.Schema({
  sourceType: { type: String, enum: ['AdvisingDraft', 'NormalTemplate'], required: true },
  schedule: { type: mongoose.Schema.Types.ObjectId, ref: 'Schedule' },
  template: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleTemplate' },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile' },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  scheduleRevision: { type: String, required: true },
  scheduleVersion: Number, sourceUpdatedAt: Date,
  policy: { type: mongoose.Schema.Types.ObjectId, ref: 'QualityCriteria', required: true },
  policyVersion: { type: Number, required: true, min: 1 },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  metrics: { type: [metric], required: true },
  overallScore: { type: Number, required: true, min: 0, max: 100 },
  issues: { type: [String], default: [] },
  // Retain exact selected meetings and structured preferences for reproducible evidence.
  inputSnapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  facts: { type: mongoose.Schema.Types.Mixed, required: true }
}, { timestamps: true });

schema.index({ schedule: 1, createdAt: -1 });
schema.index({ template: 1, createdAt: -1 });
module.exports = mongoose.model('ScheduleAssessment', schema);
