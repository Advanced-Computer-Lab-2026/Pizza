const AcademicHistory = require('../models/AcademicHistory');
const Course = require('../models/Course');
const Schedule = require('../models/Schedule');
const registeredCourses = require('./registeredCourses');
const { getCurrentTerm } = require('../utils/currentTerm');

const idOf = value => String(value?._id || value || '');
const number = value => Number.isFinite(value) ? value : null;
const termLabel = term => term?._id ? { termCode: term.termCode, year: term.year, season: term.season } : null;

// The catalogue's "faculty/major" column holds either a faculty (MET courses are shared by
// every MET major) or a single major, so a student's program is matched on both.
const programKey = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { 'computer science': 'cs', csen: 'cs', 'media engineering & technology': 'met',
    'media engineering and technology': 'met' }[key] || key;
};

// Every graded attempt with its course and term, oldest first. Transcripts (REQ 55) read the same records.
async function loadHistory(student) {
  const history = await AcademicHistory.findOne({ student: student._id })
    .populate('records.course', 'courseCode title credits')
    .populate('records.term', 'termCode year season termStart')
    .lean();
  if (!history) return null;
  const started = record => new Date(record.term?.termStart || record.completionDate || 0).getTime();
  history.records = [...(history.records || [])].sort((a, b) => started(a) - started(b) ||
    (a.course?.courseCode || '').localeCompare(b.course?.courseCode || ''));
  return history;
}

// A passed course stays completed even after an earlier failed attempt; the latest pass is shown.
function completedCourses(records) {
  const passed = new Map();
  for (const record of records) {
    if (record.resultStatus === 'Passed') passed.set(idOf(record.course) || `missing-${passed.size}`, record);
  }
  return [...passed.entries()].map(([id, record]) => ({
    id, courseCode: record.course?.courseCode || null, title: record.course?.title || null,
    creditHours: number(record.creditsEarned) ?? number(record.course?.credits),
    grade: record.grade || null, attemptType: record.attemptType, term: termLabel(record.term),
    completedAt: record.completionDate || null
  }));
}

// Current courses are the registrations of the processed current-term schedule; drafts are not registrations.
async function currentCourses(student) {
  const term = await getCurrentTerm();
  if (!term) return { term: null, scheduleStatus: null, courses: [], totalCreditHours: 0 };
  const schedule = await Schedule.findOne({ student: student._id, term: term._id })
    .populate('courses.course', 'courseCode title credits');
  const registration = schedule ? registeredCourses(schedule) : null;
  return {
    term: termLabel(term), scheduleStatus: schedule?.status || 'Not Started',
    courses: (registration?.courses || []).map(course => ({ id: course.id, courseCode: course.courseCode,
      title: course.courseName, creditHours: course.creditHours })),
    totalCreditHours: registration ? registration.totalCreditHours : 0
  };
}

// REQ 54: completed courses with grades, current courses and the program courses still to complete.
async function academicHistory(student) {
  const [history, current, catalogue] = await Promise.all([
    loadHistory(student),
    currentCourses(student),
    Course.find({}).select('courseCode title credits major recommendedSemester offeringSeason prerequisites')
      .populate('prerequisites', 'courseCode title').lean()
  ]);
  const completed = completedCourses(history?.records || []);
  const taken = new Set([...completed, ...current.courses].map(course => course.id));
  const program = new Set([programKey(student.major), programKey(student.faculty)].filter(Boolean));
  const remaining = catalogue.filter(course => program.has(programKey(course.major)) && !taken.has(idOf(course)))
    .sort((a, b) => (a.recommendedSemester ?? Infinity) - (b.recommendedSemester ?? Infinity) ||
      a.courseCode.localeCompare(b.courseCode))
    .map(course => ({ id: idOf(course), courseCode: course.courseCode, title: course.title,
      creditHours: number(course.credits), offeringSeason: course.offeringSeason || null,
      recommendedSemester: course.recommendedSemester ?? null,
      prerequisites: (course.prerequisites || []).filter(Boolean).map(prerequisite => ({
        id: idOf(prerequisite), courseCode: prerequisite.courseCode, title: prerequisite.title })) }));
  return {
    student: { id: idOf(student), studentId: student.studentId, fullName: student.user?.fullName || null,
      major: student.major || null, currentSemester: student.currentSemester ?? null,
      assignedAdvisor: student.assignedAdvisor?._id ? { fullName: student.assignedAdvisor.fullName,
        email: student.assignedAdvisor.email } : null },
    // GPA and completed hours are the recorded totals, which may include credit not listed course by course (e.g. transfers).
    gpa: history ? number(history.cumulativeGPA) : null,
    completedHours: history ? number(history.totalHoursCompleted) : null,
    completedCourses: completed, current, remainingCourses: remaining
  };
}

module.exports = { academicHistory, loadHistory };
