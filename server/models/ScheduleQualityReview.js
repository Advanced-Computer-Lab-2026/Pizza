const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  sourceType: { type: String, enum: ['AdvisingDraft', 'NormalTemplate'], required: true },
  sourceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
  assessment: { type: mongoose.Schema.Types.ObjectId, ref: 'ScheduleAssessment', required: true },
  reason: { type: String, trim: true, required: true, maxlength: 4000 },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['Review Open'], default: 'Review Open', required: true },
  history: { type: [{
    fromStatus: { type: String, required: true },
    toStatus: { type: String, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, required: true },
    at: { type: Date, required: true }
  }], required: true }
}, { timestamps: true });

// Prevent concurrent submissions from opening duplicate reviews for a schedule.
schema.index({ sourceType: 1, sourceId: 1 }, { unique: true, partialFilterExpression: { status: 'Review Open' } });
schema.index({ owner: 1, createdAt: -1 });
module.exports = mongoose.model('ScheduleQualityReview', schema);
