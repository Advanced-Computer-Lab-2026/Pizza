
const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const { WholeSwapRequest } = require('../models/Request');
const { resolveCalendar } = require('./scheduleView');
const { eligibleOpenRequest } = require('./scheduleSwapOpenRequests');
const { getCurrentTerm } = require('../utils/currentTerm');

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

      if (!term?.swapDeadline || now > term.swapDeadline) {
        fail(409, 'The swap deadline has passed.');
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
      if (new Date() > term.swapDeadline) {
  fail(409, 'The swap deadline has passed.');
}

      const first = await Schedule.updateOne({
        _id: viewerSchedule._id,
        version: viewerSchedule.version
      }, {
        $set: {
          courses: viewerCourses,
          groupNumber: viewerGroup,
          status: 'SwapCompleted',
          lastUpdatedBy: userId
        },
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
          courses: requesterCourses,
          groupNumber: requesterGroup,
          status: 'SwapCompleted',
          lastUpdatedBy: userId
        },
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
