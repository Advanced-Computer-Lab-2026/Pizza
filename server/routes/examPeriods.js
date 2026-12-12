const express = require('express');
const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const ExamPeriod = require('../models/ExamPeriod');
const { FIELDS, configurationFields, validateExamPeriod } = require('../services/examPeriodConfiguration');
const { getPeriodCourses, saveExclusions, checkPeriodCourseCoverage } = require('../services/examCourseExemptions');

const router = express.Router();
const termFields = 'termCode year season';
const fail = (status, message, errors) => Object.assign(new Error(message), { status, errors });

function respondError(res, error) {
  if (error.code === 'TERM_NOT_FOUND') return res.status(404).json({ message: 'Academic term not found.' });
  if (error.status) return res.status(error.status).json({ message: error.message, errors: error.errors || [] });
  if (error.name === 'ValidationError') return res.status(400).json({
    message: 'Check the examination period configuration.',
    errors: Object.values(error.errors).map(item => ({ field: item.path, message: item.message }))
  });
  if (error.name === 'VersionError') return res.status(409).json({ message: 'This period was changed by another administrator. Refresh the periods and reopen it before saving.' });
  console.error('Examination period request failed:', error.name);
  return res.status(500).json({ message: 'The examination period request could not be completed. Please try again.' });
}

async function checkConfiguration(input) {
  const errors = validateExamPeriod(input);
  if (errors.length) throw fail(400, 'Check the examination period configuration.', errors);
  if (!await AcademicTerm.exists({ _id: input.term })) throw fail(404, 'The selected academic term no longer exists.');
}

// Authentication and Administrator authorization are applied at the mount point.
router.get('/', async (req, res) => {
  try {
    const filter = {};
    if (Object.keys(req.query).some(field => field !== 'term')) throw fail(400, 'Only the academic term filter is supported.');
    if (req.query.term !== undefined) {
      if (typeof req.query.term !== 'string' || !mongoose.isObjectIdOrHexString(req.query.term)) throw fail(400, 'Select a valid academic term.');
      filter.term = req.query.term;
    }
    const periods = await ExamPeriod.find(filter).populate('term', termFields).sort({ startDate: -1, createdAt: -1 });
    res.json({ periods });
  } catch (error) { respondError(res, error); }
});

router.post('/', async (req, res) => {
  try {
    const input = configurationFields(req.body);
    await checkConfiguration(input);
    const period = await ExamPeriod.create(input);
    await period.populate('term', termFields);
    res.status(201).json({ message: 'Examination period created.', period });
  } catch (error) { respondError(res, error); }
});

// REQ 130: exemptions are independent of period dates/slots and scoped to its term.
router.get('/:id/courses', async (req, res) => {
  try { res.json(await getPeriodCourses(req.params.id)); }
  catch (error) { respondError(res, error); }
});

router.put('/:id/exclusions', async (req, res) => {
  try { res.json(await saveExclusions(req.params.id, req.body)); }
  catch (error) { respondError(res, error); }
});

router.post('/:id/validate-course-coverage', async (req, res) => {
  try { res.json(await checkPeriodCourseCoverage(req.params.id, req.body)); }
  catch (error) { respondError(res, error); }
});

router.patch('/:id', async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw fail(400, 'Invalid examination period ID.');
    const updates = configurationFields(req.body, { partial: true });
    if (!Number.isInteger(req.body.expectedVersion) || req.body.expectedVersion < 0) {
      throw fail(400, 'Provide the saved period version before updating.');
    }
    const period = await ExamPeriod.findById(req.params.id);
    if (!period) throw fail(404, 'Examination period not found.');
    if (period.__v !== req.body.expectedVersion) {
      throw fail(409, 'This period was changed by another administrator. Refresh the periods and reopen it before saving.');
    }
    if (updates.term && updates.term.toLowerCase() !== String(period.term) && (period.examDraft || period.examPublished)) {
      throw fail(409, 'A period with saved timetable revisions cannot move to another academic term. Create a new period instead.');
    }
    if (typeof updates.term === 'string' && updates.term.toLowerCase() !== String(period.term) && period.excludedCourses?.length) {
      throw fail(409, 'Clear course exemptions before moving this examination period to another academic term.');
    }
    // Validate the merged configuration: a partial edit cannot bypass boundaries.
    const input = { ...Object.fromEntries(FIELDS.map(field => [field, period[field]])), term: String(period.term), ...updates };
    await checkConfiguration(input);
    period.set(updates);
    await period.save();
    await period.populate('term', termFields);
    res.json({ message: 'Examination period updated.', period });
  } catch (error) { respondError(res, error); }
});

router.delete('/:id', async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) throw fail(400, 'Invalid examination period ID.');
    const version = req.body?.expectedVersion;
    if (!Number.isInteger(version) || version < 0) throw fail(400, 'Provide the saved period version before deleting.');
    // Match the reviewed version atomically so a stale card cannot delete a
    // configuration another administrator has updated in the meantime.
    const period = await ExamPeriod.findOneAndDelete({ _id: req.params.id, __v: version, examPublished: null, examDraft: null });
    if (!period) {
      if (!await ExamPeriod.exists({ _id: req.params.id })) throw fail(404, 'Examination period not found.');
      throw fail(409, 'This period changed or has saved timetable revisions. Refresh the periods before deleting.');
    }
    res.json({ message: 'Examination period deleted.' });
  } catch (error) { respondError(res, error); }
});

module.exports = router;
