
const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');
const {
  createInAppNotification
} = require('./notificationService');

const OPEN_ADVISING_STATUSES = [
  'Not Started',
  'Draft',
  'Reopened',
  'ReadyForReview',
  'ChangeRequestPending',
  'PendingApproval',
  'AwaitingPaymentChoice',
  'Deferred',
  'ReadyToProcess'
];

async function runAdvisingDeadlineReminders() {
  const now = new Date();
  const reminderWindowEnd = new Date(
    now.getTime() + 24 * 60 * 60 * 1000
  );

  const terms = await AcademicTerm.find({
    advisingDeadline: {
      $gt: now,
      $lte: reminderWindowEnd
    }
  }).select('_id termCode');

  for (const term of terms) {
    const schedules = await Schedule.find({
      term: term._id,
      scheduleType: 'Advising',
      status: { $in: OPEN_ADVISING_STATUSES }
    }).populate({
      path: 'student',
      match: { studentType: 'Advising' },
      populate: {
        path: 'user',
        select: '_id'
      }
    });

    for (const schedule of schedules) {
      const studentUser = schedule.student?.user;

      if (!studentUser?._id) continue;

      const existingReminder = await Notification.exists({
        recipient: studentUser._id,
        type: 'AdvisingDeadlineReminder',
        relatedEntityType: 'Schedule',
        relatedEntityId: schedule._id
      });

      if (existingReminder) continue;

      await createInAppNotification({
        recipient: studentUser._id,
        type: 'AdvisingDeadlineReminder',
        title: 'Advising deadline approaching',
        message: `Your advising schedule for ${term.termCode} is still open. Please complete it before the advising deadline.`,
        relatedEntityType: 'Schedule',
        relatedEntityId: schedule._id
      });
    }
  }
}

module.exports = { runAdvisingDeadlineReminders };
