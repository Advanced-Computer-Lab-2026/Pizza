const { OfferingError } = require('./courseOfferings');
const { createHash } = require('node:crypto');
const { checkSelectionRules, id, isHumanity } = require('./advisingRules');
const { matchesAdvisingGroup } = require('./advisingOfferingEligibility');
const { days, time, meetingsFor, overlaps } = require('../models/shared/meetings');
const { isBachelorProjectCourse } = require('../utils/bachelorProject');

const components = [
  ['lectureSlotId', 'Lecture', 'lectureHours'],
  ['tutorialSlotId', 'Tutorial', 'tutorialHours'],
  ['labSlotId', 'Lab', 'labHours']
];
const week = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const beamWidth = 96;
const bundleLimit = 120;
const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

function timetableFingerprint(offerings, courses) {
  const byId = new Map(offerings.map(offering => [id(offering), offering]));
  const details = courses.flatMap(entry => components.filter(([field]) => entry[field]).map(([field, type]) => {
    const slot = byId.get(entry.offering)?.slots.find(item => item.slotId === entry[field] && item.type === type);
    return slot ? [slot.groupNumber, ...meetingsFor(slot).map(meeting => [meeting.day, meeting.startTime, meeting.endTime, meeting.room])] : null;
  }));
  return createHash('sha256').update(JSON.stringify(details)).digest('hex');
}

function eligibleOfferings({ offerings, rules, student, term, schedule }) {
  const catalogue = new Map(rules.catalogue.map(course => [id(course), course]));
  const passed = new Set(rules.passed);
  const existing = new Set((schedule?.courses || []).map(entry => id(entry.course)));
  const unsettled = new Set(rules.requests.filter(request => request.requestType === 'ExtraHour' &&
    ['Approved', 'AwaitingPayment'].includes(request.status)).flatMap(request => (request.items || []).map(item => id(item.course))));
  return offerings.flatMap(offering => {
    const course = catalogue.get(id(offering.course));
    if (!course || !offering.isPublished || id(offering.term) !== id(term) || isBachelorProjectCourse(course) ||
      passed.has(id(course)) || (unsettled.has(id(course)) && !existing.has(id(course))) ||
      !matchesAdvisingGroup(offering, course, student) || course.recommendedSemester > student.currentSemester ||
      (course.offeringSeason && course.offeringSeason !== term.season) ||
      (course.prerequisites || []).some(prerequisite => !passed.has(id(prerequisite)))) return [];
    return [{ offering, course }];
  });
}

function slotBundles({ offering, course }, reservation, lock, freeWindows) {
  if ((lock && lock.offering !== id(offering)) || !offering.slots?.length) return { bundles: [], limited: false };
  let bundles = [{ entry: { course: id(course), offering: id(offering) }, events: [] }];
  let limited = false;
  for (const [field, type, hours] of components) {
    const groups = offering.slots.filter(slot => slot.type === type);
    if (!groups.length && !(course.components?.[hours] > 0)) continue;
    const available = groups.flatMap(slot => {
      if (lock && lock[field] !== slot.slotId) return [];
      const retained = reservation?.[field] === slot.slotId;
      if (!Number.isInteger(slot.assignedCount) || !Number.isInteger(slot.maxCapacity) ||
        slot.assignedCount < (retained ? 1 : 0) || slot.assignedCount + (retained ? 0 : 1) > slot.maxCapacity) return [];
      const meetings = meetingsFor(slot);
      if (meetings.some(meeting => !days.includes(meeting.day) || !time.test(meeting.startTime) ||
        !time.test(meeting.endTime) || meeting.startTime >= meeting.endTime || !meeting.room ||
        freeWindows.some(window => overlaps(meeting, window))) ||
        meetings.some((meeting, index) => meetings.slice(0, index).some(prior => overlaps(meeting, prior)))) return [];
      return [{ slotId: slot.slotId, events: meetings.map(meeting => ({
        day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
        type, courseCode: course.courseCode, courseName: course.title, groupNumber: slot.groupNumber
      })) }];
    });

    const next = [];
    for (const group of available) {
      for (const bundle of bundles) {
        if (group.events.some(event => bundle.events.some(prior => overlaps(event, prior)))) continue;
        if (next.length === bundleLimit) { limited = true; break; }
        next.push({ entry: { ...bundle.entry, [field]: group.slotId }, events: [...bundle.events, ...group.events] });
      }
      if (limited && next.length === bundleLimit) break;
    }
    bundles = next;
  }
  return { bundles, limited };
}

