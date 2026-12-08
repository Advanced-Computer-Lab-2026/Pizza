const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const Term = require('../models/AcademicTerm');
const Period = require('../models/ExamPeriod');
const Revision = require('../models/ExamScheduleRevision');
const transaction = require('./transactions');
const { confirmedRegistrationFilter } = require('./examPreparation');
const { interval, TIME_ZONE } = require('./examCandidateMetrics');
const id = value => String(value?._id || value || '');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function ownProfile(actor, session) {
  if (actor?.role !== 'Student') throw fail(403, 'Student access required.');
  const student = await StudentProfile.findOne({ user: actor._id }).select('_id studentType').session(session).lean();
  if (!student) throw fail(404, 'Student profile not found.');
  if (!['Normal', 'Advising'].includes(student.studentType)) throw fail(403, 'A Normal or Advising student profile is required.');
  return student;
}

async function ownCourses(student, term, session) {
  // Confirmation is taken from the saved schedule, including historical terms.
  // Do not consult a different student's schedule or current offering eligibility:
  // a published revision remains visible while Coordinators review changes.
  const schedule = await Schedule.findOne({ ...confirmedRegistrationFilter(term), student: student._id })
    .select('courses.course').session(session).lean();
  return new Set((schedule?.courses || []).map(entry => id(entry.course)).filter(value => mongoose.isObjectIdOrHexString(value)));
}

async function publication(period, courses, session) {
  if (!period.examPublished) return null;
  const saved = await Revision.findOne({ _id: period.examPublished, period: period._id, term: period.term, status: 'Published' }).session(session).lean();
  if (!saved) throw fail(409, 'The current published timetable is unavailable. Please contact a Coordinator.');
  const cache = new Map();
  const entries = saved.entries.filter(entry => courses.has(id(entry.courseId))).map(entry => {
    let timing;
    try { timing = interval(entry, cache); }
    catch { throw fail(409, 'A published examination has invalid timing. Please contact a Coordinator.'); }
    return { courseId: id(entry.courseId), courseCode: entry.courseCode, title: entry.title, date: entry.date,
      startTime: entry.startTime, endTime: entry.endTime, duration: entry.duration, location: entry.location,
      startsAt: new Date(timing.start).toISOString(), endsAt: new Date(timing.end).toISOString() };
  }).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.courseCode.localeCompare(b.courseCode));
  return { periodId: id(period), revision: saved.publicationRevision, type: saved.examType || period.type, term: id(period.term), publishedAt: saved.publishedAt, entries };
}

async function getOwnPublication(periodId, actor) {
  if (!mongoose.isObjectIdOrHexString(periodId)) throw fail(400, 'Invalid examination period ID.');
  return transaction(async session => {
    const student = await ownProfile(actor, session);
    const period = await Period.findById(periodId).session(session).lean();
    if (!period) throw fail(404, 'Examination period not found.');
    const courses = await ownCourses(student, period.term, session);
    return { publication: await publication(period, courses, session), timeZone: TIME_ZONE, serverTime: new Date().toISOString() };
  }, { readConcern: { level: 'snapshot' } });
}

async function getOwnTimetable(query, actor) {
  if (Object.keys(query).some(key => key !== 'term') || query.term !== undefined &&
      (typeof query.term !== 'string' || !mongoose.isObjectIdOrHexString(query.term))) throw fail(400, 'Select a valid academic term. Student and revision selectors are not accepted.');
  return transaction(async session => {
    const student = await ownProfile(actor, session);
    const terms = await Term.find().select('_id termCode season year isCurrent').sort({ isCurrent: -1, termStart: -1, _id: 1 }).session(session).lean();
    const selected = query.term ? terms.find(term => id(term) === query.term.toLowerCase()) : terms[0];
    if (query.term && !selected) throw fail(404, 'Academic term not found.');
    const publications = [];
    if (selected) {
      const courses = await ownCourses(student, selected._id, session);
      if (courses.size) {
        const periods = await Period.find({ term: selected._id, examPublished: { $ne: null } })
          .select('_id term type examPublished').sort({ startDate: 1, _id: 1 }).session(session).lean();
        for (const period of periods) {
          const current = await publication(period, courses, session);
          if (current?.entries.length) publications.push(current);
        }
      }
    }
    return { terms: terms.map(term => ({ id: id(term), termCode: term.termCode, season: term.season, year: term.year, isCurrent: term.isCurrent })),
      selectedTermId: selected ? id(selected) : null, publications, timeZone: TIME_ZONE, serverTime: new Date().toISOString() };
  }, { readConcern: { level: 'snapshot' } });
}
module.exports = { getOwnTimetable, getOwnPublication };
