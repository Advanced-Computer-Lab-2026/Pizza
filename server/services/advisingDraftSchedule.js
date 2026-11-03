const mongoose = require('mongoose');

const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const StudentProfile = require('../models/StudentProfile');
const AcademicHistory = require('../models/AcademicHistory');
const Schedule = require('../models/Schedule');

const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');
const { days, time, meetingsFor, overlaps } = require('../models/shared/meetings');

const idOf = value => String(value?._id || value || '');

const normalizedMajor = value =>
  ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] ||
   String(value).trim().toLowerCase());

const slotFields = [
  ['lectureSlotId', 'Lecture'],
  ['tutorialSlotId', 'Tutorial'],
  ['labSlotId', 'Lab']
];

const { loadRules, applySelectionRules } = require('./advisingRules');
const draftSeats = require('./draftSeats');

const editableStatuses = new Set(['Draft', 'Reopened']);

function validId(value) {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
}

function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OfferingError('Enter advising draft schedule details.');
  }

  const allowed = ['courses', 'expectedVersion', 'bachelorSeason'];

  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new OfferingError('The advising draft contains unsupported fields.');
  }

  if (!Array.isArray(body.courses)) {
    throw new OfferingError('The draft courses must be an array.');
  }

  if (
    body.expectedVersion !== undefined &&
    (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
  ) {
    throw new OfferingError('The expected schedule version is invalid.');
  }

  if (body.bachelorSeason && !['Winter', 'Spring'].includes(body.bachelorSeason)) throw new OfferingError('Choose Winter or Spring for the bachelor project.');
  return {
    courses: body.courses,
    bachelorSeason: body.bachelorSeason || null,
    expectedVersion: body.expectedVersion
  };
}

function validateCourseEntry(entry, index) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new OfferingError(`Course ${index + 1} is invalid.`);
  }

  const allowed = [
    'course',
    'offering',
    'lectureSlotId',
    'tutorialSlotId',
    'labSlotId'
  ];

  if (Object.keys(entry).some(key => !allowed.includes(key))) {
    throw new OfferingError(
      `Course ${index + 1} contains unsupported fields.`
    );
  }

  if (!validId(entry.course) || !validId(entry.offering)) {
    throw new OfferingError(
      `Course ${index + 1} requires a valid course and offering ID.`
    );
  }

  for (const [field] of slotFields) {
    if (
      entry[field] !== undefined &&
      entry[field] !== null &&
      typeof entry[field] !== 'string'
    ) {
      throw new OfferingError(
        `${field} for course ${index + 1} must be a string.`
      );
    }
  }
}

function validateSlotMeetings(course, type, slot) {
  for (const meeting of meetingsFor(slot)) {
    if (
      !meeting ||
      !days.includes(meeting.day) ||
      !time.test(meeting.startTime) ||
      !time.test(meeting.endTime) ||
      meeting.startTime >= meeting.endTime ||
      typeof meeting.room !== 'string' ||
      !meeting.room.trim()
    ) {
      throw new OfferingError(
        `${course.courseCode}: ${type.toLowerCase()} meeting is incomplete.`,
        409
      );
    }
  }
}

