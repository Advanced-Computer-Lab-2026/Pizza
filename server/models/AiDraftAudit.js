const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  schedule: { type: mongoose.Schema.Types.ObjectId, required: true },
  version: { type: Number, required: true },
  term: { type: mongoose.Schema.Types.ObjectId, required: true },
  termCode: String,
  studentId: String,
  actorName: String,
  actorRole: String,
  optionRank: Number,
  model: String,
  rationale: String,
  appliedAt: { type: Date, required: true },
  modifiedOnApply: Boolean,
  modifiedAt: Date,
  baselineSeconds: { type: Number, required: true },
  elapsedSeconds: { type: Number, required: true },
  estimatedSecondsSaved: { type: Number, required: true }
});

schema.index({ schedule: 1, version: 1 }, { unique: true });
schema.index({ appliedAt: -1, _id: -1 });

module.exports = mongoose.model('AiDraftAudit', schema);
