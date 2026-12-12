const mongoose = require('mongoose');
const candidateSchema = require('./ExamSchedule').schema;
const entries = candidateSchema.path('entries').schema.clone();
entries.path('duration', { type: Number, required: true, min: 1, max: 1439, validate: Number.isSafeInteger });
const ref = name => ({ type: mongoose.Schema.Types.ObjectId, ref: name, required: true });

// Selected review drafts and immutable publication snapshots are separate records.
// Generated candidates retain their original entries and AI provenance.
const schema = new mongoose.Schema({
  period: ref('ExamPeriod'), term: ref('AcademicTerm'), revision: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['Draft', 'Published'], required: true },
  examType: { type: String, enum: ['Midterm', 'Final'], default: undefined },
  publicationRevision: { type: Number, default: 0, min: 0 },
  basedOnPublicationRevision: { type: Number, required: true, min: 0 },
  sourceCandidate: ref('ExamSchedule'), sourceGeneration: { type: Number, required: true },
  label: { type: String, required: true },
  priorities: { type: mongoose.Schema.Types.Mixed, required: true },
  // Historical metadata from revisions saved before the recommendation feature was retired.
  selection: { type: mongoose.Schema.Types.Mixed, select: false },
  entries: { type: [entries], default: [] },
  validation: { type: mongoose.Schema.Types.Mixed, required: true },
  registrationFingerprints: { type: mongoose.Schema.Types.Mixed, default: {} },
  registrationAudience: { type: [String], default: undefined },
  configurationFingerprint: { type: String, required: true },
  createdBy: ref('User'), updatedBy: ref('User'),
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  publishedAt: { type: Date, default: null }
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ period: 1, revision: 1, status: 1 }, { unique: true });
schema.index({ period: 1, publicationRevision: 1 }, { unique: true, partialFilterExpression: { status: 'Published' } });
schema.index({ term: 1, status: 1 });
schema.pre('save', function () {
  if (!this.isNew && this.status === 'Published') throw new Error('Published examination snapshots cannot be edited. Create a draft revision.');
});
module.exports = mongoose.model('ExamScheduleRevision', schema);
