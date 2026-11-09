const normalizedMajor = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return { 'computer science': 'cs', csen: 'cs' }[key] || key;
};

function matchesAdvisingGroup(offering, course, student) {
  return (offering.eligibleGroups || []).some(group =>
    normalizedMajor(group.major) === normalizedMajor(student.major) &&
    (group.semester === student.currentSemester ||
      // Earlier uncompleted courses remain eligible as the student progresses.
      (Number.isInteger(course.recommendedSemester) && course.recommendedSemester <= student.currentSemester &&
        group.semester === course.recommendedSemester))
  );
}

module.exports = { matchesAdvisingGroup };
