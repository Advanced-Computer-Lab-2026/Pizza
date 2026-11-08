const id = value => String(value?._id || value || '');
const normalizedMajor = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { 'computer science': 'cs', csen: 'cs' }[key] || key;
};

function retakeCourseIds(history) {
  const records = history?.records || [];
  const passed = new Set(records.filter(r => r.resultStatus === 'Passed').map(r => id(r.course)));
  return new Set(records.filter(r => ['Failed', 'Unattended'].includes(r.resultStatus) && !passed.has(id(r.course))).map(r => id(r.course)));
}

function matchesAdvisingGroup(offering, course, student, retakes) {
  return (offering.eligibleGroups || []).some(group =>
    normalizedMajor(group.major) === normalizedMajor(student.major) &&
    (group.semester === student.currentSemester ||
      // Offerings use the catalogue semester; repeaters can join the original cohort.
      (retakes.has(id(course)) && Number.isInteger(course.recommendedSemester) &&
        course.recommendedSemester < student.currentSemester && group.semester === course.recommendedSemester))
  );
}

module.exports = { retakeCourseIds, matchesAdvisingGroup };
