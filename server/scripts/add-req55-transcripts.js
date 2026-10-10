require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const AcademicTerm = require('../models/AcademicTerm');
const AcademicHistory = require('../models/AcademicHistory');
const StudentProfile = require('../models/StudentProfile');
const Course = require('../models/Course');
const Schedule = require('../models/Schedule');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const GraduationPlan = require('../models/GraduationPlan');
const { Request } = require('../models/Request');

// REQ 55 sample data: past academic years 2024 and 2025 with graded records for Hana Mostafa
// (64-10007, from add-req54-academic-history.js), including failed, unattended, first-makeup and
// second-makeup results. NOTE: while these past terms exist, getCurrentTerm() resolves the latest
// of them (S2025) as the current term. Run with --remove to delete exactly what this script added.
const day = value => new Date(value + 'T00:00:00.000Z');
const terms = [
  { termCode: 'W2024', year: 2024, season: 'Winter', termStart: '2024-09-01', termEnd: '2025-01-31' },
  { termCode: 'S2024', year: 2024, season: 'Spring', termStart: '2025-02-01', termEnd: '2025-06-10' },
  { termCode: 'SU2024', year: 2024, season: 'Summer', termStart: '2025-06-15', termEnd: '2025-08-15' },
  { termCode: 'W2025', year: 2025, season: 'Winter', termStart: '2025-09-01', termEnd: '2026-01-31' },
  { termCode: 'S2025', year: 2025, season: 'Spring', termStart: '2026-02-01', termEnd: '2026-06-10' }
].map(term => ({ ...term, termStart: day(term.termStart), termEnd: day(term.termEnd), teachingStart: day(term.termStart),
  teachingEnd: day(term.termEnd), advisingDeadline: day(term.termStart), swapDeadline: day(term.termStart) }));
// [term, course, grade, result, sitting]; earned credits are the course credits when passed.
const results = [
  ['W2024', 'CSEN102', 'A-', 'Passed', 'Regular'], ['W2024', 'MATH103', 'F', 'Failed', 'Regular'],
  ['W2024', 'AS102', 'B+', 'Passed', 'Regular'], ['W2024', 'PHYS101', 'C', 'Passed', 'Regular'],
  ['W2024', 'MATH103', 'C+', 'Passed', 'FirstMakeup'],
  ['S2024', 'CSEN202', 'B', 'Passed', 'Regular'], ['S2024', 'MATH203', 'F', 'Failed', 'Regular'],
  ['S2024', 'ELCT201', 'B-', 'Passed', 'Regular'], ['S2024', 'MATH203', null, 'Unattended', 'FirstMakeup'],
  ['S2024', 'MATH203', 'C-', 'Passed', 'SecondMakeup'],
  ['SU2024', 'DE101', 'A', 'Passed', 'Regular'],
  ['W2025', 'CSEN301', 'B+', 'Passed', 'Regular'], ['W2025', 'MATH301', 'C', 'Passed', 'Regular'],
  ['W2025', 'ELCT301', null, 'Unattended', 'Regular'],
  ['S2025', 'CSEN401', 'A-', 'Passed', 'Regular'], ['S2025', 'CSEN403', 'B', 'Passed', 'Regular'],
  ['S2025', 'MATH401', 'F', 'Failed', 'Regular']
];

async function add(hana, history) {
  const saved = new Map();
  for (const term of terms) {
    const existing = await AcademicTerm.findOne({ $or: [{ termCode: term.termCode }, { year: term.year, season: term.season }] });
    if (existing && (existing.termCode !== term.termCode || existing.year !== term.year || existing.season !== term.season)) {
      throw new Error(`A different term already uses ${term.termCode} or ${term.year} ${term.season}. No records added.`);
    }
    saved.set(term.termCode, existing || await AcademicTerm.create(term));
  }
  const termIds = [...saved.values()].map(term => String(term._id));
  if (history.records.some(record => termIds.includes(String(record.term)))) return 'already present';
  const codes = [...new Set(results.map(result => result[1]))];
  const courses = new Map((await Course.find({ courseCode: { $in: codes } })).map(course => [course.courseCode, course]));
  const missing = codes.filter(code => !courses.has(code));
  if (missing.length) throw new Error(`Catalogue course(s) not found: ${missing.join(', ')}. No records added.`);
  await AcademicHistory.updateOne({ _id: history._id }, { $push: { records: { $each: results.map(([termCode, code, grade, resultStatus, attemptType]) => ({
    course: courses.get(code)._id, term: saved.get(termCode)._id, grade: grade || undefined, attemptType, resultStatus,
    creditsEarned: resultStatus === 'Passed' ? courses.get(code).credits : 0, completionDate: saved.get(termCode).termEnd
  })) } } });
  return `${results.length} records added`;
}

async function remove(hana, history) {
  const saved = await AcademicTerm.find({ termCode: { $in: terms.map(term => term.termCode) } });
  const ids = saved.map(term => term._id);
  if (history) await AcademicHistory.updateOne({ _id: history._id }, { $pull: { records: { term: { $in: ids } } } });
  const kept = [];
  for (const term of saved) {
    const referenced = await Promise.all([Schedule.exists({ term: term._id }), CourseOffering.exists({ term: term._id }),
      ScheduleTemplate.exists({ term: term._id }), Request.exists({ term: term._id }),
      AcademicHistory.exists({ 'records.term': term._id }), GraduationPlan.exists({ 'terms.term': term._id })]);
    if (referenced.some(Boolean)) kept.push(term.termCode);
    else await AcademicTerm.deleteOne({ _id: term._id });
  }
  return kept.length ? `records removed; terms still referenced elsewhere and kept: ${kept.join(', ')}` : 'records and terms removed';
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const hana = await StudentProfile.findOne({ studentId: '64-10007', studentType: 'Advising' });
  if (!hana) throw new Error('Hana Mostafa (64-10007) not found; run add-req54-academic-history.js first. No changes made.');
  const history = await AcademicHistory.findOne({ student: hana._id });
  const removing = process.argv.includes('--remove');
  if (!history && !removing) throw new Error('Hana has no academic history; run add-req54-academic-history.js first. No changes made.');
  const outcome = removing ? await remove(hana, history) : await add(hana, history);
  console.log(JSON.stringify({ student: hana.studentId, mode: removing ? 'remove' : 'add', outcome,
    terms: terms.map(term => term.termCode) }));
}
main().catch(error => { console.error('REQ 55 sample data failed:', error.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
