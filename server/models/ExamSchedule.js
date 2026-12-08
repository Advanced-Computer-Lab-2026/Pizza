const mongoose = require('mongoose');
const { MODEL, STRATEGIES, LEVELS } = require('../services/examPriorityRules');
const count = () => ({ type: Number, required: true, min: 0, validate: Number.isSafeInteger });
const ref = name => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required: true });
const schema = new mongoose.Schema({
  period: ref('ExamPeriod'),
  revision: { ...count(), min: 1 },
  generationId: { type: mongoose.Schema.Types.ObjectId, required: true },
  candidateId: { type: String, enum: ['candidate-1', 'candidate-2', 'candidate-3'], required: true },
  status: { type: String, enum: ['Draft'], default: 'Draft', required: true },
  label: { type: String, required: true },
  strategy: { type: String, enum: STRATEGIES, required: true },
  priorities: {
    revision: { ...count(), min: 1 }, mode: { type: String, enum: ['AI', 'Manual', 'Fallback'], required: true },
    model: { type: String, enum: [MODEL, null], default: null },
    strategy: { type: String, enum: STRATEGIES, required: true },
    spacing: { type: String, enum: LEVELS, required: true }, dailyWorkload: { type: String, enum: LEVELS, required: true },
    compactness: { type: String, enum: LEVELS, required: true }
  },
  sourceFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/ },
  entries: { type: [new mongoose.Schema({
    courseId: ref('Course'), courseCode: { type: String, required: true }, title: { type: String, required: true },
    date: { type: String, required: true }, startTime: { type: String, required: true }, endTime: { type: String, required: true },
    duration: { type: Number, required: true, enum: [120, 180] }, location: { type: String, default: '' }
  }, { _id: false })], default: [] },
  metrics: { requiredCourses: count(), scheduledCourses: count(), unscheduledCourses: count(), studentClashes: count(),
    affectedStudents: count(), preparationGapPairs: { ...count(), default: 0 },
    averagePreparationGapDays: { type: Number, min: 0, default: null }, examDays: count() },
  validation: { complete: { type: Boolean, required: true }, zeroStudentClashes: { type: Boolean, required: true },
    validSlots: { type: Boolean, required: true } },
  unresolvedClashes: { type: [new mongoose.Schema({ courseA: ref('Course'), courseB: ref('Course'), sharedStudents: count() }, { _id: false })], default: [] },
  unscheduledCourseIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
  unscheduledCourses: { type: [new mongoose.Schema({ courseId: ref('Course'), courseCode: { type: String, required: true },
    title: { type: String, required: true } }, { _id: false })], default: [] },
  weights: { spacing: { type: Number, min: 0, required: true }, dailyWorkload: { type: Number, min: 0, required: true },
    compactness: { type: Number, min: 0, required: true } },
  localMoves: count(), searchLimitReached: { type: Boolean, required: true }, availableSlots: { ...count(), min: 1 },
  method: { type: String, required: true }, notice: { type: String, required: true },
  createdBy: ref('User')
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ period: 1, revision: 1, candidateId: 1 }, { unique: true });
module.exports = mongoose.model('ExamSchedule', schema);
