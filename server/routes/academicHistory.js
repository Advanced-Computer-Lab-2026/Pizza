const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const { academicHistory, transcriptYears, transcript } = require('../services/academicHistory');
const transcriptPdf = require('../services/transcriptPdf');

const router = express.Router();

const findStudent = filter => StudentProfile.findOne(filter)
  .populate('user', 'fullName').populate('assignedAdvisor', 'fullName email');

// REQ 54/55: an Advising Student may view only their own academic history and transcript (/me);
// Advisors and Coordinators may view any advising student's (/students/:id).
async function selectedStudent(req, res, record) {
  if (req.params.id === undefined) {
    if (req.user.role !== 'Student') return void res.status(403).json({ message: `Only advising students have a personal ${record}.` });
    const student = await findStudent({ user: req.user._id });
    if (!student) return void res.status(409).json({ message: 'Your student profile has not been configured. Please contact administration.' });
    if (student.studentType !== 'Advising') return void res.status(403).json({ message: `Only advising students may view an ${record}.` });
    return student;
  }
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return void res.status(403).json({ message: `You may view only your own ${record}.` });
  }
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return void res.status(400).json({ message: 'Invalid advising student.' });
  const student = await findStudent({ _id: req.params.id, studentType: 'Advising' });
  if (!student) return void res.status(404).json({ message: 'Advising student not found. Refresh the list and try again.' });
  return student;
}

// REQ 54: completed courses with grades, current courses and remaining courses.
router.get(['/me', '/students/:id'], async (req, res) => {
  const student = await selectedStudent(req, res, 'academic history');
  if (student) res.json(await academicHistory(student));
});

// REQ 55: the academic years the student attended, newest first, for the year selector.
router.get(['/me/transcripts', '/students/:id/transcripts'], async (req, res) => {
  const student = await selectedStudent(req, res, 'academic transcript');
  if (student) res.json(await transcriptYears(student));
});

// REQ 55/56: the selected student's transcript for one attended academic year, or null after responding.
async function selectedTranscript(req, res) {
  const student = await selectedStudent(req, res, 'academic transcript');
  if (!student) return null;
  if (!/^\d{4}$/.test(req.params.year)) return void res.status(400).json({ message: 'Choose a valid academic year (for example, 2025).' });
  const result = await transcript(student, Number(req.params.year));
  if (!result) return void res.status(404).json({ message: `No transcript exists for academic year ${req.params.year}. Choose one of the attended academic years.` });
  return result;
}

// REQ 55: the transcript of one attended academic year.
router.get(['/me/transcripts/:year', '/students/:id/transcripts/:year'], async (req, res) => {
  const result = await selectedTranscript(req, res);
  if (result) res.json(result);
});

// REQ 56: the displayed transcript (the same REQ 55 data for the selected year) as a PDF download.
// An Advising Student may download only their own transcript.
router.get(['/me/transcripts/:year/pdf', '/students/:id/transcripts/:year/pdf'], async (req, res) => {
  const result = await selectedTranscript(req, res);
  if (!result) return;
  let pdf;
  try {
    pdf = await transcriptPdf.renderTranscriptPdf(result);
  } catch (error) {
    console.error('Transcript PDF generation failed:', error.name);
    return res.status(500).json({ message: 'The transcript PDF could not be generated. Please try again.' });
  }
  res.set({ 'Content-Type': 'application/pdf', 'Content-Length': String(pdf.length),
    'Content-Disposition': `attachment; filename="${transcriptPdf.transcriptFilename(result)}"` });
  res.send(pdf);
});

module.exports = router;
