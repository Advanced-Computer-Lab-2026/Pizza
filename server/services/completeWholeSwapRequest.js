
const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const { WholeSwapRequest } = require('../models/Request');
const { resolveCalendar } = require('./scheduleView');
const { eligibleOpenRequest } = require('./scheduleSwapOpenRequests');
const { getCurrentTerm } = require('../utils/currentTerm');
const { swapDeadlineOpen, swapDeadlinePassedMessage } = require('./swapDeadline');
const notifications = require('./notificationService');

// Recorded on the completing student's own open request, which no longer matches their group.
const supersededNote = 'Closed automatically because you completed another student\'s whole-schedule swap request and moved to a new group.';

// Group assignment = group number and the standard template it came from (REQ 30).
function groupUpdate(group, template) {
  return template
    ? { $set: { groupNumber: group, scheduleTemplate: template } }
    : { $set: { groupNumber: group }, $unset: { scheduleTemplate: '' } };
}

const slotFields = ['lectureSlotId', 'tutorialSlotId', 'labSlotId'];

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

const idOf = value => String(value?._id || value || '');

function codeOf(entry) {
  return entry.course.courseCode.trim().toUpperCase();
}

function swappedCourses(target, source) {
  const sourceByCode = new Map(
    source.courses.map(entry => [codeOf(entry), entry])
  );

  return target.courses.map(entry => {
    const other = sourceByCode.get(codeOf(entry));

    if (!other) {
      fail(409, 'Registered subjects do not match.');
    }

    const result = {
      _id: entry._id,
      course: idOf(entry.course),
      offering: idOf(entry.offering),
      category: entry.category
    };

    for (const field of slotFields) {
      result[field] = other[field] || undefined;
    }

    return result;
  });
}


