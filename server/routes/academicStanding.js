
const express = require('express');
const mongoose = require('mongoose');

const { recordAcademicStanding } = require('../services/academicStandingService');

const router = express.Router();

// Record a student's academic standing for a specific term.
router.post('/:studentId', async (req, res) => {
  try {
    const { studentId } = req.params;
    const { termId, standing } = req.body;

    if (
      !mongoose.isValidObjectId(studentId) ||
      !mongoose.isValidObjectId(termId)
    ) {
      return res.status(400).json({
        message: 'A valid student ID and term ID are required.'
      });
    }

    if (!standing) {
      return res.status(400).json({
        message: 'Academic standing is required.'
      });
    }

    const result = await recordAcademicStanding({
      studentId,
      termId,
      standing
    });

    return res.status(200).json({
      message: result.reason,
      warningEmailSent: result.warningEmailSent,
      record: result.record
    });
  } catch (error) {
    console.error('Academic standing error:', error);

    return res.status(400).json({
      message: error.message || 'Could not record academic standing.'
    });
  }
});

module.exports = router;
