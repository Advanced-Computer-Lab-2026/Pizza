const mongoose = require('mongoose');
const { DAYS, TYPES, DEFAULT_DURATIONS, validateExamPeriod } = require('../services/examPeriodConfiguration');

const TimeSlotSchema = new mongoose.Schema({
  startTime: { type: String, required: true },
  endTime: { type: String, required: true }
}, { _id: false });

const ExamPeriodSchema = new mongoose.Schema({
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  schedulingPriorities: { type: require('./shared/examPriorities'), default: undefined },
  // Historical metadata from periods saved before the recommendation feature was retired.
  examRecommendation: { type: mongoose.Schema.Types.Mixed, select: false },
  examGenerationRevision: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  examDraft: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamScheduleRevision', default: null },
  examPublished: { type: mongoose.Schema.Types.ObjectId, ref: 'ExamScheduleRevision', default: null },
  examTimetableRevision: { type: Number, default: 0, min: 0 },
  examPublicationRevision: { type: Number, default: 0, min: 0 },
  examPublicationReview: { type: mongoose.Schema.Types.Mixed, default: null },
  excludedCourses: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }], default: [],
    validate: { validator: values => new Set(values.map(String)).size === values.length,
      message: 'Course exemptions must not contain duplicates.' } },
  type: { type: String, enum: TYPES, required: true },
  // Date-only strings preserve the configured calendar day in every timezone.
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  allowedDays: [{ type: String, enum: DAYS }],
  timeSlots: { type: [TimeSlotSchema], default: undefined },
  defaultDuration: { type: Number, required: true, min: 1, max: 1439, validate: Number.isInteger,
    default: function () { return DEFAULT_DURATIONS[this.type]; } }
}, { timestamps: true, optimisticConcurrency: true });

ExamPeriodSchema.index({ term: 1, startDate: 1 });
ExamPeriodSchema.pre('validate', function () {
  const errors = validateExamPeriod({
    term: String(this.term || ''), type: this.type, startDate: this.startDate, endDate: this.endDate,
    allowedDays: this.allowedDays, timeSlots: this.timeSlots, defaultDuration: this.defaultDuration
  });
  for (const error of errors) this.invalidate(error.field, error.message);
  if (!errors.length) {
    this.allowedDays = DAYS.filter(day => this.allowedDays.includes(day));
    this.timeSlots.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }
});

module.exports = mongoose.model('ExamPeriod', ExamPeriodSchema);
