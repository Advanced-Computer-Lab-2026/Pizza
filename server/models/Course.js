const mongoose = require('mongoose');

const CourseSchema = new mongoose.Schema({
  courseCode: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  description: String,
  credits: { type: Number, required: true },
  courseType: {
    type: String,
    enum: ['Core', 'Elective', 'Huma'],
    required: true
  },
  faculty: String,
  major: String,
  recommendedSemester: Number,
  offeringSeason: {
    type: String,
    enum: ['Winter', 'Spring', 'Summer']
  },
  prerequisites: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course'
  }],
  restrictedWith: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Course' }],
  components: {
    lectureHours: { type: Number, default: 0 },
    tutorialHours: { type: Number, default: 0 },
    labHours: { type: Number, default: 0 }
  }
}, { timestamps: true });

CourseSchema.index({ courseCode: 1 });
CourseSchema.index({ title: 'text' });

module.exports = mongoose.model('Course', CourseSchema);
