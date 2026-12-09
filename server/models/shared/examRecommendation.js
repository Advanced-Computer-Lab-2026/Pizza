const mongoose = require('mongoose');
const { MODEL } = require('../../services/examPriorityRules');
const { REASONS, EVIDENCE_FIELDS } = require('../../services/examRecommendationRules');
const positiveInteger = () => ({ type: Number, required: true, min: 1, validate: Number.isSafeInteger });
const schema = new mongoose.Schema({
  revision: positiveInteger(), generationRevision: positiveInteger(),
  generationId: { type: mongoose.Schema.Types.ObjectId, required: true },
  candidateId: { type: String, enum: ['candidate-1', 'candidate-2', 'candidate-3'], required: true },
  mode: { type: String, enum: ['AI', 'Manual', 'Fallback'], required: true }, model: { type: String, enum: [MODEL, null], default: null },
  reasonCodes: { type: [{ type: String, enum: REASONS }], required: true,
    validate: values => values.length >= 1 && values.length <= 3 && new Set(values).size === values.length && values.includes('lowest_clashes') },
  evidence: { type: new mongoose.Schema(Object.fromEntries(EVIDENCE_FIELDS.map(field => [field, field === 'averagePreparationGapDays'
    ? { type: Number, min: 0, default: null } : { type: Number, min: 0, required: true, validate: Number.isSafeInteger }])), { _id: false }), required: true },
  sourceFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/ },
  candidatesFingerprint: { type: String, required: true, match: /^[a-f\d]{64}$/ },
  rationaleVersion: { type: Number, enum: [1], required: true },
  createdAt: { type: Date, required: true }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  attempts: { type: Number, enum: [0, 1, 2], required: true }
}, { _id: false });
schema.pre('validate', function () {
  if (this.mode === 'AI' ? this.model !== MODEL || ![1, 2].includes(this.attempts) : this.model !== null || this.attempts !== 0) {
    this.invalidate('mode', 'AI and non-AI selection provenance must match the selected mode.');
  }
});
module.exports = schema;
