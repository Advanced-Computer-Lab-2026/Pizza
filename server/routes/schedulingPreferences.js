const express = require('express');
const mongoose = require('mongoose');

const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const SchedulingPreference = require('../models/SchedulingPreference');
const { getCurrentTerm } = require('../utils/currentTerm');

const router = express.Router();

const preferenceTypes = [
  'PreferredDay',
  'AvoidedDay',
  'PreferredTimeRange',
  'AvoidedTimeRange',
  'PreferredGroup',
  'DesiredDayOff'
];

const dayPreferenceTypes = new Set([
  'PreferredDay',
  'AvoidedDay',
  'DesiredDayOff'
]);

const timePreferenceTypes = new Set([
  'PreferredTimeRange',
  'AvoidedTimeRange'
]);

function isValidTime(value) {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value) &&
    Number(value.slice(0, 2)) >= 0 &&
    Number(value.slice(0, 2)) <= 23 &&
    Number(value.slice(3, 5)) >= 0 &&
    Number(value.slice(3, 5)) <= 59;
}

function validatePreferences(preferences) {
  if (!Array.isArray(preferences)) {
    return 'preferences must be an array.';
  }

  for (const [index, preference] of preferences.entries()) {
    if (!preference || typeof preference !== 'object' || Array.isArray(preference)) {
      return `Preference ${index + 1} must be an object.`;
    }

    const { type, day, startTime, endTime, groupNumber, priority } = preference;

    if (!preferenceTypes.includes(type)) {
      return `Preference ${index + 1} has an invalid type.`;
    }

    if (dayPreferenceTypes.has(type)) {
      if (typeof day !== 'string' || !day.trim()) {
        return `Preference ${index + 1} requires a day.`;
      }
    }

    if (timePreferenceTypes.has(type)) {
      if (!isValidTime(startTime) || !isValidTime(endTime)) {
        return `Preference ${index + 1} requires valid startTime and endTime values in HH:MM format.`;
      }

      const startMinutes =
        Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3, 5));

      const endMinutes =
        Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3, 5));

      if (endMinutes <= startMinutes) {
        return `Preference ${index + 1} must have an endTime after startTime.`;
      }
    }

    if (type === 'PreferredGroup') {
      if (!Number.isInteger(groupNumber) || groupNumber <= 0) {
        return `Preference ${index + 1} requires a positive groupNumber.`;
      }
    }

    if (priority !== undefined &&
        (!Number.isInteger(priority) || priority <= 0)) {
      return `Preference ${index + 1} priority must be a positive integer.`;
    }
  }

  return null;
}

function hasOnlySupportedFields(body) {
  return Object.keys(body).every(
    key => key === 'preferences' || key === 'note'
  );
}

// GET current preferences
router.get('/', async (req, res) => {
  try {
    const student = await StudentProfile.findOne({
      user: req.user._id,
      studentType: 'Advising'
    });

    if (!student) {
      return res.status(403).json({
        message: 'Only advising students can manage scheduling preferences.'
      });
    }

    const term = await getCurrentTerm();

    if (!term) {
      return res.status(409).json({
        message: 'No current academic term has been configured.'
      });
    }

    const preference = await SchedulingPreference.findOne({
      student: student._id,
      term: term._id
    }).lean();

    return res.json({
      term: {
        id: String(term._id),
        termCode: term.termCode,
        year: term.year,
        season: term.season,
        advisingDeadline: term.advisingDeadline
      },
      schedulingPreferences: preference || {
        student: student._id,
        term: term._id,
        preferences: [],
        note: ''
      }
    });
  } catch (error) {
    console.error('Get scheduling preferences failed:', error);
    return res.status(500).json({
      message: 'Failed to retrieve scheduling preferences.'
    });
  }
});

// POST/PUT through one idempotent endpoint
router.put('/', async (req, res) => {
  try {
    if (!hasOnlySupportedFields(req.body || {})) {
      return res.status(400).json({
        message: 'Unsupported fields were provided.'
      });
    }

    const { preferences, note } = req.body || {};

    const validationError = validatePreferences(preferences);
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    if (note !== undefined && typeof note !== 'string') {
      return res.status(400).json({
        message: 'note must be a string.'
      });
    }

    const student = await StudentProfile.findOne({
      user: req.user._id,
      studentType: 'Advising'
    });

    if (!student) {
      return res.status(403).json({
        message: 'Only advising students can manage scheduling preferences.'
      });
    }

    const term = await getCurrentTerm();

    if (!term) {
      return res.status(409).json({
        message: 'No current academic term has been configured.'
      });
    }

    const now = new Date();

    if (now >= new Date(term.advisingDeadline)) {
      return res.status(409).json({
        message: 'The advising deadline has passed. Scheduling preferences can no longer be submitted or updated.'
      });
    }

    const schedulingPreference =
      await SchedulingPreference.findOneAndUpdate(
        {
          student: student._id,
          term: term._id
        },
        {
          $set: {
            preferences,
            note: note ?? '',
            lastUpdatedAt: now
          }
        },
        {
          new: true,
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true
        }
      );

    return res.status(200).json({
      message: 'Scheduling preferences saved successfully.',
      schedulingPreferences: schedulingPreference
    });
  } catch (error) {
    console.error('Save scheduling preferences failed:', error);

    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({
        message: error.message
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        message: 'Scheduling preferences already exist for this student and term.'
      });
    }

    return res.status(500).json({
      message: 'Failed to save scheduling preferences.'
    });
  }
});

module.exports = router;