function calendarAfterSwap(schedule, newCourses, newGroup) {
  const originalByCourseId = new Map(
    schedule.courses.map(entry => [
      idOf(entry.course),
      entry
    ])
  );

  const populatedCourses = newCourses.map(entry => {
    const original = originalByCourseId.get(
      idOf(entry.course)
    );

    if (!original) {
      fail(409, 'Registered subjects changed during the swap.');
    }

    return {
      ...entry,
      course: original.course,
      offering: original.offering
    };
  });

  return resolveCalendar({
    term: schedule.term,
    courses: populatedCourses,
    groupNumber: newGroup
  });
}



  
async function completeWholeSwapRequest({ requestId, userId }) {
  if (!mongoose.isValidObjectId(requestId)) {
    fail(400, 'Invalid swap request ID.');
  }

  const session = await mongoose.startSession();

  try {
    return await session.withTransaction(async () => {
      const now = new Date();

const currentTerm = await getCurrentTerm(session);
      if (!currentTerm) {
        fail(409, 'No current term is configured.');
      }

      const term = await AcademicTerm.findById(currentTerm._id)
        .session(session);

      if (!swapDeadlineOpen(term, now)) {
        fail(409, swapDeadlinePassedMessage);
      }

      const viewer = await StudentProfile.findOne({
        user: userId,
        studentType: 'Normal'
      }).session(session);

      if (!viewer) {
        fail(403, 'Only normal students can complete swaps.');
      }

      const request = await WholeSwapRequest.findOne({
        _id: requestId,
        term: term._id,
        status: 'Pending'
      }).session(session);

      if (!request) {
        fail(409, 'This request is no longer available.');
      }

      const requester = await StudentProfile.findOne({
        _id: request.student,
        studentType: 'Normal'
      }).session(session);

      if (!requester) {
        fail(409, 'Requester is not eligible.');
      }

      const populate = query => query.populate([
        { path: 'courses.course', select: 'courseCode title' },
        { path: 'courses.offering', select: 'course term isPublished slots' }
      ]);

      const viewerSchedule = await populate(
        Schedule.findOne({
          student: viewer._id,
          term: term._id
        }).session(session)
      );

      const requesterSchedule = await populate(
        Schedule.findOne({
          student: requester._id,
          term: term._id
        }).session(session)
      );

      if (!eligibleOpenRequest(
        request,
        requesterSchedule,
        viewerSchedule,
        viewer._id
      )) {
        fail(409, 'The swap is no longer eligible.');
      }

      const viewerCourses = swappedCourses(
        viewerSchedule,
        requesterSchedule
      );

      const requesterCourses = swappedCourses(
        requesterSchedule,
        viewerSchedule
      );

      const viewerGroup = requesterSchedule.groupNumber;
      const requesterGroup = viewerSchedule.groupNumber;

      const viewerAfter = calendarAfterSwap(
        viewerSchedule,
        viewerCourses,
        viewerGroup
      );

      const requesterAfter = calendarAfterSwap(
        requesterSchedule,
        requesterCourses,
        requesterGroup
      );

      if (viewerAfter.issues.length || requesterAfter.issues.length) {
        fail(409, 'The exchanged schedules would be invalid.');
      }
      if (!swapDeadlineOpen(term)) {
        fail(409, swapDeadlinePassedMessage);
      }

      // Each student takes the other's group number and template link with the slots.
      const viewerAssignment = groupUpdate(viewerGroup, requesterSchedule.scheduleTemplate);
      const requesterAssignment = groupUpdate(requesterGroup, viewerSchedule.scheduleTemplate);

      const first = await Schedule.updateOne({
        _id: viewerSchedule._id,
        version: viewerSchedule.version
      }, {
        $set: {
          ...viewerAssignment.$set,
          courses: viewerCourses,
          status: 'SwapCompleted',
          lastUpdatedBy: userId
        },
        ...(viewerAssignment.$unset && { $unset: viewerAssignment.$unset }),
        $inc: { version: 1 }
      }, { session });

      if (first.modifiedCount !== 1) {
        fail(409, 'Your schedule changed. Refresh and try again.');
      }

      const second = await Schedule.updateOne({
        _id: requesterSchedule._id,
        version: requesterSchedule.version
      }, {
        $set: {
          ...requesterAssignment.$set,
          courses: requesterCourses,
          status: 'SwapCompleted',
          lastUpdatedBy: userId
        },
        ...(requesterAssignment.$unset && { $unset: requesterAssignment.$unset }),
        $inc: { version: 1 }
      }, { session });

      if (second.modifiedCount !== 1) {
        fail(409, 'The requester schedule changed.');
      }

      const completed = await WholeSwapRequest.updateOne({
        _id: request._id,
        status: 'Pending'
      }, {
        $set: {
          status: 'Completed',
          resolvedAt: now,
          resolvedBy: userId
        }
      }, { session });

      if (completed.modifiedCount !== 1) {
        fail(409, 'This request has already been completed.');
      }

      // The completing student's own open request (REQ 35) pointed at the group they just
      // left, so it can no longer be valid. Close it in the same transaction.
      await WholeSwapRequest.updateMany({
        student: viewer._id,
        term: term._id,
        status: 'Pending',
        _id: { $ne: request._id }
      }, {
        $set: {
          status: 'Withdrawn',
          resolvedAt: now,
          resolvedBy: userId,
          responseNote: supersededNote
        }
      }, { session });

      for (const [recipient, group] of [[userId, viewerGroup], [requester.user, requesterGroup]]) {
        await notifications.createInAppNotification({
          recipient, type: 'WholeSwapCompleted', title: 'Schedule swap completed',
          message: `Your group swap for ${term.termCode} is complete. You are now in group ${group}. Open Weekly schedule to see your updated timetable.`,
          relatedEntityType: 'WholeSwapRequest', relatedEntityId: request._id
        }, session);
      }
      return {
        message: 'Whole-schedule swap completed successfully.',
        newGroup: viewerGroup
      };
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { completeWholeSwapRequest };
