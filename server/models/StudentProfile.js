const mongoose = require('mongoose');

const StudentProfileSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  studentId: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    match: [/^\d{2}-\d{5}$/, 'Student ID must be in XX-XXXXX format']
  },
  studentType: {
    type: String,
    enum: ['Normal', 'Advising'],
    required: true
  },
  faculty: { type: String, required: true },
  major: { type: String, required: true },
  currentSemester: { type: Number, required: true },
  academicStanding: { type: String },
  assignedAdvisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  advisingReasons: [{
    type: String,
    enum: ['Probation', 'MultipleFailures', 'UnattendedCourses', 'UndeclaredMajor', 'Transfer']
  }],
  workflowStatus: { type: String },
  lastUpdate: { type: Date, default: Date.now }
}, { timestamps: true });

StudentProfileSchema.index({ studentId: 1 });
StudentProfileSchema.index({ major: 1, currentSemester: 1 });

module.exports = mongoose.model('StudentProfile', StudentProfileSchema);
