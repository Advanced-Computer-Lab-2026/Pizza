const express = require('express');
const mongoose = require('mongoose');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const { OfferingError, createOffering } = require('../services/courseOfferings');
const { updateOffering } = require('../services/courseOfferingUpdates');
const { deleteOffering } = require('../services/courseOfferingDeletes');
const { updatePublication } = require('../services/courseOfferingPublication');
const { previewDuplication, duplicateOfferings } = require('../services/courseOfferingDuplication');

const router = express.Router();

// Explicit projections keep staff account credentials out of all offering views.
const offeringDetails = [
  { path: 'course', select: 'courseCode title credits description courseType faculty major recommendedSemester offeringSeason components' },
  { path: 'term', select: 'year season termCode' },
  { path: 'instructors', select: 'fullName email' },
  { path: 'slots.instructor', select: 'fullName email' },
  { path: 'slots.meetings.instructor', select: 'fullName email' }
];

function validId(value) {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
}

// These choices support requirement 22's creation form.
router.get('/options', async (req, res) => {
  const [courses, terms, instructors] = await Promise.all([
    Course.find().select('courseCode title components recommendedSemester').sort({ courseCode: 1 }),
    AcademicTerm.find().sort({ year: -1, season: 1 }),
    User.find({ role: { $ne: 'Student' }, accountStatus: 'Active', email: /@guc\.edu\.eg$/ })
      .select('fullName email').sort({ fullName: 1 })
  ]);
  res.json({ courses, terms, instructors });
});

async function syncOfferingSlotCounts(termId, offerings) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const Schedule = mongoose.model('Schedule');
    const schedules = await Schedule.find({ term: termId }).lean();
    const slotCounts = new Map();
    for (const schedule of schedules) {
      for (const course of schedule.courses || []) {
        for (const field of ['lectureSlotId', 'tutorialSlotId', 'labSlotId']) {
          const slotId = course[field];
          if (slotId) {
            slotCounts.set(slotId, (slotCounts.get(slotId) || 0) + 1);
          }
        }
      }
    }

    const offeringList = Array.isArray(offerings) ? offerings : [offerings].filter(Boolean);
    for (const offering of offeringList) {
      let modified = false;
      for (const slot of offering.slots || []) {
        const actualCount = slotCounts.get(slot.slotId) || 0;
        if (slot.assignedCount !== actualCount) {
          slot.assignedCount = actualCount;
          modified = true;
        }
      }
      if (modified && offering._id) {
        CourseOffering.updateOne(
          { _id: offering._id },
          { $set: { slots: offering.slots } }
        ).catch(() => {});
      }
    }
  } catch {
    // If Schedule model is unavailable or in mock tests, fallback to stored counts
  }
}

// REQ 23: administrators can inspect both drafts and published offerings.
router.get('/', async (req, res) => {
  if (!validId(req.query.term)) return res.status(400).json({ message: 'Select a valid academic term.' });
  const term = req.query.term;
  if (!await AcademicTerm.exists({ _id: term })) return res.status(404).json({ message: 'Academic term not found.' });
  // Keep Mongoose documents: their slot virtuals calculate remaining capacity.
  const offerings = await CourseOffering.find({ term })
    .populate(offeringDetails).sort({ createdAt: -1, _id: 1 });
  await syncOfferingSlotCounts(term, offerings);
  res.json({ offerings });
});

// REQ 24: preview and copy a previous term; the router is Administrator-only.
router.post('/duplicate/preview', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ...await previewDuplication(req.body), message: 'Duplication preview ready. No drafts have been created.' });
});

router.post('/duplicate', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(201).json(await duplicateOfferings(req.body));
});

router.get('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });
  if (req.query.term !== undefined && !validId(req.query.term)) {
    return res.status(400).json({ message: 'Select a valid academic term.' });
  }
  const filter = { _id: req.params.id, ...(req.query.term ? { term: req.query.term } : {}) };
  const offering = await CourseOffering.findOne(filter).populate(offeringDetails);
  if (!offering) return res.status(404).json({ message: 'Course offering not found in the selected term.' });
  await syncOfferingSlotCounts(offering.term?._id || offering.term, offering);
  res.json({ offering });
});

router.post('/', async (req, res) => {
  try {
    const offering = await createOffering(req.body);
    res.status(201).json({ offering, message: 'Course offering created as an unpublished draft.' });
  } catch (error) {
    if (error instanceof OfferingError) return res.status(error.status).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: 'This course already has an offering in the selected term.' });
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: Object.values(error.errors).map(issue => issue.message).join(' ') });
    }
    throw error;
  }
});

// REQ 25: both metadata and single-slot edits share the same atomic validations.
router.patch('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });
  const offering = await updateOffering({ offeringId: req.params.id, body: req.body });
  await offering.populate(offeringDetails);
  res.json({ offering, message: 'Course offering updated successfully.' });
});

router.patch('/:id/slots/:slotId', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });
  const offering = await updateOffering({ offeringId: req.params.id, slotId: req.params.slotId, body: req.body });
  await offering.populate(offeringDetails);
  res.json({ offering, message: 'Slot updated successfully.' });
});

// REQ 27: administrators can publish or unpublish a course offering.
router.patch('/:id/publication', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });

  if (
    !req.body ||
    typeof req.body !== 'object' ||
    Array.isArray(req.body) ||
    Object.keys(req.body).some(key => !['isPublished', 'expectedVersion'].includes(key))
  ) {
    return res.status(400).json({
      message: 'A publication state and expected version are required.'
    });
  }
  const offering = await updatePublication({
    offeringId: req.params.id,
    isPublished: req.body?.isPublished,
    expectedVersion: req.body?.expectedVersion
  });
  await offering.populate(offeringDetails);
  res.json({
    offering,
    message: offering.isPublished
      ? 'Course offering published successfully.'
      : 'Course offering unpublished successfully.'
  });
});

// REQ 26: authorization is applied to this router by app.js.
router.delete('/:id', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });
  await deleteOffering({ offeringId: req.params.id, body: req.body });
  res.json({ message: 'Course offering deleted successfully.' });
});

router.delete('/:id/slots/:slotId', async (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ message: 'Invalid course offering ID.' });
  const offering = await deleteOffering({ offeringId: req.params.id, slotId: req.params.slotId, body: req.body });
  await offering.populate(offeringDetails);
  res.json({ offering, message: 'Slot deleted successfully.' });
});

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof OfferingError) return res.status(error.status).json({ message: error.message });
  if (error.code === 'TERM_NOT_FOUND') return res.status(404).json({ message: error.message });
  if (error.code === 11000) return res.status(409).json({ message: 'This course already has an offering in the selected term.' });
  if (error.name === 'VersionError') return res.status(409).json({ message: 'This offering changed. Reload it before saving your edits.' });
  if (error.name === 'ValidationError') return res.status(400).json({ message: Object.values(error.errors).map(issue => issue.message).join(' ') });
  if (error.name === 'CastError') return res.status(400).json({ message: 'An offering field contains an invalid ID or value.' });
  if (error.code === 20 && /transaction|replica/i.test(error.message)) return res.status(503).json({ message: 'Scheduling changes require MongoDB running as a replica set or on Atlas.' });
  next(error);
});

module.exports = router;
