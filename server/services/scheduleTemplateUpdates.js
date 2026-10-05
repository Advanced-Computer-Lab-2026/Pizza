const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const { meetingsFor, overlaps } = require('../models/shared/meetings');

const idOf = value => String(value?._id || value);

const normalizedMajor = value =>
  ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] ||
   String(value).trim().toLowerCase());

function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OfferingError('Enter standard schedule template details.');
  }

  const allowed = ['term', 'major', 'semester', 'groupNumber', 'courses', 'status'];

  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new OfferingError('The template contains unsupported fields.');
  }

  if (!body.term || typeof body.term !== 'string') {
    throw new OfferingError('A valid academic term is required.');
  }

  if (!body.major || typeof body.major !== 'string' || !body.major.trim()) {
    throw new OfferingError('A major is required.');
  }

  if (!Number.isSafeInteger(body.semester) || body.semester < 1) {
    throw new OfferingError('A valid semester is required.');
  }

  if (!Number.isSafeInteger(body.groupNumber) || body.groupNumber < 1) {
    throw new OfferingError('A valid study group number is required.');
  }

  if (!Array.isArray(body.courses) || !body.courses.length) {
    throw new OfferingError('Add at least one course to the standard schedule template.');
  }

  if (body.status !== undefined && !['Draft', 'Published'].includes(body.status)) {
    throw new OfferingError('Template status must be Draft or Published.');
  }

  return {
    term: body.term,
    major: body.major.trim(),
    semester: body.semester,
    groupNumber: body.groupNumber,
    courses: body.courses,
    status: body.status
  };
}

function checkCourseEntry(entry, index) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new OfferingError(`Course ${index + 1} is invalid.`);
  }

  const allowed = ['course', 'offering', 'lectureSlotId', 'tutorialSlotId', 'labSlotId'];

  if (Object.keys(entry).some(key => !allowed.includes(key))) {
    throw new OfferingError(`Course ${index + 1} contains unsupported fields.`);
  }

  if (!entry.course || typeof entry.course !== 'string' ||
      !entry.offering || typeof entry.offering !== 'string') {
    throw new OfferingError(`Course ${index + 1} requires a course and offering.`);
  }

  if (!['lectureSlotId', 'tutorialSlotId', 'labSlotId'].some(field => entry[field])) {
    throw new OfferingError(`Select at least one slot for course ${index + 1}.`);
  }
}

function checkSelectedSlots(template, offeringMap) {
  const selectedMeetings = [];

  for (const entry of template.courses) {
    const offering = offeringMap.get(String(entry.offering));

    if (!offering) {
      throw new OfferingError('Every selected course offering must exist.', 404);
    }

    for (const [field, type] of [
      ['lectureSlotId', 'Lecture'],
      ['tutorialSlotId', 'Tutorial'],
      ['labSlotId', 'Lab']
    ]) {
      if (!entry[field]) continue;

      const slot = offering.slots.find(
        item => item.slotId === entry[field] && item.type === type
      );

      if (!slot) {
        throw new OfferingError(
          `The selected ${type.toLowerCase()} slot does not belong to its course offering.`,
          409
        );
      }

      for (const meeting of meetingsFor(slot)) {
        if (selectedMeetings.some(previous => overlaps(previous, meeting))) {
          throw new OfferingError(
            'The standard schedule template contains a timetable conflict.',
            409
          );
        }

        selectedMeetings.push(meeting);
      }
    }
  }
}

