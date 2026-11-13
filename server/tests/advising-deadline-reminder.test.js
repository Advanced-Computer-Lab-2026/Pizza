
const assert = require('node:assert/strict');
const { test } = require('node:test');

const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const Notification = require('../models/Notification');

const {
  runAdvisingDeadlineReminders
} = require('../services/advisingDeadlineReminder');

function setupMocks({ schedules = [], existingReminder = false } = {}) {
  const originalTermFind = AcademicTerm.find;
  const originalScheduleFind = Schedule.find;
  const originalNotificationExists = Notification.exists;
  const originalNotificationCreate = Notification.create;

  const calls = {
    termQuery: null,
    scheduleQuery: null,
    populateOptions: null,
    notifications: [],
    reminderQueries: []
  };

  AcademicTerm.find = query => {
    calls.termQuery = query;

    return {
      select: async () => [
        {
          _id: 'term-1',
          termCode: 'Fall 2026'
        }
      ]
    };
  };

  Schedule.find = query => {
    calls.scheduleQuery = query;

    return {
      populate: async options => {
        calls.populateOptions = options;
        return schedules;
      }
    };
  };

  Notification.exists = async query => {
    calls.reminderQueries.push(query);
    return existingReminder;
  };

  Notification.create = async data => {
    calls.notifications.push(data);
    return data;
  };

  return {
    calls,
    restore() {
      AcademicTerm.find = originalTermFind;
      Schedule.find = originalScheduleFind;
      Notification.exists = originalNotificationExists;
      Notification.create = originalNotificationCreate;
    }
  };
}

test('notifies students with open advising schedules', async () => {
  const mocks = setupMocks({
    schedules: [
      {
        _id: 'schedule-1',
        student: {
          user: { _id: 'student-user-1' }
        }
      }
    ]
  });

  try {
    await runAdvisingDeadlineReminders();

    assert.equal(mocks.calls.notifications.length, 1);
    assert.equal(
      mocks.calls.notifications[0].recipient,
      'student-user-1'
    );
    assert.equal(
      mocks.calls.notifications[0].type,
      'AdvisingDeadlineReminder'
    );
    assert.equal(
      mocks.calls.notifications[0].relatedEntityId,
      'schedule-1'
    );
  } finally {
    mocks.restore();
  }
});

test('queries only open advising schedule statuses', async () => {
  const mocks = setupMocks();

  try {
    await runAdvisingDeadlineReminders();

    assert.equal(mocks.calls.scheduleQuery.scheduleType, 'Advising');

    assert.deepEqual(
      mocks.calls.scheduleQuery.status.$in,
      [
        'Not Started',
        'Draft',
        'Reopened',
        'ReadyForReview',
        'ChangeRequestPending',
        'PendingApproval',
        'AwaitingPaymentChoice',
        'Deferred',
        'ReadyToProcess'
      ]
    );

    assert.equal(
      mocks.calls.scheduleQuery.status.$in.includes('Processed'),
      false
    );
  } finally {
    mocks.restore();
  }
});

test('only populates Advising students', async () => {
  const mocks = setupMocks();

  try {
    await runAdvisingDeadlineReminders();

    assert.deepEqual(
      mocks.calls.populateOptions.match,
      { studentType: 'Advising' }
    );
  } finally {
    mocks.restore();
  }
});

test('does not notify when a schedule has no matching student account', async () => {
  const mocks = setupMocks({
    schedules: [
      {
        _id: 'schedule-1',
        student: null
      }
    ]
  });

  try {
    await runAdvisingDeadlineReminders();

    assert.equal(mocks.calls.notifications.length, 0);
  } finally {
    mocks.restore();
  }
});

test('does not create duplicate reminders', async () => {
  const mocks = setupMocks({
    schedules: [
      {
        _id: 'schedule-1',
        student: {
          user: { _id: 'student-user-1' }
        }
      }
    ],
    existingReminder: true
  });

  try {
    await runAdvisingDeadlineReminders();

    assert.equal(mocks.calls.reminderQueries.length, 1);
    assert.equal(mocks.calls.notifications.length, 0);
  } finally {
    mocks.restore();
  }
});

test('checks only deadlines within the next 24 hours', async () => {
  const mocks = setupMocks();

  try {
    await runAdvisingDeadlineReminders();

    const deadlineFilter = mocks.calls.termQuery.advisingDeadline;

    assert.ok(deadlineFilter.$gt instanceof Date);
    assert.ok(deadlineFilter.$lte instanceof Date);

    const difference =
      deadlineFilter.$lte.getTime() - deadlineFilter.$gt.getTime();

    assert.equal(difference, 24 * 60 * 60 * 1000);
  } finally {
    mocks.restore();
  }
});