async function validateCourses({
  student,
  term,
  draftCourses, session
}) {
  const courseIds = [];
  const offeringIds = [];

  for (const [index, entry] of draftCourses.entries()) {
    validateCourseEntry(entry, index);

    const courseId = String(entry.course);
    const offeringId = String(entry.offering);

    if (courseIds.includes(courseId)) {
      throw new OfferingError(
        'A course cannot appear more than once in an advising draft.',
        409
      );
    }

    if (offeringIds.includes(offeringId)) {
      throw new OfferingError(
        'A course offering cannot appear more than once in an advising draft.',
        409
      );
    }

    courseIds.push(courseId);
    offeringIds.push(offeringId);
  }

  if (!draftCourses.length) {
    return [];
  }

  const courses = await Course.find({ _id: { $in: courseIds } }).session(session).lean();
  const offerings = await CourseOffering.find({ _id: { $in: offeringIds } }).session(session).lean();
  const history = await AcademicHistory.findOne({ student: student._id }).select('records.course records.resultStatus').session(session).lean();

  const courseMap = new Map(
    courses.map(course => [idOf(course._id), course])
  );

  const offeringMap = new Map(
    offerings.map(offering => [idOf(offering._id), offering])
  );

  const passedCourses = new Set(
    (history?.records || [])
      .filter(record => record.resultStatus === 'Passed')
      .map(record => idOf(record.course))
      .filter(Boolean)
  );

  const requestedCourseIds = new Set(courseIds);
  const selectedMeetings = [];

  const result = [];

  for (const entry of draftCourses) {
    const course = courseMap.get(String(entry.course));
    const offering = offeringMap.get(String(entry.offering));

    if (!course) {
      throw new OfferingError(
        `Course ${String(entry.course)} does not exist.`,
        404
      );
    }

    if (!offering) {
      throw new OfferingError(
        `Course offering ${String(entry.offering)} does not exist.`,
        404
      );
    }

    if (idOf(offering.course) !== idOf(course._id)) {
      throw new OfferingError(
        'The selected course does not match its course offering.',
        409
      );
    }

    if (idOf(offering.term) !== idOf(term._id)) {
      throw new OfferingError(
        'All selected course offerings must belong to the current academic term.',
        409
      );
    }

    if (!offering.isPublished) {
      throw new OfferingError(
        'Only published course offerings can be used in an advising draft.',
        409
      );
    }

    const eligible = (offering.eligibleGroups || []).some(group =>
      normalizedMajor(group.major) === normalizedMajor(student.major) &&
      group.semester === student.currentSemester
    );

    if (!eligible) {
      throw new OfferingError(
        `${course.courseCode}: course offering is not eligible for this student's major and semester.`,
        409
      );
    }

    if ((course.recommendedSemester && course.recommendedSemester > student.currentSemester) || (course.offeringSeason && course.offeringSeason !== term.season)) throw new OfferingError(`${course.courseCode}: not eligible in this semester or season.`, 409);

    if (passedCourses.has(idOf(course._id))) {
      throw new OfferingError(
        `${course.courseCode}: the student has already passed this course.`,
        409
      );
    }

    const prerequisites = (course.prerequisites || []).map(idOf).filter(Boolean);

    const missingPrerequisites = prerequisites.filter(
      prerequisiteId => !passedCourses.has(prerequisiteId)
    );

    if (missingPrerequisites.length) {
      const prerequisiteCourses = await Course.find({
        _id: { $in: missingPrerequisites }
      })
        .select('courseCode').session(session)
        .lean();

      const prerequisiteCodes = prerequisiteCourses
        .map(item => item.courseCode)
        .filter(Boolean);

      throw new OfferingError(
        `${course.courseCode}: prerequisite course(s) have not been passed${
          prerequisiteCodes.length
            ? `: ${prerequisiteCodes.join(', ')}`
            : '.'
        }`,
        409
      );
    }

    /*
     * Selecting a prerequisite in the same draft does not satisfy the
     * prerequisite. It must already be passed in the academic history.
     */
    if (
      prerequisites.some(prerequisiteId =>
        requestedCourseIds.has(prerequisiteId) &&
        !passedCourses.has(prerequisiteId)
      )
    ) {
      throw new OfferingError(
        `${course.courseCode}: a prerequisite cannot be satisfied only by another course in this draft.`,
        409
      );
    }

    const scheduleCourse = {
      course: course._id,
      offering: offering._id,
      category: 'Regular'
    };

    for (const [field, type] of slotFields) {
      const selectedSlotId = entry[field];

      if (!selectedSlotId) {
        continue;
      }

      const slot = (offering.slots || []).find(
        item =>
          item.slotId === selectedSlotId &&
          item.type === type
      );

      if (!slot) {
        throw new OfferingError(
          `${course.courseCode}: the selected ${type.toLowerCase()} group is invalid.`,
          409
        );
      }

      validateSlotMeetings(course, type, slot);

      scheduleCourse[field] = selectedSlotId;

      for (const meeting of meetingsFor(slot)) {
        if (
          selectedMeetings.some(previous =>
            overlaps(previous, meeting)
          )
        ) {
          throw new OfferingError(
            `${course.courseCode}: the selected timetable creates a conflict.`,
            409
          );
        }

        selectedMeetings.push({
          ...meeting,
          courseCode: course.courseCode,
          type
        });
      }
    }

    result.push(scheduleCourse);
  }

  return result;
}

async function saveAdvisingDraft({
  studentId,
  userId,
  body
}) {
  if (!validId(studentId)) {
    throw new OfferingError('Invalid student ID.');
  }

  const input = validateBody(body);

  const result = await transaction(async session => {
    const student = await StudentProfile.findById(studentId)
      .session(session);

    if (!student) {
      throw new OfferingError('Student not found.', 404);
    }

    if (student.studentType !== 'Advising') {
      throw new OfferingError(
        'Only advising students can have an advising draft schedule.',
        409
      );
    }

    const term = await require('../utils/currentTerm').getCurrentTerm();

    if (!term) {
      throw new OfferingError(
        'No current academic term is available.',
        409
      );
    }

    if (term.advisingDeadline && new Date() > new Date(term.advisingDeadline)) throw new OfferingError('The advising deadline has passed.', 409);
    await lockTerms([term._id], session);

    let schedule = await Schedule.findOne({
      student: student._id,
      term: term._id
    }).session(session);

    if (schedule) {
      if (schedule.scheduleType !== 'Advising') {
        throw new OfferingError(
          'This student already has a non-advising schedule for the current term.',
          409
        );
      }

      if (!editableStatuses.has(schedule.status)) {
        throw new OfferingError(
          `The schedule cannot be edited while its status is ${schedule.status}.`,
          409
        );
      }

      if (
        input.expectedVersion === undefined
      ) {
        throw new OfferingError(
          'An expected schedule version is required when updating a draft.',
          400
        );
      }

      if (input.expectedVersion !== schedule.version) {
        throw new OfferingError(
          'This draft changed after you loaded it. Reload the draft before saving.',
          409
        );
      }
    }

    let scheduleCourses = await validateCourses({
      student,
      term,
      draftCourses: input.courses, session
    });

    const rules = await loadRules(student, term, schedule, session);
    scheduleCourses = applySelectionRules({
      rules, entries: scheduleCourses, previous: schedule?.courses || [], bachelorSeason: input.bachelorSeason
    });
    await draftSeats(schedule?.courses || [], scheduleCourses, session);

    if (!schedule) {
      schedule = new Schedule({
        student: student._id,
        term: term._id,
        scheduleType: 'Advising',
        status: 'Draft',
        version: 1,
        courses: scheduleCourses,
        scheduleTemplate: undefined,
        groupNumber: undefined,
        reopenReason: undefined,
        lastUpdatedBy: userId,
        reviewValidation: undefined
      });
    } else {
      schedule.courses = scheduleCourses;
      schedule.version += 1;
      schedule.lastUpdatedBy = userId;

      /*
       * Any content change invalidates an earlier review validation because
       * the validation belongs to a specific schedule version.
       */
      schedule.reviewValidation = undefined;
    }

    schedule.bachelorSeason = input.bachelorSeason || undefined;
    await schedule.save({ session });

    return schedule;
  });

  result?.$session(null);

  return result;
}

module.exports = {
  saveAdvisingDraft
};