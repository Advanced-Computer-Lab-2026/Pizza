const mongoose = require('mongoose');

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const MeetingSchema = new mongoose.Schema({
  day: { type: String, enum: days, required: true },
  startTime: { type: String, match: time, required: true },
  endTime: { type: String, match: time, required: true },
  room: { type: String, required: true },
  instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { _id: false });
MeetingSchema.pre('validate', function() {
  if (this.startTime >= this.endTime) this.invalidate('endTime', 'End time must follow start time');
});

function meetingsFor(slot) {
  return slot.meetings?.length ? Array.from(slot.meetings) : [slot];
}
function overlaps(a, b) {
  return a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
}
module.exports = { MeetingSchema, days, time, meetingsFor, overlaps };