function summarize(events, preferences) {
  const meetingsByDay = new Map();
  for (const event of events) {
    if (!meetingsByDay.has(event.day)) meetingsByDay.set(event.day, []);
    meetingsByDay.get(event.day).push(event);
  }

  let gapMinutes = 0;
  let maxDailyMinutes = 0;
  for (const meetings of meetingsByDay.values()) {
    meetings.sort((a, b) => a.startTime.localeCompare(b.startTime));
    let dailyMinutes = 0;
    meetings.forEach((event, index) => {
      dailyMinutes += minutes(event.endTime) - minutes(event.startTime);
      if (index) gapMinutes += minutes(event.startTime) - minutes(meetings[index - 1].endTime);
    });
    maxDailyMinutes = Math.max(maxDailyMinutes, dailyMinutes);
  }

  let matchedWeight = 0;
  let weight = 0;
  preferences.forEach((preference, index) => {
    const day = preference.day || preference.value;
    const intersects = event => event.startTime < preference.endTime && preference.startTime < event.endTime;
    const matches = {
      PreferredDay: () => meetingsByDay.has(day),
      AvoidedDay: () => !meetingsByDay.has(day),
      DesiredDayOff: () => !meetingsByDay.has(day),
      PreferredGroup: () => events.some(event => event.groupNumber === Number(preference.groupNumber ?? preference.value)),
      PreferredTimeRange: () => events.some(intersects),
      AvoidedTimeRange: () => !events.some(intersects)
    }[preference.type];
    if (!matches) return;
    const priorityWeight = preferences.length - index;
    weight += priorityWeight;
    if (matches()) matchedWeight += priorityWeight;
  });
  return {
    daysOff: week.filter(day => !meetingsByDay.has(day)), gapMinutes, maxDailyMinutes,
    preferenceMatch: weight ? Math.round(matchedWeight * 100 / weight) : null
  };
}

function shortlist(plans, limit) {
  const byCredits = (a, b) => b.credits - a.credits;
  const byPreferences = (a, b) => (b.preferenceMatch ?? 0) - (a.preferenceMatch ?? 0);
  const byDays = (a, b) => b.daysOff.length - a.daysOff.length;
  const byLoad = (a, b) => a.maxDailyMinutes - b.maxDailyMinutes;
  const byGaps = (a, b) => a.gapMinutes - b.gapMinutes;
  const byRetained = (a, b) => b.retained - a.retained;
  const focus = [byPreferences, byDays, byLoad].map(compare => [...plans].sort((a, b) =>
    byCredits(a, b) || compare(a, b) || byRetained(a, b) || byGaps(a, b)));
  const selected = new Set();
  for (let index = 0; index < plans.length && selected.size < limit; index++) {
    for (const ordered of focus) {
      selected.add(ordered[index]);
      if (selected.size === limit) break;
    }
  }
  return [...selected];
}

function refinementPlans(constraints, base, eligible, mandatory) {
  const locked = new Map(base.filter(entry => constraints.lockedCourseIds.includes(entry.course)).map(entry => [entry.course, entry]));
  const baseIds = base.map(entry => entry.course);
  const swap = constraints.electiveSwap;
  if (!swap) {
    const allowed = constraints.keepSameCourses ? new Set(baseIds) : null;
    return [{ locked, required: new Set([...mandatory, ...(allowed || locked.keys())]), allowed }];
  }
  const removals = baseIds.filter(course => !mandatory.includes(course) && !locked.has(course) &&
    (!swap.removeCourseId || swap.removeCourseId === course));
  const replacements = eligible.filter(({ course }) => course.courseType === 'Elective' && !baseIds.includes(id(course)) &&
    (!swap.addCourseId || swap.addCourseId === id(course))).map(({ course }) => id(course));
  if (!removals.length || !replacements.length) {
    throw new OfferingError('No eligible elective substitution matches the requested courses and locks.', 422);
  }
  return removals.map(remove => {
    const required = new Set([...mandatory, ...baseIds.filter(course => course !== remove)]);
    return { locked, required, allowed: new Set([...required, ...replacements]), replacements: new Set(replacements) };
  });
}

