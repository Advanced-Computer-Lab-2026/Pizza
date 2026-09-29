const mongoose = require('mongoose');

const ScheduleTemplateSchema = new mongoose.Schema({
  term: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicTerm',
    required: true
  },
  major: { type: String, required: true },
  semester: { type: Number, required: true },
  groupNumber: { type: Number, required: true },
  courses: [{
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
    // Each slot identifies a group, including all of that group's weekly meetings.
    lectureSlotId: String,
    tutorialSlotId: String,
    labSlotId: String
  }],
  status: {
    type: String,
    enum: ['Draft', 'Published'],
    default: 'Draft'
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

ScheduleTemplateSchema.index({ term: 1, major: 1, semester: 1, groupNumber: 1 }, { unique: true });

module.exports = mongoose.model('ScheduleTemplate', ScheduleTemplateSchema);
