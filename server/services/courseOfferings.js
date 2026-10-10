const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const { days, time } = require('../models/shared/meetings');

class OfferingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function objectId(value, label) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) {
    throw new OfferingError(`${label} must be a valid ID.`);
  }
  return value.toLowerCase();
}

function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new OfferingError(`${label} is required.`);
  return value.trim();
}

function integer(value, minimum, label) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new OfferingError(`${label} must be a whole number of at least ${minimum}.`);
  }
  return value;
}

// Allowlist input fields. Enrollment counts, slot IDs and publication are system-owned.
function offeringInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new OfferingError('Enter offering details.');
  const course = objectId(body.course, 'Course');
  const term = objectId(body.term, 'Academic term');
  if (!Array.isArray(body.instructors) || !body.instructors.length) {
    throw new OfferingError('Select at least one instructor.');
  }
  const instructors = [...new Set(body.instructors.map(id => objectId(id, 'Instructor')))];
  if (!Array.isArray(body.eligibleGroups) || !body.eligibleGroups.length) {
    throw new OfferingError('Add at least one eligible major and semester group.');
  }
  const eligibleGroups = body.eligibleGroups.map((group, index) => ({
    major: text(group?.major, `Eligible group ${index + 1} major`),
    semester: integer(group?.semester, 1, `Eligible group ${index + 1} semester`)
  }));
  const groupKeys = eligibleGroups.map(group => `${group.major.toLowerCase()}:${group.semester}`);
  if (new Set(groupKeys).size !== groupKeys.length) throw new OfferingError('Eligible major and semester groups must be unique.');
  if (!Array.isArray(body.slots) || !body.slots.length) throw new OfferingError('Add at least one lecture, tutorial or lab group.');
  const slotKeys = new Set();
  const slots = body.slots.map((slot, index) => {
    const label = `Slot ${index + 1}`;
    if (!slot || !['Lecture', 'Tutorial', 'Lab'].includes(slot.type)) {
      throw new OfferingError(`${label} type must be Lecture, Tutorial or Lab.`);
    }
    const groupNumber = integer(slot.groupNumber, 1, `${label} group number`);
    const key = `${slot.type}:${groupNumber}`;
    if (slotKeys.has(key)) throw new OfferingError(`Use multiple meetings for ${slot.type} group ${groupNumber}, instead of duplicating the group.`);
    slotKeys.add(key);
    const instructor = slot.instructor ? objectId(slot.instructor, `${label} instructor`) : undefined;
    if (instructor && !instructors.includes(instructor)) throw new OfferingError(`${label} instructor must be one of the offering's instructors.`);
    // Accept the existing single-meeting format as well as multi-meeting groups.
    const source = slot.meetings === undefined ? [slot] : slot.meetings;
    if (!Array.isArray(source) || !source.length) throw new OfferingError(`${label} needs at least one meeting.`);
    const meetings = source.map((meeting, meetingIndex) => {
      const meetingLabel = `${label}, meeting ${meetingIndex + 1}`;
      if (!meeting || !days.includes(meeting.day)) throw new OfferingError(`${meetingLabel} needs a valid day.`);
      if (typeof meeting.startTime !== 'string' || typeof meeting.endTime !== 'string' ||
          !time.test(meeting.startTime) || !time.test(meeting.endTime) || meeting.startTime >= meeting.endTime) {
        throw new OfferingError(`${meetingLabel} needs valid HH:MM times with end after start.`);
      }
      const meetingInstructor = meeting.instructor ? objectId(meeting.instructor, `${meetingLabel} instructor`) : undefined;
      if (meetingInstructor && !instructors.includes(meetingInstructor)) {
        throw new OfferingError(`${meetingLabel} instructor must be one of the offering's instructors.`);
      }
      return {
        day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime,
        room: text(meeting.room, `${meetingLabel} room`),
        ...(meetingInstructor ? { instructor: meetingInstructor } : {})
      };
    });
    return {
      slotId: randomUUID(), type: slot.type, groupNumber, meetings,
      maxCapacity: integer(slot.maxCapacity, 0, `${label} maximum capacity`),
      assignedCount: 0, ...(instructor ? { instructor } : {})
    };
  });
  return { course, term, section: '1', instructors, eligibleGroups, slots, isPublished: false };
}

// REQ 22: an offering delivers an existing catalogue course, so every eligible major group uses
// that course's recommended semester instead of a semester entered again by the Administrator.
function withRecommendedSemester(groups, course) {
  if (!Array.isArray(groups)) return groups;
  const semester = course.recommendedSemester;
  if (!Number.isSafeInteger(semester) || semester < 1) {
    throw new OfferingError(`${course.courseCode} has no recommended semester in the course catalogue. Update the course before creating its offering.`);
  }
  return groups.map((group, index) => {
    if (!group || typeof group !== 'object') return group;
    if (group.semester !== undefined && group.semester !== null && group.semester !== semester) {
      throw new OfferingError(`Eligible group ${index + 1} semester must be ${semester}, the recommended semester of ${course.courseCode}.`);
    }
    return { ...group, semester };
  });
}

async function createOffering(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new OfferingError('Enter offering details.');
  const course = await Course.findById(objectId(body.course, 'Course')).select('courseCode recommendedSemester').lean();
  if (!course) throw new OfferingError('Catalogue course not found.', 404);
  const input = offeringInput({ ...body, eligibleGroups: withRecommendedSemester(body.eligibleGroups, course) });
  const [term, instructors] = await Promise.all([
    AcademicTerm.exists({ _id: input.term }),
    User.find({ _id: { $in: input.instructors }, role: { $ne: 'Student' }, accountStatus: 'Active' })
      .select('_id email')
  ]);
  if (!term) throw new OfferingError('Academic term not found.', 404);
  if (instructors.length !== input.instructors.length || instructors.some(user => !user.email.endsWith('@guc.edu.eg'))) {
    throw new OfferingError('Instructors must be existing active GUC staff accounts.');
  }
  if (await CourseOffering.exists({ course: input.course, term: input.term })) {
    throw new OfferingError('This course already has an offering in the selected term.', 409);
  }
  const created = await transaction(async session => {
    await lockTerms([input.term], session);
    const [offering] = await CourseOffering.create([input], { session });
    return offering;
  });
  created.$session(null);
  return created;
}

module.exports = { OfferingError, offeringInput, createOffering };