function findCandidates(context, preferences, constraints, base = []) {
  const { schedule, rules } = context;
  const eligible = eligibleOfferings(context);
  const reservations = new Map((schedule?.courses || []).map(entry => [id(entry.offering), entry]));
  const retainedCourses = new Set((base.length ? base : schedule?.courses || []).map(entry => id(entry.course)));
  const bachelorSeason = schedule?.bachelorSeason;
  const cap = rules.probation ? rules.allowed : Math.min(34, rules.allowed + rules.approvedHours);
  const plans = new Map();
  let limited = false;

  for (const variant of refinementPlans(constraints, base, eligible, rules.mandatory)) {
    const choices = new Map();
    for (const item of eligible) {
      const courseId = id(item.course);
      if ((variant.allowed && !variant.allowed.has(courseId)) ||
        (bachelorSeason && (!rules.approvedCompanionCourses.includes(courseId) ||
          (!isHumanity(item.course) && item.course.courseType !== 'Core')))) continue;
      const result = slotBundles(item, reservations.get(id(item.offering)), variant.locked.get(courseId), constraints.freeWindows);
      limited ||= result.limited;
      if (!result.bundles.length) continue;
      if (!choices.has(courseId)) choices.set(courseId, { course: item.course, bundles: [] });
      choices.get(courseId).bundles.push(...result.bundles);
    }
    if ([...variant.required].some(course => !choices.has(course))) continue;

    const order = [...choices.values()].sort((a, b) =>
      Number(variant.required.has(id(b.course))) - Number(variant.required.has(id(a.course))) ||
      a.bundles.length - b.bundles.length || a.course.courseCode.localeCompare(b.course.courseCode));
    let states = [{ courses: [], events: [], credits: 0, retained: 0, humanities: 0, core: 0, replacement: false,
      ...summarize([], preferences) }];
    for (const { course, bundles } of order) {
      const courseId = id(course);
      const restricted = new Set((course.restrictedWith || []).map(id));
      const conflicting = new Set([...choices].filter(([, item]) => (item.course.restrictedWith || []).some(ref => id(ref) === courseId)).map(([key]) => key));
      const replacement = variant.replacements?.has(courseId) || false;
      const next = variant.required.has(courseId) ? [] : [...states];
      for (const state of states) {
        const credits = state.credits + course.credits;
        const humanities = state.humanities + Number(isHumanity(course));
        const core = state.core + Number(!isHumanity(course));
        if (credits > cap || (bachelorSeason && (core > 2 || humanities > 2)) || (replacement && state.replacement) ||
          state.courses.some(entry => restricted.has(entry.course) || conflicting.has(entry.course))) continue;
        for (const { entry, events } of bundles) {
          if (events.some(event => state.events.some(prior => overlaps(event, prior)))) continue;
          const joined = [...state.events, ...events];
          next.push({ courses: [...state.courses, entry], events: joined, credits, humanities, core,
            replacement: state.replacement || replacement, retained: state.retained + Number(retainedCourses.has(courseId)),
            ...summarize(joined, preferences) });
        }
      }
      limited ||= next.length > beamWidth;
      // Keep a viable path to add an elective when the substitute has not been considered yet.
      states = variant.replacements ? [...shortlist(next.filter(state => state.replacement), beamWidth / 2),
        ...shortlist(next.filter(state => !state.replacement), beamWidth / 2)] : shortlist(next, beamWidth);
      if (!states.length) break;
    }

    for (const state of states) {
      if ((!state.courses.length && !bachelorSeason) || (variant.replacements && !state.replacement)) continue;
      const issues = [];
      checkSelectionRules({ rules, entries: state.courses, previous: schedule?.courses || [], bachelorSeason,
        requireComplete: true, report: issue => issues.push(issue) });
      if (issues.length) continue;
      const key = state.courses.map(entry => JSON.stringify(entry)).sort().join('|');
      plans.set(key, { ...state, ...summarize(state.events, preferences) });
    }
  }
  return { plans: shortlist([...plans.values()], 9), limited };
}

module.exports = { eligibleOfferings, findCandidates, components, timetableFingerprint };
