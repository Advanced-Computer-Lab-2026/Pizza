const { resolveCalendar } = require('./scheduleView');

const idOf = value => String(value?._id || value || '');
const processedStatuses = new Set(['Processed', 'ScheduleAssigned', 'SwapRequestOpen']);

function courseCodeSet(schedule) {
  const entries = schedule?.courses || [];
  if (!entries.length) return null;
  const codes = entries.map(entry => entry.course?.courseCode?.trim().toUpperCase());
  if (codes.some(code => !code) || new Set(codes).size !== codes.length) return null;
  return new Set(codes);
}

// REQ 35: the assignment snapshot stored on a request (course, offering and every slot).
function scheduleSnapshot(schedule) {
  return (schedule?.courses || []).map(entry => ({
    course: idOf(entry.course), offering: idOf(entry.offering),
    lectureSlotId: entry.lectureSlotId || undefined,
    tutorialSlotId: entry.tutorialSlotId || undefined,
    labSlotId: entry.labSlotId || undefined
  }));
}

const snapshotKey = entries => entries.map(entry => [idOf(entry.course), idOf(entry.offering),
  entry.lectureSlotId || '', entry.tutorialSlotId || '', entry.labSlotId || ''].join('|')).sort().join('\n');

// A request is only valid for the exact schedule it was submitted with. Requests created
// before snapshots existed are checked by group and subjects only.
function requestMatchesSchedule(request, requesterSchedule) {
  if (!request.currentCourses?.length) return true;
  return snapshotKey(request.currentCourses) === snapshotKey(scheduleSnapshot(requesterSchedule));
}

function eligibleOpenRequest(request, requesterSchedule, viewerSchedule, viewerStudentId) {
  if (request.requestType !== 'WholeSwap' || request.status !== 'Pending') return false;
  if (idOf(request.student) === idOf(viewerStudentId)) return false;
  if (!requesterSchedule || !viewerSchedule ||
      requesterSchedule.scheduleType !== 'Normal' || viewerSchedule.scheduleType !== 'Normal' ||
      !processedStatuses.has(requesterSchedule.status) || !processedStatuses.has(viewerSchedule.status) ||
      idOf(requesterSchedule.term) !== idOf(viewerSchedule.term) ||
      idOf(request.term) !== idOf(viewerSchedule.term) ||
      idOf(request.currentSchedule) !== idOf(requesterSchedule) ||
      String(request.currentGroup) !== String(requesterSchedule.groupNumber) ||
      !Number.isSafeInteger(viewerSchedule.groupNumber) ||
      !request.desiredGroups?.some(group => String(group) === String(viewerSchedule.groupNumber)) ||
      !requestMatchesSchedule(request, requesterSchedule)) return false;
  const theirs = courseCodeSet(requesterSchedule);
  const mine = courseCodeSet(viewerSchedule);
  if (!theirs || !mine || theirs.size !== mine.size || [...theirs].some(code => !mine.has(code))) return false;
  return resolveCalendar(requesterSchedule).issues.length === 0 &&
    resolveCalendar(viewerSchedule).issues.length === 0;
}

function publicOpenRequest(request, schedule) {
  const calendar = resolveCalendar(schedule);
  return {
    id: idOf(request._id),
    currentGroup: schedule.groupNumber,
    desiredGroups: [...new Set(request.desiredGroups.map(String))],
    courseCodes: [...courseCodeSet(schedule)].sort(),
    schedule: calendar
  };
}

module.exports = { eligibleOpenRequest, publicOpenRequest, scheduleSnapshot };
