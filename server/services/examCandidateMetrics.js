// REQ 134: one backend definition for generation, reload and comparison.
// Only aggregate results leave this module; registrations remain internal.
const TIME_ZONE = 'Africa/Cairo';
const DAY_MS = 86400000;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, calendar: 'gregory', numberingSystem: 'latn',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DEFINITIONS = Object.freeze({
  scheduledCourses: 'Distinct eligible courses with a scheduled examination, including courses with no registrations, out of all required courses.',
  studentClashes: 'One clash for each student and unordered pair of different courses whose exam intervals overlap. A student with three simultaneous exams contributes three clashes. Adjacent exams do not overlap.',
  affectedStudents: 'Distinct confirmed students with at least one overlapping exam pair; each student is counted once.',
  averagePreparationGapDays: 'For each student, order scheduled exams by start time, then course ID. Each consecutive pair contributes the time from the previous exam ending to the next exam starting, with overlaps counted as zero. Average all such pairs in 24-hour days, rounded to two decimals. N/A means no consecutive exam pairs.',
  examDays: 'Distinct university calendar dates containing at least one scheduled examination.',
  timeZone: 'Exam times use Africa/Cairo. Elapsed preparation gaps account for its time-zone offsets and daylight-saving changes.'
});
const idOf = value => String(value?._id || value || '').toLowerCase();

function wallTime(instant) {
  const parts = Object.fromEntries(clock.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`;
}

function localInstant(date, time, cache) {
  const key = `${date}T${time}:00Z`;
  if (cache.has(key)) return cache.get(key);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '0001-01-01' ||
      typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('An examination has an invalid date or time.');
  const civil = Date.parse(key);
  if (!Number.isFinite(civil) || new Date(civil).toISOString() !== key.replace('00Z', '00.000Z')) throw new Error('An examination has an invalid calendar date.');
  const offsets = new Set([-DAY_MS, 0, DAY_MS].map(delta => Date.parse(wallTime(civil + delta)) - (civil + delta)));
  const matches = [...offsets].map(offset => civil - offset).filter(instant => wallTime(instant) === key);
  if (matches.length !== 1) throw new Error('An examination time is ambiguous or unavailable in the university time zone.');
  cache.set(key, matches[0]); return matches[0];
}

function interval(entry, cache) {
  if (!entry || typeof entry !== 'object') throw new Error('An examination entry is invalid.');
  const start = localInstant(entry.date, entry.startTime, cache), end = localInstant(entry.date, entry.endTime, cache);
  if (end <= start || !Number.isInteger(entry.duration) || entry.duration <= 0 || (end - start) / 60000 !== entry.duration) {
    throw new Error('An examination interval and its duration do not agree.');
  }
  return { ...entry, courseId: idOf(entry.courseId), start, end };
}

function calculateCandidateMetrics(data, entries) {
  if (!Array.isArray(entries)) throw new Error('The examination entries are unavailable.');
  const cache = new Map(), exams = entries.map(entry => interval(entry, cache));
  const courseIds = new Set(exams.map(exam => exam.courseId));
  if (courseIds.has('') || courseIds.size !== exams.length) throw new Error('Each course must have exactly one examination entry before metrics can be compared.');
  const required = new Map(data.courses.map(course => [idOf(course.id), course]));
  const examByCourse = new Map(exams.map(exam => [exam.courseId, exam]));
  const students = new Map();
  for (const registration of data.registrations) {
    const student = idOf(registration.studentId), course = idOf(registration.courseId);
    if (!student || !required.has(course)) continue;
    if (!students.has(student)) students.set(student, new Set());
    students.get(student).add(course);
  }
  let studentClashes = 0, affectedStudents = 0, gapMilliseconds = 0, preparationGapPairs = 0;
  const clashes = new Map();
  for (const courses of students.values()) {
    const timeline = [...courses].map(course => examByCourse.get(course)).filter(Boolean)
      .sort((a, b) => a.start - b.start || a.courseId.localeCompare(b.courseId));
    let affected = false;
    for (let a = 0; a < timeline.length; a++) {
      const current = timeline[a];
      if (a > 0) { gapMilliseconds += Math.max(0, current.start - timeline[a - 1].end); preparationGapPairs++; }
      for (let b = a + 1; b < timeline.length && timeline[b].start < current.end; b++) {
        const next = timeline[b];
        if (current.start >= next.end) continue;
        studentClashes++; affected = true;
        const pair = [current.courseId, next.courseId].sort(), key = pair.join(':');
        const row = clashes.get(key) || { courseA: pair[0], courseB: pair[1], sharedStudents: 0 };
        row.sharedStudents++; clashes.set(key, row);
      }
    }
    if (affected) affectedStudents++;
  }
  const scheduledCourses = [...required.keys()].filter(id => examByCourse.has(id)).length;
  const unscheduledCourses = [...required].filter(([id]) => !examByCourse.has(id))
    .map(([courseId, course]) => ({ courseId, courseCode: course.courseCode, title: course.title }));
  const configuration = data.configuration;
  const validSlots = exams.every(exam => {
    const day = DAYS[new Date(exam.date + 'T00:00:00Z').getUTCDay()];
    return required.has(exam.courseId) && exam.date >= configuration.startDate && exam.date <= configuration.endDate &&
      day !== 'Friday' && configuration.allowedDays.includes(day) && configuration.timeSlots.some(slot =>
        exam.startTime >= slot.startTime && exam.endTime <= slot.endTime);
  });
  return { metricsAvailable: true,
    metrics: { requiredCourses: required.size, scheduledCourses, unscheduledCourses: unscheduledCourses.length,
      studentClashes, affectedStudents, preparationGapPairs,
      averagePreparationGapDays: preparationGapPairs ? Math.round(gapMilliseconds / preparationGapPairs / DAY_MS * 100) / 100 : null,
      examDays: new Set(exams.map(exam => exam.date)).size },
    validation: { complete: !unscheduledCourses.length && exams.length === required.size, zeroStudentClashes: studentClashes === 0, validSlots },
    unresolvedClashes: [...clashes.values()].sort((a, b) => a.courseA.localeCompare(b.courseA) || a.courseB.localeCompare(b.courseB)),
    unscheduledCourseIds: unscheduledCourses.map(course => course.courseId), unscheduledCourses };
}

module.exports = { calculateCandidateMetrics, interval, METRIC_DEFINITIONS: DEFINITIONS, TIME_ZONE };
