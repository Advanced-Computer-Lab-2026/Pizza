const creation = require('./graduationPlanCreation');
const { id } = require('./advisingRules');

// Planning still uses the existing published-offering, season, prerequisite and
// term-limit rules. No user-supplied explanation can override a valid repeat.
function eligibility(ctx, plan = null) {
  const failed = ctx.remaining.filter(course => ctx.rules.failed.includes(id(course)));
  const result = (eligible, message, course = null, checks = []) => ({ eligible, message,
    course: course ? { id: id(course), courseCode: course.courseCode, title: course.title, credits: course.credits } : null, checks });
  if (failed.length !== 1) return result(false, 'The student must have exactly one remaining failed course. Unattended courses alone do not qualify.');
  const target = failed[0];
  if (ctx.terms.length !== 3) return result(false, 'Configure the next Winter, Spring and Summer terms before establishing exit-exam eligibility.', target);

  const otherTerms = (plan?.terms || []).map(group => ({ term: id(group.term),
    courses: group.courses.filter(entry => id(entry.course) !== id(target)) }));
  if (plan) {
    // Ignore only incomplete placements while checking the other saved courses.
    // Invalid/fabricated loads cannot establish that the failed course has no room.
    const otherCtx = { ...ctx, remaining: ctx.remaining.filter(course => id(course) !== id(target)),
      rules: { ...ctx.rules, passed: [...ctx.rules.passed, id(target)] } };
    const assigned = new Set(otherTerms.flatMap(group => group.courses.map(entry => id(entry.course))));
    const missingMessages = new Set(otherCtx.remaining.filter(course => !assigned.has(id(course)))
      .map(course => `${course.courseCode}: assign the remaining course to a term.`));
    const invalid = creation.validate(otherCtx, otherTerms).errors.filter(error => !missingMessages.has(error));
    if (invalid.length) return result(false, 'Correct the other saved draft placements before using that draft to establish exit-exam eligibility.', target, invalid);
  }

  const catalogue = new Map(ctx.catalogue.map(course => [id(course), course]));
  const remaining = new Set(ctx.remaining.map(id));
  const required = new Map();
  const visiting = new Set();
  const checks = [];
  let configurationIssue = false;
  function collect(courseId) {
    if (ctx.rules.passed.includes(courseId) || ctx.registered.has(courseId) || required.has(courseId)) return;
    if (visiting.has(courseId)) { configurationIssue = true; checks.push('The prerequisite chain contains a cycle and needs catalogue correction.'); return; }
    const course = catalogue.get(courseId);
    if (!course || !remaining.has(courseId)) { configurationIssue = true; checks.push('A prerequisite catalogue reference or curriculum membership needs correction.'); return; }
    visiting.add(courseId);
    for (const prerequisite of course.prerequisites || []) collect(id(prerequisite));
    visiting.delete(courseId);
    required.set(courseId, course);
  }
  collect(id(target));
  // Bad catalogue metadata is a configuration problem, not proof that a repeat
  // is academically impossible. No exception is granted for invalid credits/cycles.
  if (configurationIssue) return result(false, checks[0], target, checks);
  if ([...required.values()].some(course => !Number.isFinite(course.credits) || course.credits < 0 || !course.offeringSeason)) {
    return result(false, 'Configure valid catalogue credit hours and offering seasons before establishing exit-exam eligibility.', target);
  }

  const placements = new Map();
  const fixedEntries = new Map();
  for (const group of otherTerms) for (const entry of group.courses) {
    placements.set(id(entry.course), ctx.terms.find(term => id(term) === id(group.term)));
    fixedEntries.set(id(entry.course), entry);
  }
  for (const [courseId, course] of required) {
    const term = ctx.terms.find(term => term.season === course.offeringSeason &&
      ctx.offerings.some(offering => offering.isPublished && id(offering.course) === courseId && id(offering.term) === id(term)));
    if (!term) checks.push(`${course.courseCode}: no published offering in its season in the planning period.`);
    else if (placements.has(courseId) && id(placements.get(courseId)) !== id(term)) checks.push(`${course.courseCode}: the saved placement is outside its available term.`);
    else placements.set(courseId, term);
  }
  for (const [courseId, course] of required) {
    const term = placements.get(courseId);
    if (!term) continue;
    for (const prerequisite of course.prerequisites || []) {
      const prerequisiteId = id(prerequisite);
      if (ctx.rules.passed.includes(prerequisiteId)) continue;
      const completion = ctx.registered.has(prerequisiteId) ? ctx.currentTerm?.termEnd : placements.get(prerequisiteId)?.termEnd;
      if (!completion || new Date(completion) >= new Date(term.termStart)) checks.push(`${course.courseCode}: a prerequisite cannot finish before the available term starts.`);
    }
  }
  for (const term of ctx.terms) {
    // Union the required prerequisite chain with fixed placements. Counting the
    // entire chain prevents individually feasible prerequisites overloading a term.
    const entries = [...placements].filter(([, placedTerm]) => id(placedTerm) === id(term))
      .map(([courseId]) => ({ course: courseId, isExitExam: fixedEntries.get(courseId)?.isExitExam === true }));
    const hours = entries.filter(entry => !entry.isExitExam).reduce((sum, entry) => sum + (catalogue.get(entry.course)?.credits || 0), 0);
    const limit = creation.termLimit(ctx, id(term), entries);
    if (hours > limit) checks.push(`${term.termCode}: repeating the course and its prerequisites would require ${hours} hours; ${limit} are permitted.`);
  }
  return checks.length ? result(true, 'The single remaining failed course has no valid repeat placement in the planning period.', target, [...new Set(checks)])
    : result(false, 'The failed course has a valid repeat placement in the planning period; it must be planned as a regular course.', target);
}

module.exports = { eligibility };
