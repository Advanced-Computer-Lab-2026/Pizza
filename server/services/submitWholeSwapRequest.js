const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const StudentProfile = require('../models/StudentProfile');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { WholeSwapRequest } = require('../models/Request');
const { resolveCalendar } = require('./scheduleView');
const { eligibleDestinations } = require('./scheduleSwapDestinations');
const { scheduleSnapshot } = require('./scheduleSwapOpenRequests');
const { swapDeadlineOpen, swapDeadlinePassedMessage } = require('./swapDeadline');
const { getCurrentTerm } = require('../utils/currentTerm');
const notifications = require('./notificationService');

// REQ 35: a normal student submits one whole-schedule swap request for the current term.
// The current group and complete current schedule come from the processed record; the student
// chooses only the desired groups, each of which must be a REQ 34 eligible destination.

// Same processed states in which REQ 34 offers destination groups.
const submittableStatuses = new Set(['Processed', 'ScheduleAssigned', 'SwapRequestOpen']);
const MAX_DESIRED_GROUPS = 50;

const messages = {
  activeRequest: 'You already have an open whole-schedule swap request. Only one active request is allowed.',
  swapCompleted: 'You have already completed a whole-schedule swap this term.',
  unavailable: 'Your processed standard schedule is not available yet.'
};

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

// Desired groups are whole group numbers (numbers or digit strings), at least one, no repeats.
function parseDesiredGroups(value) {
  if (!Array.isArray(value) || value.length === 0) fail(400, 'Select at least one desired group.');
  if (value.length > MAX_DESIRED_GROUPS) fail(400, 'Too many desired groups were selected.');
  const groups = value.map(item => {
    const number = typeof item === 'string' && /^\d+$/.test(item.trim()) ? Number(item.trim()) : item;
    if (!Number.isSafeInteger(number) || number < 1) fail(400, 'Desired groups must be valid group numbers.');
    return number;
  });
  if (new Set(groups).size !== groups.length) fail(400, 'Each desired group can be selected only once.');
  return groups.sort((a, b) => a - b);
}

// Whether a submission is currently possible, for the REQ 34/35 page.
function submissionState({ term, activeRequest, now = new Date() }) {
  if (!swapDeadlineOpen(term, now)) return { canSubmit: false, reason: swapDeadlinePassedMessage };
  if (activeRequest) return { canSubmit: false, reason: messages.activeRequest };
  return { canSubmit: true, reason: null };
}

const populate = query => query.populate([
  { path: 'courses.course', select: 'courseCode title' },
  { path: 'courses.offering', select: 'course term isPublished slots' }
]);

async function submitWholeSwapRequest({ userId, desiredGroups }) {
  const groups = parseDesiredGroups(desiredGroups);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const now = new Date();
      const student = await StudentProfile.findOne({ user: userId }).session(session);
      if (!student || student.studentType !== 'Normal') fail(403, 'Only normal students can submit whole-schedule swap requests.');

      const term = await getCurrentTerm(session);
      if (!term) fail(409, 'No current academic term has been configured.');
      if (!swapDeadlineOpen(term, now)) fail(409, swapDeadlinePassedMessage);

      const schedule = await populate(Schedule.findOne({ student: student._id, term: term._id }).session(session));
      if (!schedule || schedule.scheduleType !== 'Normal') fail(409, messages.unavailable);
      if (schedule.status === 'SwapCompleted') fail(409, messages.swapCompleted);
      if (!submittableStatuses.has(schedule.status) || !Number.isSafeInteger(schedule.groupNumber)) fail(409, messages.unavailable);
      if (resolveCalendar(schedule).issues.length) {
        fail(409, 'Your current schedule has incomplete or conflicting meetings. Contact the scheduling office.');
      }

      if (await WholeSwapRequest.exists({ student: student._id, term: term._id, status: 'Pending' }).session(session)) {
        fail(409, messages.activeRequest);
      }
      if (groups.includes(schedule.groupNumber)) fail(400, 'Your current group cannot be a desired group.');

      const templates = await populate(ScheduleTemplate.find({ term: term._id, status: 'Published' }).session(session));
      const eligible = new Set(eligibleDestinations(schedule, templates).map(group => group.groupNumber));
      const invalid = groups.filter(group => !eligible.has(group));
      if (invalid.length) {
        fail(409, `${invalid.map(group => `Group ${group}`).join(', ')} ${invalid.length === 1 ? 'is not an eligible destination' : 'are not eligible destinations'} for your registered subjects in this term.`);
      }

      // Writing the schedule makes concurrent submissions (and a concurrent REQ 37 completion)
      // conflict, so only one of them can commit against this version of the schedule.
      const locked = await Schedule.updateOne(
        { _id: schedule._id, version: schedule.version, status: schedule.status, groupNumber: schedule.groupNumber },
        { $set: { lastUpdatedBy: userId } },
        { session }
      );
      if (locked.matchedCount !== 1) fail(409, 'Your schedule changed. Refresh and try again.');

      const [request] = await WholeSwapRequest.create([{
        student: student._id,
        term: term._id,
        status: 'Pending',
        submittedBy: userId,
        submittedAt: now,
        currentSchedule: schedule._id,
        currentGroup: String(schedule.groupNumber),
        desiredGroups: groups.map(String),
        currentCourses: scheduleSnapshot(schedule)
      }], { session });
      await notifications.createInAppNotification({
        recipient: userId, type: 'WholeSwapOpened', title: 'Schedule swap request open',
        message: `Your group swap request for ${term.termCode} is open. Open Swaps to check its status.`,
        relatedEntityType: 'WholeSwapRequest', relatedEntityId: request._id
      }, session);

      return {
        message: 'Your whole-schedule swap request has been submitted.',
        request: {
          id: String(request._id),
          status: 'Open',
          currentGroup: request.currentGroup,
          desiredGroups: request.desiredGroups,
          submittedAt: request.submittedAt,
          term: { termCode: term.termCode, year: term.year, season: term.season, swapDeadline: term.swapDeadline }
        }
      };
    });
  } catch (error) {
    // The unique index for active requests is the final guard against a duplicate.
    if (error?.code === 11000) fail(409, messages.activeRequest);
    throw error;
  } finally {
    await session.endSession();
  }
}

module.exports = { submitWholeSwapRequest, submissionState, parseDesiredGroups, messages };
