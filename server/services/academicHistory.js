const AcademicHistory = require('../models/AcademicHistory');
const Course = require('../models/Course');
const Schedule = require('../models/Schedule');
const registeredCourses = require('./registeredCourses');
const { getCurrentTerm } = require('../utils/currentTerm');
const { MandatoryRemovalRequest } = require('../models/Request');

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

// REQ 61: Failed and unattended courses are mandatory candidates unless
// the student passed the course later or an approved removal applies.
function buildMandatoryCourseCandidates(records, approvedRemovalCourseIds) {
  const passedCourseIds = new Set(
    records
      .filter(record => record.resultStatus === 'Passed')
      .map(record => idOf(record.course))
      .filter(Boolean)
  );

  const candidates = new Map();

  for (const record of records) {
    if (!['Failed', 'Unattended'].includes(record.resultStatus)) continue;

    const courseId = idOf(record.course);
    if (!courseId || passedCourseIds.has(courseId)) continue;

    if (!candidates.has(courseId)) {
      const approvedRemoval = approvedRemovalCourseIds.has(courseId);

      candidates.set(courseId, {
        id: courseId,
        courseCode: record.course.courseCode || null,
        title: record.course.title || null,
        creditHours: number(record.course.credits),
        isMandatory: !approvedRemoval,
        approvedRemoval,
        attempts: []
      });
    }

    candidates.get(courseId).attempts.push({
      resultStatus: record.resultStatus,
      attemptType: record.attemptType,
      grade: record.grade || null,
      term: termLabel(record.term),
      completedAt: record.completionDate || null
    });
  }

  return [...candidates.values()].sort((a, b) =>
    (a.courseCode || '').localeCompare(b.courseCode || '')
  );
}

// Current courses are the registrations of the processed current-term schedule; drafts are not registrations.
async function currentCourses(student, term) {
  if (term === undefined) term = await getCurrentTerm();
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

const studentSummary = student => ({ id: idOf(student), studentId: student.studentId,
  fullName: student.user?.fullName || null, major: student.major || null, currentSemester: student.currentSemester ?? null,
  assignedAdvisor: student.assignedAdvisor?._id ? { fullName: student.assignedAdvisor.fullName,
    email: student.assignedAdvisor.email } : null });

// REQ 54: completed courses with grades, current courses and the program courses still to complete.
async function academicHistory(student) {
  const term = await getCurrentTerm();

  const [history, current, catalogue] = await Promise.all([
    loadHistory(student),
    currentCourses(student, term),
    Course.find({})
      .select('courseCode title credits major recommendedSemester offeringSeason prerequisites')
      .populate('prerequisites', 'courseCode title')
      .lean()
  ]);

  // REQ 61: Only approved removals for this student and current term apply.
  const approvedRemovals = term
    ? await MandatoryRemovalRequest.find({
        student: student._id,
        term: term._id,
        status: 'Approved'
      }).select('course term status').lean()
    : [];

  const approvedRemovalCourseIds = new Set(
    approvedRemovals
      .filter(removal =>
        removal.status === 'Approved' &&
        idOf(removal.term) === idOf(term) &&
        idOf(removal.course)
      )
      .map(removal => idOf(removal.course))
  );

  const records = history?.records || [];
  const completed = completedCourses(records);

  const mandatoryCandidates = buildMandatoryCourseCandidates(
    records,
    approvedRemovalCourseIds
  );

  const taken = new Set([
    ...completed,
    ...current.courses
  ].map(course => course.id));

  const program = new Set([
    programKey(student.major),
    programKey(student.faculty)
  ].filter(Boolean));

  const remaining = catalogue
    .filter(course => program.has(programKey(course.major)) && !taken.has(idOf(course)))
    .sort((a, b) =>
      (a.recommendedSemester ?? Infinity) - (b.recommendedSemester ?? Infinity) ||
      a.courseCode.localeCompare(b.courseCode)
    )
    .map(course => ({
      id: idOf(course),
      courseCode: course.courseCode,
      title: course.title,
      creditHours: number(course.credits),
      offeringSeason: course.offeringSeason || null,
      recommendedSemester: course.recommendedSemester ?? null,
      prerequisites: (course.prerequisites || [])
        .filter(Boolean)
        .map(prerequisite => ({
          id: idOf(prerequisite),
          courseCode: prerequisite.courseCode,
          title: prerequisite.title
        }))
    }));

  return {
    student: studentSummary(student),
    gpa: history ? number(history.cumulativeGPA) : null,
    completedHours: history ? number(history.totalHoursCompleted) : null,
    completedCourses: completed,
    current,
    remainingCourses: remaining,
    mandatoryCourseCandidates: mandatoryCandidates
  };
}

// REQ 55: an academic year is the AcademicTerm year (one Winter, Spring and Summer term each);
// the attended years are those with at least one graded record.
const sittings = ['Regular', 'FirstMakeup', 'SecondMakeup'];
const attendedYears = records => [...new Set(records.map(record => record.term?.year).filter(Number.isInteger))]
  .sort((a, b) => b - a);

async function transcriptYears(student) {
  const history = await loadHistory(student);
  return { student: studentSummary(student), years: attendedYears(history?.records || []) };
}

// REQ 55: the selected year's Winter, Spring and Summer results, each split into its regular,
// first-makeup and second-makeup sittings where applicable. Returns null for a year not attended.
async function transcript(student, year) {
  const history = await loadHistory(student);
  const records = history?.records || [];
  const years = attendedYears(records);
  if (!years.includes(year)) return null;
  const terms = new Map();
  // Records are already ordered by term start, so terms appear in the order they were taught.
  for (const record of records.filter(record => record.term?.year === year)) {
    const key = idOf(record.term);
    if (!terms.has(key)) terms.set(key, { term: termLabel(record.term), creditHoursEarned: 0, sittings: new Map() });
    const term = terms.get(key);
    if (!term.sittings.has(record.attemptType)) term.sittings.set(record.attemptType, []);
    term.sittings.get(record.attemptType).push({ id: idOf(record._id) || null, courseCode: record.course?.courseCode || null,
      title: record.course?.title || null, creditHours: number(record.course?.credits), grade: record.grade || null,
      resultStatus: record.resultStatus, creditsEarned: number(record.creditsEarned) });
    if (record.resultStatus === 'Passed') term.creditHoursEarned += number(record.creditsEarned) ?? number(record.course?.credits) ?? 0;
  }
  return { student: studentSummary(student), years, year,
    terms: [...terms.values()].map(term => ({ ...term, sittings: sittings.filter(type => term.sittings.has(type))
      .map(attemptType => ({ attemptType, results: term.sittings.get(attemptType) })) })) };
}

module.exports = { academicHistory, loadHistory, transcriptYears, transcript };
