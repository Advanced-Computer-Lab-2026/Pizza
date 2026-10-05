const Course = require('../models/Course');
const StudentProfile = require('../models/StudentProfile');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const lockTerms = require('./schedulingLock');

const idOf = value => String(value?._id || value);

const normalizedMajor = value =>
  ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] ||
   String(value).trim().toLowerCase());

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
