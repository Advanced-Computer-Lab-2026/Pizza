const mongoose = require('mongoose');

const AcademicTermSchema = new mongoose.Schema({
  year: { type: Number, required: true },
  schedulingRevision: { type: Number, default: 0, select: false },
  season: {
    type: String,
    enum: ['Winter', 'Spring', 'Summer'],
    required: true
  },
  termCode: { type: String, required: true, unique: true },
  termStart: { type: Date, required: true },
  termEnd: { type: Date, required: true },
  teachingStart: { type: Date, required: true },
  teachingEnd: { type: Date, required: true },
  advisingDeadline: { type: Date, required: true },
  swapDeadline: { type: Date, required: true },
  isCurrent: { type: Boolean, default: false }
}, { timestamps: true });

AcademicTermSchema.index({ year: 1, season: 1 }, { unique: true });

module.exports = mongoose.model('AcademicTerm', AcademicTermSchema);
