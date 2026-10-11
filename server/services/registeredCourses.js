const registeredCourseDetails = require('./registeredCourseDetails');

const finalStatuses = new Set(['Processed', 'ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired']);

// Count courses, not their lecture/tutorial/lab meetings. Draft choices are not registrations.
function registeredCourses(schedule) {
  if (!finalStatuses.has(schedule?.status)) return null;
  const seen = new Set();
  const courses = [];
  for (const [index, entry] of (schedule.courses || []).entries()) {
    const course = entry.course;
    const id = course?._id ? String(course._id) : null;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const creditHours = Number.isFinite(course?.credits) && course.credits >= 0 ? course.credits : null;
    courses.push({ id: id || `missing-${index}`, courseCode: course?.courseCode || null,
      courseName: course?.title || null, creditHours,
      components: registeredCourseDetails(entry, schedule.term) });
  }
  courses.sort((a, b) => (a.courseCode || '').localeCompare(b.courseCode || ''));
  return {
    courses,
    // Never present an understated total when catalogue data is missing.
    totalCreditHours: courses.some(course => course.creditHours === null) ? null
      : courses.reduce((total, course) => total + course.creditHours, 0)
  };
}

module.exports = registeredCourses;
