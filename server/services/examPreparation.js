const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const Schedule = require('../models/Schedule');
require('../models/StudentProfile'); // Register the profile model for standalone scheduler calls.
const { getPeriodCourseSources } = require('./examCourseExemptions');
const transaction = require('./transactions');

const NORMAL_CONFIRMED_STATUSES = ['Processed', 'ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired'];
const idOf = value => String(value?._id || value || '').toLowerCase();
const validId = value => mongoose.isObjectIdOrHexString(value);
const fail = message => Object.assign(new Error(message), { status: 409 });

function periodSummary(period) {
  return { id: idOf(period), type: period.type, startDate: period.startDate, endDate: period.endDate,
    defaultDuration: period.defaultDuration, version: period.__v || 0,
    term: period.term ? { id: idOf(period.term), termCode: period.term.termCode, season: period.term.season, year: period.term.year } : null };
}

async function listPreparationPeriods() {
  const periods = await ExamPeriod.find().select('term type startDate endDate defaultDuration __v')
    .populate('term', 'termCode season year').sort({ startDate: -1, createdAt: -1 }).lean();
  return { periods: periods.map(periodSummary) };
}

function confirmedSchedule(schedule) {
  return schedule.scheduleType === 'Normal' ? NORMAL_CONFIRMED_STATUSES.includes(schedule.status)
    : schedule.scheduleType === 'Advising' && schedule.status === 'Processed';
}

function confirmedRegistrationFilter(term) {
  return { term, $or: [
    { scheduleType: 'Normal', status: { $in: NORMAL_CONFIRMED_STATUSES } },
    { scheduleType: 'Advising', status: 'Processed' }
  ] };
}

// Keep individual student/course pairs internal to the deterministic scheduler.
// HTTP responses and subsequent LLM prompts use the aggregate projection below.
function buildRegistrationData(source, schedules) {
  if (source.data.unavailableExclusions.length) {
    throw fail('An administrator must review unavailable course exemptions before examination preparation can continue.');
  }
  const required = new Set(source.data.requiredCourseIds);
  const eligible = source.courses.filter(course => required.has(course.id));
  if (eligible.some(course => !course.offeringIds.length)) throw fail('A published examination course has no valid offering. Ask an administrator to review its course offerings.');
  const offeringCourses = new Map(eligible.flatMap(course => course.offeringIds.map(id => [id, course.id])));
  const participants = new Map();
  const confirmedStudents = new Set();
  const termId = idOf(source.period.term);

  for (const schedule of schedules) {
    if (idOf(schedule.term) !== termId || !confirmedSchedule(schedule)) continue;
    const student = schedule.student;
    const studentId = idOf(student);
    if (!validId(studentId) || !['Normal', 'Advising'].includes(student?.studentType)) {
      throw fail('A confirmed schedule has no valid student profile. Review confirmed registrations before preparing examinations.');
    }
    // A profile may change student type after a historical term. Confirmation
    // comes from that term's saved schedule, rather than the current profile type.
    confirmedStudents.add(studentId);
    if (!participants.has(studentId)) participants.set(studentId, { studentType: student.studentType, courses: new Set() });
    const enrollment = participants.get(studentId);
    for (const entry of schedule.courses || []) {
      const courseId = idOf(entry.course);
      if (!validId(courseId)) throw fail('A confirmed registration has a missing course. Correct the registration before preparing examinations.');
      if (!required.has(courseId)) continue; // Exempt, unpublished and other-term courses have no exam here.
      if (offeringCourses.get(idOf(entry.offering)) !== courseId) {
        throw fail('A confirmed registration references an unpublished or mismatched course offering. Correct it before preparing examinations.');
      }
      enrollment.courses.add(courseId);
    }
  }

  const courseCounts = new Map(eligible.map(course => [course.id, { id: course.id, courseCode: course.courseCode, title: course.title,
    registrations: 0, normalRegistrations: 0, advisingRegistrations: 0, conflictDegree: 0, sharedStudentWeight: 0 }]));
  const edges = new Map();
  const registrations = [];
  let normalStudents = 0, advisingStudents = 0;
  for (const [studentId, enrollment] of participants) {
    const courseIds = [...enrollment.courses].sort();
    if (courseIds.length) {
      if (enrollment.studentType === 'Normal') normalStudents++;
      else advisingStudents++;
    }
    for (const courseId of courseIds) {
      registrations.push({ studentId, courseId });
      const counts = courseCounts.get(courseId);
      counts.registrations++;
      counts[enrollment.studentType === 'Normal' ? 'normalRegistrations' : 'advisingRegistrations']++;
    }
    for (let first = 0; first < courseIds.length; first++) {
      for (let second = first + 1; second < courseIds.length; second++) {
        const courseA = courseIds[first], courseB = courseIds[second], key = `${courseA}:${courseB}`;
        const edge = edges.get(key) || { courseA, courseB, weight: 0 };
        edge.weight++; edges.set(key, edge);
      }
    }
  }
  const conflictEdges = [...edges.values()].sort((a, b) => a.courseA.localeCompare(b.courseA) || a.courseB.localeCompare(b.courseB));
  for (const edge of conflictEdges) {
    for (const id of [edge.courseA, edge.courseB]) {
      courseCounts.get(id).conflictDegree++;
      courseCounts.get(id).sharedStudentWeight += edge.weight;
    }
  }
  return {
    period: periodSummary(source.data.period), courses: [...courseCounts.values()], registrations, conflictEdges,
    totals: { courses: eligible.length, publishedCourses: source.data.totals.eligible, exemptCourses: source.data.totals.exempt,
      confirmedStudents: confirmedStudents.size, studentsWithExams: normalStudents + advisingStudents,
      normalStudents, advisingStudents, registrations: registrations.length, conflictPairs: conflictEdges.length },
    retrievedAt: new Date().toISOString()
  };
}

async function loadExamRegistrationData(periodId, session = null) {
  if (typeof periodId !== 'string' || !validId(periodId)) {
    throw Object.assign(new Error('Invalid examination period ID.'), { status: 400 });
  }
  const load = async session => {
    const source = await getPeriodCourseSources(periodId, session);
    const schedules = await Schedule.find(confirmedRegistrationFilter(source.period.term)).select('student term scheduleType status courses.course courses.offering')
      .populate('student', 'studentType').session(session).lean();
    return { ...buildRegistrationData(source, schedules),
      configuration: { term: String(source.period.term), type: source.period.type, startDate: source.period.startDate,
        endDate: source.period.endDate, allowedDays: [...source.period.allowedDays],
        timeSlots: source.period.timeSlots.map(slot => ({ startTime: slot.startTime, endTime: slot.endTime })),
        defaultDuration: source.period.defaultDuration },
      generationRevision: source.period.examGenerationRevision || 0,
      recommendationSettings: source.period.examRecommendation?.toObject() || null,
      prioritySettings: source.period.schedulingPriorities?.toObject() || null };
  };
  return session ? load(session) : transaction(load, { readConcern: { level: 'snapshot' } });
}

async function getExamPreparation(periodId) {
  const data = await loadExamRegistrationData(periodId);
  return { period: data.period, courses: data.courses, conflictEdges: data.conflictEdges,
    totals: data.totals, retrievedAt: data.retrievedAt };
}

module.exports = { listPreparationPeriods, getExamPreparation, loadExamRegistrationData, buildRegistrationData, confirmedRegistrationFilter };
