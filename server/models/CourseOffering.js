const mongoose = require('mongoose');

const SlotSchema = new mongoose.Schema({
  slotId: { type: String, required: true },
  type: {
    type: String,
    enum: ['Lecture', 'Tutorial', 'Lab'],
    required: true
  },
  groupNumber: { type: Number, required: true },
  day: {
    type: String,
    enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    required: true
  },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  room: { type: String, required: true },
  maxCapacity: { type: Number, required: true },
  assignedCount: { type: Number, default: 0 },
  instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
});

const CourseOfferingSchema = new mongoose.Schema({
  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true
  },
  term: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AcademicTerm',
    required: true
  },
  section: { type: String, required: true },
  isPublished: { type: Boolean, default: false },
  instructors: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }],
  eligibleGroups: [{
    major: String,
    semester: Number
  }],
  slots: [SlotSchema]
}, { timestamps: true });

CourseOfferingSchema.index({ course: 1, term: 1 }, { unique: true });
CourseOfferingSchema.index({ 'slots.slotId': 1 });

CourseOfferingSchema.virtual('totalRemainingCapacity').get(function() {
  return this.slots.reduce((acc, slot) => acc + (slot.maxCapacity - slot.assignedCount), 0);
});

module.exports = mongoose.model('CourseOffering', CourseOfferingSchema);
