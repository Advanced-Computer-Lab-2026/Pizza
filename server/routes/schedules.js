const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const { resolveCalendar, studentCanView } = require('../services/scheduleView');
const registeredCourses = require('../services/registeredCourses');
const router = express.Router();

async function view(req, res) {
  res.set('Cache-Control', 'no-store');
  const self = req.params.id === undefined;
  if (self && req.user.role !== 'Student') return res.status(403).json({ message: 'Only students have a personal schedule.' });
  if (!self && !['Advisor', 'Coordinator', 'Administrator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'You may view only your own schedule.' });
  }
  const identifier = req.params.id;
  if (!self && !mongoose.isObjectIdOrHexString(identifier) && !/^\d{2}-\d{5}$/.test(identifier)) {
    return res.status(400).json({ message: 'Enter a valid student ID (for example, 64-12345).' });
  }
  const filter = self ? { user: req.user._id } : mongoose.isObjectIdOrHexString(identifier)
    ? { _id: identifier } : { studentId: identifier };
  if (req.user.role === 'Advisor') filter.studentType = 'Advising';
  const student = await StudentProfile.findOne(filter).populate('user', 'fullName');
  if (!student) return res.status(404).json({ message: 'Student not found.' });
  const term = await AcademicTerm.findOne({ isCurrent: true }).sort({ termStart: -1 });
  const summary = { student: { studentId: student.studentId, fullName: student.user?.fullName,
    studentType: student.studentType }, term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null };
  if (!term) return res.json({ ...summary, schedule: null, message: 'No current academic term has been configured.' });
  const schedule = await Schedule.findOne({ student: student._id, term: term._id })
    .populate('courses.course', 'courseCode title credits')
    .populate('courses.offering', 'course term isPublished slots')
    .populate('reviewValidation.validatedBy', 'role');
  const unavailable = () => res.json({ ...summary, schedule: null,
    message: self ? 'Your schedule is not available yet. It will appear once it is ready for you to view.' : 'No schedule has been created for this student in the current term.' });
  if (!schedule) return unavailable();
  const calendar = resolveCalendar(schedule);
  if (self && !studentCanView(student, schedule, calendar)) return unavailable();
  res.json({ ...summary, schedule: { status: schedule.status, version: schedule.version,
    groupNumber: schedule.groupNumber, isFinal: schedule.status === 'Processed',
    updatedAt: schedule.updatedAt, registeredCourses: registeredCourses(schedule), ...calendar } });
}

router.get('/me', view);
router.get('/students/:id', view);
module.exports = router;
