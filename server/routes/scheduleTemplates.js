const express = require('express');
const mongoose = require('mongoose');
const { createScheduleTemplate } = require('../services/scheduleTemplateCreation');
const { updateScheduleTemplate } = require('../services/scheduleTemplateUpdates');
const { assignStudentToScheduleGroup } = require('../services/studentScheduleAssignment');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const ScheduleTemplate = require('../models/ScheduleTemplate');

const router = express.Router();

function validId(value) {
  return mongoose.isObjectIdOrHexString(value);
}

router.get('/terms', async (req, res) => {
  const terms = await AcademicTerm.find()
    .sort({ termStart: -1 })
    .select('year season termCode termStart termEnd');

  res.json({ terms });
});

router.get('/', async (req, res) => {
  try {
    if (!validId(req.query.term)) {
      return res.status(400).json({ message: 'Select a valid academic term.' });
    }

    const term = await AcademicTerm.findById(req.query.term).select('_id');
    if (!term) {
      return res.status(404).json({ message: 'Academic term not found.' });
    }

    const templates = await ScheduleTemplate.find({
      term: term._id
    })
      .populate([
        { path: 'courses.course', select: 'courseCode title credits courseType' },
        { path: 'courses.offering', select: 'course term slots' }
      ])
      .sort({ major: 1, semester: 1, groupNumber: 1, _id: 1 });

    res.json({ templates });
  } catch (error) {
    res.status(error.status || 400).json({
      message: error.message || 'Unable to load standard schedule templates.'
    });
  }
});

router.get('/published-offerings', async (req, res) => {
  if (!validId(req.query.term)) {
    return res.status(400).json({ message: 'Select a valid academic term.' });
  }

  const term = await AcademicTerm.findById(req.query.term).select('_id');
  if (!term) {
    return res.status(404).json({ message: 'Academic term not found.' });
  }

  const offerings = await CourseOffering.find({
    term: term._id,
    isPublished: true
  })
    .populate([
      {
        path: 'course',
        select: 'courseCode title credits courseType faculty major recommendedSemester offeringSeason components'
      },
      {
        path: 'term',
        select: 'year season termCode'
      },
      {
        path: 'slots.instructor',
        select: 'fullName email'
      },
      {
        path: 'slots.meetings.instructor',
        select: 'fullName email'
      }
    ])
    .sort({ createdAt: -1, _id: 1 });

  res.json({ offerings });
});

router.patch('/:id', async (req, res) => {
  try {
    const template = await updateScheduleTemplate({
      templateId: req.params.id,
      body: req.body,
      userId: req.user._id
    });

    res.json({
      template,
      message: 'Standard schedule template updated successfully.'
    });
  } catch (error) {
    const status = error.status || 400;
    res.status(status).json({
      message: error.message || 'Unable to update standard schedule template.'
    });
  }
});


router.post('/assign-student', async (req, res) => {
  try {
    const schedule = await assignStudentToScheduleGroup({
      studentId: req.body.studentId,
      termId: req.body.term,
      groupNumber: req.body.groupNumber,
      userId: req.user._id,
      body: req.body
    });

    res.status(200).json({
      schedule,
      message: 'Student assigned to standard schedule group successfully.'
    });
  } catch (error) {
    const status = error.status || 400;
    res.status(status).json({
      message: error.message || 'Unable to assign student to standard schedule group.'
    });
  }
});


router.post('/', async (req, res) => {
  try {
    const template = await createScheduleTemplate({
      body: req.body,
      userId: req.user._id
    });

    res.status(201).json({
      template,
      message: 'Standard schedule template created successfully.'
    });
  } catch (error) {
    const status = error.status || 400;
    res.status(status).json({
      message: error.message || 'Unable to create standard schedule template.'
    });
  }
});
module.exports = router;
