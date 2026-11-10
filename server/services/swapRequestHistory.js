const { resolveCalendar } = require('./scheduleView');
const { swapDeadlineOpen } = require('./swapDeadline');

// REQ 38: a normal student's own whole-schedule swap requests (submitted by them, or
// completed by them under REQ 37) with group details and one of four statuses.

const idOf = value => String(value?._id || value || '');

// Stored request statuses that a whole-schedule swap can have. 'Approved' is a legacy
// spelling that the student directory (REQ 6) also treats as a completed swap.
const historyStatuses = ['Pending', 'Completed', 'Approved', 'Withdrawn', 'Expired'];

// An open request stops being completable once the term's swap deadline has passed
// (REQ 16 and REQ 37 use the same `now > swapDeadline` check), so it is shown as Expired.
function displayStatus(request, term, now = new Date()) {
  switch (request.status) {
    case 'Pending': return swapDeadlineOpen(term, now) ? 'Open' : 'Expired';
    case 'Completed':
    case 'Approved': return 'Completed';
    case 'Withdrawn': return 'Withdrawn';
    case 'Expired': return 'Expired';
    default: return null;
  }
}

function groupKey(value) {
  const text = String(value ?? '').trim();
  return /^\d+$/.test(text) ? String(Number(text)) : text;
}

function courseCodeSet(courses) {
  const codes = (courses || []).map(entry => entry.course?.courseCode?.trim().toUpperCase());
  if (!codes.length || codes.some(code => !code)) return null;
  return new Set(codes);
}

const sameSet = (a, b) => a.size === b.size && [...a].every(code => b.has(code));

// A group's timetable comes from the published standard template for the request's term
// whose subjects exactly match the request's registered subjects (the REQ 34 rule).
function groupDetails(groupNumber, role, { termId, subjects, templates }) {
  const candidates = templates.filter(template => idOf(template.term) === termId &&
    groupKey(template.groupNumber) === groupNumber);
  const matching = subjects
    ? candidates.filter(template => {
      const codes = courseCodeSet(template.courses);
      return codes && sameSet(codes, subjects);
    })
    : candidates.length === 1 ? candidates : [];
  const template = matching.sort((a, b) => idOf(a).localeCompare(idOf(b)))[0];
  if (!template) return { groupNumber, role, schedule: null };
  const calendar = resolveCalendar(template);
  if (calendar.issues.length) return { groupNumber, role, schedule: null };
  return {
    groupNumber, role,
    schedule: { courseCodes: [...courseCodeSet(template.courses)].sort(), events: calendar.events, daysOff: calendar.daysOff }
  };
}

// Builds the response item for one request. Never includes the other student's identity:
// not the requester (when the viewer completed it) and not the completer (when the viewer submitted it).
function historyItem(request, { viewerStudentId, term, requestSchedule, templates = [], now = new Date() }) {
  const status = displayStatus(request, term, now);
  if (!status) return null;
  const relation = idOf(request.student) === idOf(viewerStudentId) ? 'Submitted' : 'CompletedByYou';
  const termId = idOf(request.term);
  const currentGroup = groupKey(request.currentGroup);
  const desiredGroups = [...new Set((request.desiredGroups || []).map(groupKey).filter(Boolean))]
    .filter(group => group !== currentGroup);
  // The requester's schedule is used only when it really belongs to this request.
  const schedule = requestSchedule && idOf(requestSchedule.student) === idOf(request.student) &&
    idOf(requestSchedule.term) === termId ? requestSchedule : null;
  const subjects = schedule ? courseCodeSet(schedule.courses) : null;

  // After a REQ 37 completion the requester's schedule holds the group they moved into,
  // which is also the group the completing student left.
  let outcome = null;
  if (status === 'Completed') {
    const exchanged = schedule ? groupKey(schedule.groupNumber) : '';
    const knownExchange = desiredGroups.includes(exchanged) ? exchanged : null;
    outcome = relation === 'Submitted'
      ? { fromGroup: currentGroup || null, toGroup: knownExchange }
      : { fromGroup: knownExchange, toGroup: currentGroup || null };
  }

  const context = { termId, subjects, templates };
  return {
    id: idOf(request._id),
    relation,
    status,
    term: term ? { termCode: term.termCode, year: term.year, season: term.season, swapDeadline: term.swapDeadline || null } : null,
    currentGroup: currentGroup || null,
    desiredGroups,
    courseCodes: subjects ? [...subjects].sort() : [],
    submittedAt: request.submittedAt || null,
    resolvedAt: status === 'Open' ? null : request.resolvedAt || null,
    // Only the owner sees notes on their own request (e.g. why it was closed automatically).
    note: relation === 'Submitted' ? request.responseNote || null : null,
    outcome,
    groups: [
      ...(currentGroup ? [groupDetails(currentGroup, 'Current', context)] : []),
      ...desiredGroups.map(group => groupDetails(group, 'Desired', context))
    ]
  };
}

function activityDate(item) {
  const value = item.relation === 'CompletedByYou' ? item.resolvedAt || item.submittedAt : item.submittedAt;
  const time = value ? new Date(value).getTime() : 0;
  return Number.isNaN(time) ? 0 : time;
}

const sortHistory = items => items.sort((a, b) => activityDate(b) - activityDate(a) || b.id.localeCompare(a.id));

module.exports = { historyStatuses, displayStatus, historyItem, sortHistory, groupKey };
