const mongoose = require('mongoose');
const { MeetingSchema, meetingsFor, overlaps, time } = require('./shared/meetings');

function needsLegacyMeeting() { return !this.meetings?.length; }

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
    required: needsLegacyMeeting
  },
  startTime: { type: String, match: time, required: needsLegacyMeeting },
  endTime: { type: String, match: time, required: needsLegacyMeeting },
  room: { type: String, required: needsLegacyMeeting },
  // One slot is an enrollment group. Its meetings share ONE seat count.
  meetings: { type: [MeetingSchema], default: undefined },
  maxCapacity: { type: Number, required: true, min: 0, validate: Number.isInteger },
  assignedCount: { type: Number, default: 0, min: 0, validate: Number.isInteger },
  instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
});

SlotSchema.pre('validate', function() {
  if (this.assignedCount > this.maxCapacity) this.invalidate('assignedCount', 'Assigned count exceeds capacity');
  const meetings = meetingsFor(this);
  for (let i = 0; i < meetings.length; i++) {
    if (meetings[i].startTime >= meetings[i].endTime) this.invalidate('meetings', 'End time must follow start time');
    for (let j = i + 1; j < meetings.length; j++) {
      if (overlaps(meetings[i], meetings[j])) this.invalidate('meetings', 'Group meetings overlap');
    }
  }
});
SlotSchema.virtual('remainingCapacity').get(function() { return this.maxCapacity - this.assignedCount; });
SlotSchema.set('toJSON', { virtuals: true });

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
}, { timestamps: true, optimisticConcurrency: true });

CourseOfferingSchema.index({ course: 1, term: 1 }, { unique: true });
CourseOfferingSchema.index({ 'slots.slotId': 1 });

CourseOfferingSchema.pre('validate', function() {
  const ids = this.slots.map(slot => slot.slotId);
  if (new Set(ids).size !== ids.length) this.invalidate('slots', 'Slot IDs must be unique within an offering');
});

CourseOfferingSchema.virtual('totalRemainingCapacity').get(function() {
  return this.slots.reduce((acc, slot) => acc + (slot.maxCapacity - slot.assignedCount), 0);
});

module.exports = mongoose.model('CourseOffering', CourseOfferingSchema);
