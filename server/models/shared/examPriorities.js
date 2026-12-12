const mongoose = require('mongoose');
const { MODEL, STRATEGIES, LEVELS } = require('../../services/examPriorityRules');
const priorityLevel = () => ({ type: String, enum: LEVELS, required: true });

module.exports = new mongoose.Schema({
  revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  periodVersion: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  instructions: { type: String, maxlength: 1000, default: '' },
  mode: { type: String, enum: ['AI', 'Manual', 'Fallback'], required: true },
  model: { type: String, enum: [MODEL, null], default: null },
  strategy: { type: String, enum: STRATEGIES, required: true },
  spacing: priorityLevel(), dailyWorkload: priorityLevel(), compactness: priorityLevel(),
  weights: { spacing: { type: Number, enum: [1, 3, 6], required: true },
    dailyWorkload: { type: Number, enum: [1, 3, 6], required: true }, compactness: { type: Number, enum: [1, 3, 6], required: true } },
  weightsVersion: { type: Number, enum: [1], required: true },
  datasetFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/ },
  interpretedAt: { type: Date, required: true },
  interpretedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  attempts: { type: Number, min: 0, max: 2, required: true }
}, { _id: false });
