const { validateExamPeriod } = require('./examPeriodConfiguration');
const { validateChoices, softWeights } = require('./examPriorityRules');

const DAY_MS = 86400000;
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const STRATEGIES = ['balanced', 'max_spacing', 'compact'];
const LABELS = { balanced: 'Balanced', max_spacing: 'Preparation gaps', compact: 'Compact period' };
const MULTIPLIERS = { balanced: [1, 1, 1], max_spacing: [2, 1, 0.5], compact: [0.5, 1, 2] };
const fail = message => Object.assign(new Error(message), { status: 409 });
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const round = number => Math.round(number * 100) / 100;

function fixedSlots(configuration) {
  if (validateExamPeriod(configuration).length) throw fail('The examination period configuration needs administrator review before generation.');
  const first = Date.parse(configuration.startDate + 'T00:00:00Z');
  const last = Date.parse(configuration.endDate + 'T00:00:00Z');
  // Bound work explicitly instead of blocking the server on accidental multi-year periods.
  if ((last - first) / DAY_MS > 365) throw fail('Use an examination period of at most one year before generating candidates.');
  const slots = [];
  for (let time = first; time <= last; time += DAY_MS) {
    const date = new Date(time);
    if (date.getUTCDay() === 5 || !configuration.allowedDays.includes(WEEK[date.getUTCDay()])) continue;
    for (const slot of [...configuration.timeSlots].sort((a, b) => a.startTime.localeCompare(b.startTime))) {
      slots.push({ date: date.toISOString().slice(0, 10), startTime: slot.startTime, endTime: slot.endTime,
        day: time / DAY_MS, start: time / 60000 + minutes(slot.startTime), end: time / 60000 + minutes(slot.endTime) });
    }
  }
  if (!slots.length) throw fail('No allowed examination slots occur in this period. Ask an administrator to add dates or slots.');
  if (slots.length > 1500) throw fail('This period has too many time slots for interactive generation. Use a shorter examination period.');
  return slots;
}

function graphFor(data) {
  const graph = new Map(data.courses.map(course => [course.id, new Map()]));
  if (graph.size !== data.courses.length) throw fail('Examination courses must be unique before generation.');
  // Rebuild from deduplicated confirmed registrations. Student IDs stay internal.
  const students = new Map();
  for (const registration of data.registrations) {
    if (!graph.has(registration.courseId)) throw fail('A registration references an ineligible examination course. Refresh registrations.');
    if (!students.has(registration.studentId)) students.set(registration.studentId, new Set());
    students.get(registration.studentId).add(registration.courseId);
  }
  for (const courses of students.values()) {
    const ids = [...courses].sort();
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const weight = (graph.get(ids[a]).get(ids[b]) || 0) + 1;
      graph.get(ids[a]).set(ids[b], weight); graph.get(ids[b]).set(ids[a], weight);
    }
  }
  return { graph, students };
}

function orderedCourses(data, graph, strategy, alternate) {
  const degree = id => graph.get(id).size;
  const weight = id => [...graph.get(id).values()].reduce((sum, count) => sum + count, 0);
  const ranks = new Map(data.courses.map(course => [course.id, { degree: degree(course.id), weight: weight(course.id) }]));
  return [...data.courses].sort((a, b) => {
    const x = ranks.get(a.id), y = ranks.get(b.id);
    // Each ordering still puts conflict-heavy courses before isolated courses.
    const primary = strategy === 'max_spacing' ? y.degree - x.degree || y.weight - x.weight
      : y.weight - x.weight || y.degree - x.degree;
    return primary || (alternate ? b.id.localeCompare(a.id) : a.id.localeCompare(b.id));
  });
}

function scoreSlot(courseId, index, placements, graph, slots, weights, usedDays) {
  const slot = slots[index];
  let clashes = 0, spacing = 0, daily = 0;
  for (const [neighbor, shared] of graph.get(courseId)) {
    const other = placements.get(neighbor);
    if (other === undefined) continue;
    if (other === index) clashes += shared;
    const days = Math.abs(slots[other].day - slot.day);
    spacing += shared / (days + 1);
    if (days === 0) daily += shared;
  }
  const soft = weights.spacing * spacing + weights.dailyWorkload * daily + weights.compactness * (usedDays.has(slot.day) ? 0 : 1);
  return [clashes, soft];
}

const better = (a, b) => !b || a[0] < b[0] || (a[0] === b[0] && a[1] < b[1] - 1e-9);

