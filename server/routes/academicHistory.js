const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const { academicHistory } = require('../services/academicHistory');

const router = express.Router();

const findStudent = filter => StudentProfile.findOne(filter)
  .populate('user', 'fullName').populate('assignedAdvisor', 'fullName email');

// REQ 54: an Advising Student may view only their own academic history.
router.get('/me', async (req, res) => {
  if (req.user.role !== 'Student') return res.status(403).json({ message: 'Only advising students have a personal academic history.' });
  const student = await findStudent({ user: req.user._id });
  if (!student) return res.status(409).json({ message: 'Your student profile has not been configured. Please contact administration.' });
  if (student.studentType !== 'Advising') return res.status(403).json({ message: 'Only advising students may view an academic history.' });
  res.json(await academicHistory(student));
});

// REQ 54: Advisors and Coordinators may view any advising student's academic history.
router.get('/students/:id', async (req, res) => {
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'You may view only your own academic history.' });
  }
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Invalid advising student.' });
  const student = await findStudent({ _id: req.params.id, studentType: 'Advising' });
  if (!student) return res.status(404).json({ message: 'Advising student not found. Refresh the list and try again.' });
  res.json(await academicHistory(student));
});

module.exports = router;
