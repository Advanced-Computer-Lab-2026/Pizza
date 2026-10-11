const Course = require('../models/Course');
const StudentProfile = require('../models/StudentProfile');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const idOf = value => String(value?._id || value);

const normalizedMajor = value =>
  ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] ||
   String(value).trim().toLowerCase());

const slotFields = [
  ['lectureSlotId', 'Lecture'],
  ['tutorialSlotId', 'Tutorial'],
  ['labSlotId', 'Lab']
];

function validateInput({ studentId, termId, groupNumber, body }) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OfferingError('Enter student schedule assignment details.');
  }

  const allowed = ['studentId', 'term', 'groupNumber'];

  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new OfferingError('The assignment contains unsupported fields.');
  }

  if (!/^[a-fA-F0-9]{24}$/.test(String(studentId))) {
    throw new OfferingError('Invalid student ID.');
  }

  if (!/^[a-fA-F0-9]{24}$/.test(String(termId))) {
    throw new OfferingError('Invalid academic term ID.');
  }

  if (!Number.isSafeInteger(groupNumber) || groupNumber < 1) {
    throw new OfferingError('A valid study group number is required.');
  }
}

function categoryFor(course) {
  return course.courseType === 'Core' ? 'Mandatory' : 'Regular';
}

async function assignStudentToScheduleGroup({
  studentId,
  termId,
  groupNumber,
  userId,
  body
}) {
  validateInput({ studentId, termId, groupNumber, body });

  const result = await transaction(async session => {
    const student = await StudentProfile.findById(studentId).session(session);

    if (!student) {
      throw new OfferingError('Student not found.', 404);
    }

    if (student.studentType !== 'Normal') {
      throw new OfferingError(
        'Only normal students can be assigned to a standard schedule group.',
        409
      );
    }

    const term = await AcademicTerm.findById(termId).session(session);

    if (!term) {
      throw new OfferingError('Academic term not found.', 404);
    }

    await lockTerms([term._id], session);

    const normalized = normalizedMajor(student.major);
    const majorCandidates = [...new Set([
      normalized,
      normalized.toUpperCase(),
      String(student.major).trim(),
      String(student.major).trim().toUpperCase()
    ])];

    const template = await ScheduleTemplate.findOne({
      term: term._id,
      major: { $in: majorCandidates },
      semester: student.currentSemester,
      groupNumber,
      status: 'Published'
    }).session(session);

    if (!template) {
      throw new OfferingError(
        'No published standard schedule template exists for this student and study group.',
        409
      );
    }

    const courseIds = template.courses.map(course => course.course);

    const courses = await Course.find({
      _id: { $in: courseIds }
    }).session(session);

    const courseMap = new Map(
      courses.map(course => [idOf(course._id), course])
    );

    const scheduleCourses = template.courses.map(entry => {
      const course = courseMap.get(String(entry.course));

      if (!course) {
        throw new OfferingError(
          'The published standard schedule template references a missing course.',
          409
        );
      }

      return {
        course: entry.course,
        offering: entry.offering,
        category: categoryFor(course),
        lectureSlotId: entry.lectureSlotId,
        tutorialSlotId: entry.tutorialSlotId,
        labSlotId: entry.labSlotId
      };
    });

    // Load all course offerings referenced by this template so we can
    // update their slot assignedCounts atomically within the transaction.
    const offeringIds = [...new Set(
      template.courses.map(entry => String(entry.offering)).filter(Boolean)
    )];

    const offeringDocs = await CourseOffering.find({
      _id: { $in: offeringIds }
    }).session(session);

    const offeringMap = new Map(
      offeringDocs.map(offering => [idOf(offering._id), offering])
    );

    // Check for an existing schedule. If the student is being re-assigned
    // to a different group, release old slots that are no longer held.
    const existingSchedule = await Schedule.findOne({
      student: student._id,
      term: term._id
    }).session(session);

    const oldSlotKeys = new Set();
    if (existingSchedule) {
      const oldOfferingIds = [...new Set(
        existingSchedule.courses
          .map(entry => String(entry.offering))
          .filter(Boolean)
      )];

      const oldOfferingDocs = await CourseOffering.find({
        _id: { $in: oldOfferingIds }
      }).session(session);

      for (const oldDoc of oldOfferingDocs) {
        const key = idOf(oldDoc._id);
        if (!offeringMap.has(key)) offeringMap.set(key, oldDoc);
      }

      for (const entry of existingSchedule.courses) {
        if (!entry.offering) continue;
        for (const [field, type] of slotFields) {
          const slotId = entry[field];
          if (slotId) {
            oldSlotKeys.add(`${String(entry.offering)}:${slotId}:${type}`);
          }
        }
      }
    }

    const newSlotKeys = new Set();
    for (const entry of scheduleCourses) {
      if (!entry.offering) continue;
      for (const [field, type] of slotFields) {
        const slotId = entry[field];
        if (slotId) {
          newSlotKeys.add(`${String(entry.offering)}:${slotId}:${type}`);
        }
      }
    }

    // Decrement assignedCount for released slots (in old but not in new).
    for (const key of oldSlotKeys) {
      if (newSlotKeys.has(key)) continue;
      const [offeringId, slotId, type] = key.split(':');
      const offering = offeringMap.get(offeringId);
      if (!offering) continue;
      const slot = offering.slots.find(s => s.slotId === slotId && s.type === type);
      if (slot && slot.assignedCount > 0) {
        slot.assignedCount--;
      }
    }

    // Increment assignedCount for newly acquired slots (in new but not in old).
    for (const entry of scheduleCourses) {
      if (!entry.offering) continue;
      const offering = offeringMap.get(String(entry.offering));

      if (!offering) {
        throw new OfferingError(
          'A course offering referenced by the template could not be found.',
          409
        );
      }

      for (const [field, type] of slotFields) {
        const slotId = entry[field];
        if (!slotId) continue;

        const slot = offering.slots.find(
          s => s.slotId === slotId && s.type === type
        );

        if (!slot) {
          throw new OfferingError(
            `The template references a missing ${type.toLowerCase()} slot.`,
            409
          );
        }

        const key = `${String(entry.offering)}:${slotId}:${type}`;
        if (!oldSlotKeys.has(key)) {
          if (slot.assignedCount >= slot.maxCapacity) {
            throw new OfferingError(
              `No remaining seats in the ${type.toLowerCase()} group (slot ${slotId}).`,
              409
            );
          }
          slot.assignedCount++;
        }
      }
    }

    // Save all modified offerings atomically.
    for (const offering of offeringMap.values()) {
      await offering.save({ session });
    }

    // Upsert the student's schedule.
    const schedule = await Schedule.findOneAndUpdate(
      {
        student: student._id,
        term: term._id
      },
      {
        student: student._id,
        term: term._id,
        scheduleType: 'Normal',
        status: 'Processed',
        version: 1,
        courses: scheduleCourses,
        scheduleTemplate: template._id,
        groupNumber: template.groupNumber,
        lastUpdatedBy: userId,
        reopenReason: undefined
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        session
      }
    );

    return schedule;
  });

  return result;
}

module.exports = { assignStudentToScheduleGroup };
