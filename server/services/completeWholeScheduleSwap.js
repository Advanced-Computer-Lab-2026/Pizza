
const mongoose = require('mongoose');

const Schedule = require('../models/Schedule');
const { WholeSwapRequest } = require('../models/Request');
const { eligibleOpenRequest } = require('./scheduleSwapOpenRequests');

const slotFields = [
  'lectureSlotId',
  'tutorialSlotId',
  'labSlotId'
];

function exchangeAssignments(first, second) {
  const firstGroup = first.groupNumber;
  const secondGroup = second.groupNumber;

  // Match by course code, not array position.
  const secondCourses = new Map(
    second.courses.map(entry => [
      entry.course.courseCode.trim().toUpperCase(),
      entry
    ])
  );

  const firstCourses = new Map(
    first.courses.map(entry => [
      entry.course.courseCode.trim().toUpperCase(),
      entry
    ])
  );

  const firstUpdates = first.courses.map(entry => {
    const code = entry.course.courseCode.trim().toUpperCase();
    const matching = secondCourses.get(code);

    if (!matching) throw new Error('Course mismatch');

    return Object.fromEntries(
      slotFields.map(field => [field, matching[field] ?? null])
    );
  });

  const secondUpdates = second.courses.map(entry => {
    const code = entry.course.courseCode.trim().toUpperCase();
    const matching = firstCourses.get(code);

    if (!matching) throw new Error('Course mismatch');

    return Object.fromEntries(
      slotFields.map(field => [field, matching[field] ?? null])
    );
  });

  first.courses.forEach((entry, index) => {
    Object.assign(entry, firstUpdates[index]);
  });

  second.courses.forEach((entry, index) => {
    Object.assign(entry, secondUpdates[index]);
  });

  first.groupNumber = secondGroup;
  second.groupNumber = firstGroup;
}

module.exports = { exchangeAssignments };
