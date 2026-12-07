const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');

const ACTION_STATUSES = ['Pending', 'InProgress', 'Completed', 'Closed'];
const HistorySchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  actorRole: { type: String, enum: ['Student', 'Advisor'], required: true },
  event: { type: String, enum: ['Created', 'Updated', 'Closed'], required: true },
  status: { type: String, enum: ACTION_STATUSES, required: true },
  note: { type: String, maxlength: 2000, default: '' },
  at: { type: Date, required: true, default: Date.now }
}, { _id: false });

const ConsultationActionSchema = new mongoose.Schema({
  appointment: { type: mongoose.Schema.Types.ObjectId, ref: 'Appointment', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'StudentProfile', required: true },
  advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  ownerRole: { type: String, enum: ['Student', 'Advisor'], required: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, default: '', trim: true, maxlength: 2000 },
  // A calendar date, interpreted as due by the end of that Cairo day.
  dueDate: { type: String, required: true, validate: value => {
    try { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Temporal.PlainDate.from(value).toString() === value; }
    catch { return false; }
  } },
  status: { type: String, enum: ACTION_STATUSES, required: true, default: 'Pending' },
  progressNote: { type: String, default: '', maxlength: 2000 },
  version: { type: Number, required: true, default: 1, min: 1 },
  closedAt: Date,
  closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  history: { type: [HistorySchema], default: [] }
}, { timestamps: true });

ConsultationActionSchema.index({ appointment: 1, dueDate: 1, _id: 1 });
ConsultationActionSchema.index({ owner: 1, status: 1, dueDate: 1 });

module.exports = mongoose.model('ConsultationAction', ConsultationActionSchema);
