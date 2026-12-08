const { createHash } = require('node:crypto');
const { calculateCandidateMetrics, interval, TIME_ZONE } = require('./examCandidateMetrics');
const idOf = value => String(value?._id || value || '');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function registrationFingerprints(data) {
  return Object.fromEntries(data.courses.map(course => [idOf(course.id), hash([...new Set(data.registrations
    .filter(row => idOf(row.courseId) === idOf(course.id)).map(row => idOf(row.studentId)))].sort())]));
}
const configurationFingerprint = data => hash({ configuration: data.configuration,
  courses: data.courses.map(course => [idOf(course.id), course.courseCode, course.title]).sort() });

function validateTimetable(data, entries) {
  if (data.sourceError) return { canPublish: false, metricsAvailable: false, metrics: null, unscheduledCourses: [], unresolvedClashes: [],
    issues: [{ code: 'REGISTRATIONS_UNAVAILABLE', message: data.sourceError, courseIds: [...new Set(entries.map(entry => idOf(entry.courseId)))] }],
    fingerprint: null, checkedAt: new Date().toISOString(), timeZone: TIME_ZONE };
  const issues = [], exams = [], cache = new Map();
  const required = new Map(data.courses.map(course => [idOf(course.id), course]));
  const counts = new Map();
  const add = (code, message, courseIds = []) => issues.push({ code, message, courseIds });
  for (const entry of entries) {
    const course = idOf(entry.courseId), name = required.get(course)?.courseCode || entry.courseCode || course;
    counts.set(course, (counts.get(course) || 0) + 1);
    if (!required.has(course)) add('UNEXPECTED_COURSE', `${name} is exempt, unpublished or outside this term.`, [course]);
    if (typeof entry.location !== 'string' || !entry.location.trim()) add('MISSING_LOCATION', `${name} needs a location.`, [course]);
    let exam;
    try { exam = interval(entry, cache); exams.push(exam); }
    catch (error) { add('INVALID_INTERVAL', `${name}: ${error.message}`, [course]); continue; }
    const config = data.configuration, day = DAYS[new Date(entry.date + 'T00:00:00Z').getUTCDay()];
    if (entry.date < config.startDate || entry.date > config.endDate || day === 'Friday' || !config.allowedDays.includes(day) ||
        !config.timeSlots.some(slot => entry.startTime >= slot.startTime && entry.endTime <= slot.endTime)) {
      add('OUTSIDE_ALLOWED_SLOT', `${name} must fit an allowed examination date and daily slot. Friday is a university day off.`, [course]);
    }
  }
  const unscheduledCourses = [...required].filter(([id]) => !counts.has(id))
    .map(([courseId, course]) => ({ courseId, courseCode: course.courseCode, title: course.title }));
  for (const course of unscheduledCourses) add('UNSCHEDULED_COURSE', `${course.courseCode} has no examination.`, [course.courseId]);
  for (const [course, count] of counts) if (count > 1) add('DUPLICATE_COURSE', `${required.get(course)?.courseCode || course} has ${count} examinations; exactly one is required.`, [course]);
  if (!required.size) add('NO_ELIGIBLE_COURSES', 'No eligible examination courses are available.');
  const sorted = [...exams].sort((a, b) => a.start - b.start);
  let locationClashes = 0;
  for (let a = 0; a < sorted.length; a++) for (let b = a + 1; b < sorted.length && sorted[b].start < sorted[a].end; b++) {
    const first = sorted[a], second = sorted[b];
    const location = text => String(text || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (location(first.location) && location(first.location) === location(second.location) && first.start < second.end) {
      locationClashes++;
      add('LOCATION_OVERLAP', `${first.courseCode} and ${second.courseCode} overlap in ${first.location.trim()}.`, [first.courseId, second.courseId]);
    }
  }
  // Count all interval clashes, including malformed duplicate-course drafts. No
  // student identifiers are returned in the coordinator validation projection.
  const registrations = new Map();
  for (const row of data.registrations) {
    const student = idOf(row.studentId);
    if (!registrations.has(student)) registrations.set(student, new Set());
    registrations.get(student).add(idOf(row.courseId));
  }
  let studentClashes = 0, affectedStudents = 0;
  const pairs = new Map();
  for (const courses of registrations.values()) {
    const timeline = sorted.filter(exam => courses.has(exam.courseId)); let affected = false;
    for (let a = 0; a < timeline.length; a++) for (let b = a + 1; b < timeline.length && timeline[b].start < timeline[a].end; b++) {
      const first = timeline[a], second = timeline[b];
      if (first.courseId === second.courseId || first.start >= second.end) continue;
      studentClashes++; affected = true;
      const ids = [first.courseId, second.courseId].sort(), key = ids.join(':');
      const pair = pairs.get(key) || { courseA: ids[0], courseB: ids[1], sharedStudents: 0 };
      pair.sharedStudents++; pairs.set(key, pair);
    }
    if (affected) affectedStudents++;
  }
  for (const pair of pairs.values()) add('STUDENT_OVERLAP', `${required.get(pair.courseA)?.courseCode || pair.courseA} and ${required.get(pair.courseB)?.courseCode || pair.courseB}: ${pair.sharedStudents} shared student(s) have overlapping examinations.`, [pair.courseA, pair.courseB]);
  let metrics;
  try { metrics = calculateCandidateMetrics(data, entries).metrics; } catch { metrics = null; }
  return { canPublish: issues.length === 0, issues, unscheduledCourses, unresolvedClashes: [...pairs.values()],
    metrics: { ...(metrics || {}), requiredCourses: required.size,
      scheduledCourses: [...required.keys()].filter(id => counts.has(id)).length, unscheduledCourses: unscheduledCourses.length,
      studentClashes, affectedStudents, locationClashes },
    fingerprint: hash({ configuration: configurationFingerprint(data), registrations: registrationFingerprints(data), entries }),
    checkedAt: new Date().toISOString(), timeZone: TIME_ZONE };
}

function publicationReview(data, published, validation) {
  if (data.sourceError) return { needsReview: true, courseIds: published.entries.map(entry => idOf(entry.courseId)),
    error: data.sourceError, validation, checkedAt: validation.checkedAt };
  const now = registrationFingerprints(data), before = published.registrationFingerprints || {};
  const configChanged = published.configurationFingerprint !== configurationFingerprint(data);
  const changed = [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter(id => configChanged || now[id] !== before[id]);
  const courseIds = [...new Set([...changed, ...validation.issues.flatMap(issue => issue.courseIds)])].sort();
  return { needsReview: configChanged || courseIds.length > 0 || !validation.canPublish,
    courseIds, configurationChanged: configChanged, validation, checkedAt: validation.checkedAt };
}
module.exports = { validateTimetable, registrationFingerprints, configurationFingerprint, publicationReview };
