export function draftAssignments(plan) {
  return Object.fromEntries(plan.terms.flatMap(group => group.courses.map(entry =>
    [entry.course, group.term + (entry.isExitExam ? ':exit' : '')])));
}

// Preserve saved placements even if their term is no longer in the upcoming
// planning window. Only an explicit unassignment/removal drops a placement.
export function draftTerms(assignments) {
  const groups = new Map();
  for (const [course, value] of Object.entries(assignments)) {
    if (!value) continue;
    const [term, exam] = value.split(':');
    if (!groups.has(term)) groups.set(term, { term, courses: [] });
    groups.get(term).courses.push({ course, isExitExam: exam === 'exit' });
  }
  return [...groups.values()];
}

export function editorOptions(details) {
  const terms = new Map(details.options.terms.map(term => [term.id, term]));
  for (const term of details.savedTerms) if (!terms.has(term.id)) terms.set(term.id, { ...term, savedOnly: true });
  for (const group of details.plan.terms) if (!terms.has(group.term)) {
    terms.set(group.term, { id: group.term, termCode: 'Unavailable saved term', savedOnly: true });
  }
  const courses = new Map(details.options.courses.map(course => [course.id, course]));
  for (const course of details.savedCourses) if (!courses.has(course.id)) courses.set(course.id, {
    ...course, prerequisites: [], availableTerms: [], exitExamApproved: false, noLongerRemaining: true
  });
  return { ...details.options, terms: [...terms.values()], courses: [...courses.values()] };
}
