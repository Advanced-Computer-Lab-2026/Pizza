function isBachelorProjectCourse(course) {
  return /^REQ60-BPROJ$/i.test(course?.courseCode || '') ||
    /\bbachelor(?:['’]s)?\s+(?:graduation\s+)?project\b/i.test(course?.title || '');
}

module.exports = { isBachelorProjectCourse };
