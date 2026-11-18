export function planTerms(terms, assignments) {
  return terms.map(term => ({ term: term.id, courses: Object.entries(assignments)
    .filter(([, value]) => value.split(':')[0] === term.id)
    .map(([course, value]) => ({ course, isExitExam: value.endsWith(':exit') })) }));
}

export function creditTotals(data, assignments) {
  return planTerms(data.terms, assignments).map(group => {
    const regular = group.courses.filter(course => !course.isExitExam).map(course => course.course);
    const hours = data.courses.filter(course => regular.includes(course.id)).reduce((sum, course) => sum + course.credits, 0);
    const extra = data.extraApprovals.filter(approval => approval.term === group.term && approval.courses.every(course => regular.includes(course)))
      .reduce((sum, approval) => sum + approval.hours, 0);
    return { term: group.term, hours, limit: data.probation ? data.allowedHours : Math.min(34, data.allowedHours + extra) };
  });
}