async function updateScheduleTemplate({ templateId, body, userId }) {
  if (!mongooseSafeId(templateId)) {
    throw new OfferingError('Invalid schedule template ID.');
  }

  const input = validateBody(body);

  const result = await transaction(async session => {
    const template = await ScheduleTemplate.findById(templateId).session(session);

    if (!template) {
      throw new OfferingError('Standard schedule template not found.', 404);
    }

    const term = await AcademicTerm.findById(input.term).session(session);

    if (!term) {
      throw new OfferingError('Academic term not found.', 404);
    }

    if (idOf(template.term) !== idOf(term._id)) {
      throw new OfferingError('The template term cannot be changed.', 409);
    }

    await lockTerms([term._id], session);

    const duplicate = await ScheduleTemplate.findOne({
      _id: { $ne: template._id },
      term: term._id,
      major: input.major,
      semester: input.semester,
      groupNumber: input.groupNumber
    }).session(session);

    if (duplicate) {
      throw new OfferingError(
        'A standard schedule template already exists for this major, semester, and study group.',
        409
      );
    }

    const courseIds = new Set();
    const offeringIds = new Set();

    input.courses.forEach((entry, index) => {
      checkCourseEntry(entry, index);

      if (courseIds.has(String(entry.course))) {
        throw new OfferingError(
          'A course cannot appear more than once in a standard schedule template.',
          409
        );
      }

      if (offeringIds.has(String(entry.offering))) {
        throw new OfferingError(
          'A course offering cannot appear more than once in a standard schedule template.',
          409
        );
      }

      courseIds.add(String(entry.course));
      offeringIds.add(String(entry.offering));
    });

    const offerings = await CourseOffering.find({
      _id: { $in: [...offeringIds] }
    }).session(session);

    const offeringMap = new Map(
      offerings.map(offering => [idOf(offering._id), offering])
    );

    for (const entry of input.courses) {
      const offering = offeringMap.get(String(entry.offering));

      if (!offering) {
        throw new OfferingError('Every selected course offering must exist.', 404);
      }

      if (idOf(offering.term) !== idOf(term._id)) {
        throw new OfferingError(
          'All selected course offerings must belong to the selected academic term.',
          409
        );
      }

      if (idOf(offering.course) !== String(entry.course)) {
        throw new OfferingError(
          'The selected course does not match its course offering.',
          409
        );
      }

      if (!offering.isPublished) {
        throw new OfferingError(
          'Only published course offerings can be used in a standard schedule template.',
          409
        );
      }

      const eligible = offering.eligibleGroups.some(group =>
        normalizedMajor(group.major) === normalizedMajor(input.major) &&
        group.semester === input.semester
      );

      if (!eligible) {
        throw new OfferingError(
          `Course offering ${idOf(offering._id)} is not eligible for this major and semester.`,
          409
        );
      }
    }

    checkSelectedSlots(input, offeringMap);

    const studentsUsingTemplate = await Schedule.find({
      scheduleTemplate: template._id,
      status: { $in: ['Processed', 'ScheduleAssigned'] }
    }).session(session);

    const resultingStatus = input.status ?? template.status;

    if (studentsUsingTemplate.length && resultingStatus === 'Published') {
      for (const schedule of studentsUsingTemplate) {
        const changed = JSON.stringify(
          schedule.courses.map(course => ({
            course: idOf(course.course),
            offering: idOf(course.offering),
            lectureSlotId: course.lectureSlotId || null,
            tutorialSlotId: course.tutorialSlotId || null,
            labSlotId: course.labSlotId || null
          }))
        ) !== JSON.stringify(input.courses.map(course => ({
          course: course.course,
          offering: course.offering,
          lectureSlotId: course.lectureSlotId || null,
          tutorialSlotId: course.tutorialSlotId || null,
          labSlotId: course.labSlotId || null
        })));

        if (changed) {
          throw new OfferingError(
            'This standard schedule template is already assigned to an active or processed student schedule and cannot be changed.',
            409
          );
        }
      }
    }

    template.major = input.major;
    template.semester = input.semester;
    template.groupNumber = input.groupNumber;
    template.courses = input.courses;
    if (input.status !== undefined) template.status = input.status;
    template.updatedBy = userId;

    await template.save({ session });

    return template;
  });

  result?.$session(null);
  return result;
}

function mongooseSafeId(value) {
  return /^[a-fA-F0-9]{24}$/.test(String(value));
}

module.exports = { updateScheduleTemplate };
