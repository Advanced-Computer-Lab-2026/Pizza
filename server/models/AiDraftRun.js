const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, required: true },
  term: { type: mongoose.Schema.Types.ObjectId, required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, required: true },
  schedule: mongoose.Schema.Types.ObjectId,
  version: Number,
  bachelorSeason: String,
  options: { type: [mongoose.Schema.Types.Mixed], required: true },
  constraints: mongoose.Schema.Types.Mixed,
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true }
});

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AiDraftRun', schema);