function construct(data, graph, slots, strategy, choices, alternate) {
  const base = softWeights(choices), multipliers = MULTIPLIERS[strategy];
  const weights = Object.fromEntries(Object.keys(base).map((field, index) => [field, base[field] * multipliers[index]]));
  const courses = orderedCourses(data, graph, strategy, alternate), placements = new Map();
  const indices = slots.map((_, index) => index);
  if (alternate) indices.reverse();
  const budget = { remaining: 2000000, exhausted: false };
  function choose(courseId, usedDays) {
    let bestIndex, bestScore;
    for (const index of indices) {
      budget.remaining -= graph.get(courseId).size + 1;
      if (budget.remaining < 0) { budget.exhausted = true; break; }
      const score = scoreSlot(courseId, index, placements, graph, slots, weights, usedDays);
      if (better(score, bestScore)) { bestIndex = index; bestScore = score; }
    }
    return { index: bestIndex, score: bestScore };
  }
  const usedDays = new Set();
  for (const course of courses) {
    if (budget.exhausted) break;
    const best = choose(course.id, usedDays);
    if (best.index !== undefined) { placements.set(course.id, best.index); usedDays.add(slots[best.index].day); }
  }
  let localMoves = 0;
  // Strictly improving primary scores make moves monotonic: soft preferences
  // can never justify introducing another shared-student clash.
  for (let pass = 0; pass < 3 && !budget.exhausted; pass++) {
    let changed = false;
    for (const course of courses) {
      const original = placements.get(course.id);
      if (original === undefined) continue;
      const current = scoreSlot(course.id, original, placements, graph, slots, weights, usedDays);
      if (current[0] === 0) continue;
      placements.delete(course.id);
      const days = new Set([...placements.values()].map(index => slots[index].day));
      const best = choose(course.id, days);
      if (best.index !== undefined && best.score[0] < current[0]) {
        placements.set(course.id, best.index); localMoves++; changed = true;
      } else placements.set(course.id, original);
      if (budget.exhausted) break;
    }
    if (!changed) break;
  }
  return { placements, weights, localMoves, searchLimitReached: budget.exhausted };
}

function evaluate(data, slots, students, result, strategy) {
  const { placements } = result;
  const courses = new Map(data.courses.map(course => [course.id, course]));
  const entries = [...placements].map(([courseId, index]) => {
    const slot = slots[index], course = courses.get(courseId);
    return { courseId, courseCode: course.courseCode, title: course.title, date: slot.date,
      startTime: slot.startTime, endTime: slot.endTime, duration: data.configuration.defaultDuration, location: '' };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.courseCode.localeCompare(b.courseCode));
  let studentClashes = 0, affectedStudents = 0, gapMinutes = 0, gapCount = 0;
  const clashPairs = new Map();
  for (const ids of students.values()) {
    const exams = [...ids].filter(id => placements.has(id)).map(id => ({ id, slot: slots[placements.get(id)] }))
      .sort((a, b) => a.slot.start - b.slot.start || a.id.localeCompare(b.id));
    let affected = false;
    for (let a = 0; a < exams.length; a++) {
      if (a > 0) { gapMinutes += Math.max(0, exams[a].slot.start - exams[a - 1].slot.end); gapCount++; }
      for (let b = a + 1; b < exams.length && exams[b].slot.start < exams[a].slot.end; b++) {
        if (exams[a].slot.start >= exams[b].slot.end) continue;
        studentClashes++; affected = true;
        const pair = [exams[a].id, exams[b].id].sort(), key = pair.join(':');
        const row = clashPairs.get(key) || { courseA: pair[0], courseB: pair[1], sharedStudents: 0 };
        row.sharedStudents++; clashPairs.set(key, row);
      }
    }
    if (affected) affectedStudents++;
  }
  const unscheduledCourseIds = data.courses.filter(course => !placements.has(course.id)).map(course => course.id);
  return { candidateId: strategy, label: LABELS[strategy], strategy, entries,
    metrics: { requiredCourses: data.courses.length, scheduledCourses: entries.length, unscheduledCourses: unscheduledCourseIds.length,
      studentClashes, affectedStudents, averagePreparationGapDays: gapCount ? round(gapMinutes / gapCount / 1440) : null,
      examDays: new Set(entries.map(entry => entry.date)).size },
    validation: { complete: !unscheduledCourseIds.length, zeroStudentClashes: studentClashes === 0, validSlots: true },
    unresolvedClashes: [...clashPairs.values()], unscheduledCourseIds,
    unscheduledCourses: unscheduledCourseIds.map(id => ({ courseId: id, courseCode: courses.get(id).courseCode, title: courses.get(id).title })),
    weights: result.weights, localMoves: result.localMoves, searchLimitReached: result.searchLimitReached };
}

function generateCandidates(data, priorities) {
  const choices = validateChoices(priorities);
  if (!data.courses.length) throw fail('There are no eligible examination courses to schedule.');
  const slots = fixedSlots(data.configuration), { graph, students } = graphFor(data);
  const strategies = [choices.strategy, ...STRATEGIES.filter(strategy => strategy !== choices.strategy)];
  const candidates = [], signatures = new Set();
  // At most six deterministic attempts; retain up to three genuinely different
  // placements rather than presenting duplicate timetables as alternatives.
  for (const alternate of [false, true]) for (const strategy of strategies) {
    if (candidates.length === 3) break;
    const result = construct(data, graph, slots, strategy, choices, alternate);
    const signature = JSON.stringify([...result.placements].sort(([a], [b]) => a.localeCompare(b)));
    if (signatures.has(signature)) continue;
    signatures.add(signature);
    const candidate = evaluate(data, slots, students, result, strategy);
    if (candidates.some(existing => existing.strategy === strategy)) candidate.label += ' · Alternative';
    candidate.candidateId = 'candidate-' + (candidates.length + 1);
    candidates.push(candidate);
  }
  candidates.sort((a, b) => a.metrics.unscheduledCourses - b.metrics.unscheduledCourses || a.metrics.studentClashes - b.metrics.studentClashes);
  return { candidates, availableSlots: slots.length,
    notice: candidates.length < 2 ? 'The search found only one distinct timetable for these settings.'
      : `Generated ${candidates.length} distinct candidate timetables.`,
    method: 'Weighted greedy graph coloring with bounded local moves. This heuristic does not prove global optimality.' };
}

module.exports = { generateCandidates };
