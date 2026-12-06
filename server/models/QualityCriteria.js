const mongoose = require('mongoose');

const values = () => ({
  preferenceSatisfaction: { type: Number, min: 0 },
  idleGaps: { type: Number, min: 0 },
  dailyWorkloadBalance: { type: Number, min: 0 },
  campusDays: { type: Number, min: 0 },
  compactness: { type: Number, min: 0 }
});

const snapshot = new mongoose.Schema({
  version: { type: Number, required: true, min: 1 },
  weights: { type: new mongoose.Schema(values(), { _id: false }), required: true },
  targets: { type: new mongoose.Schema(values(), { _id: false }), required: true },
  threshold: { type: Number, required: true, min: 0, max: 100 },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  publishedAt: { type: Date, required: true }
}, { _id: false });

const schema = new mongoose.Schema({
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true, unique: true },
  version: { type: Number, required: true, min: 1 },
  // Published snapshots are appended only; editing in the UI prepares the next version.
  versions: { type: [snapshot], required: true }
}, { timestamps: true });

module.exports = mongoose.model('QualityCriteria', schema);
