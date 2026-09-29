const mongoose = require('mongoose');

const ProgramCurriculumSchema = new mongoose.Schema({
  major: { type: String, required: true },
  semester: { type: Number, required: true },
  requirementType: {
    type: String,
    enum: ['Mandatory', 'Elective', 'Special'],
    required: true
  },
  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course'
  },
  electiveGroup: String, // For "Choose 1 of 3" scenarios
  isMandatory: { type: Boolean, default: true },
  credits: Number
}, { timestamps: true });

ProgramCurriculumSchema.index({ major: 1, semester: 1 });
ProgramCurriculumSchema.index({ course: 1 });

module.exports = mongoose.model('ProgramCurriculum', ProgramCurriculumSchema);
