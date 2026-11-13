
const assert = require('node:assert/strict');
const { test, mock } = require('node:test');

const Notification = require('../models/Notification');
const User = require('../models/User');
const {
  createInAppNotification,
  notifyActiveCoordinators
} = require('../services/notificationService');

test('creates an in-app notification with the correct details', async () => {
  const originalCreate = Notification.create;
  let savedNotification;

  Notification.create = async data => {
    savedNotification = data;
    return data;
  };

  try {
    const result = await createInAppNotification({
      recipient: '507f1f77bcf86cd799439011',
      type: 'AdvisorAssigned',
      title: 'New student assigned',
      message: 'A student has been assigned to you.',
      relatedEntityType: 'StudentProfile',
      relatedEntityId: '507f1f77bcf86cd799439012'
    });

    assert.equal(result, savedNotification);
    assert.equal(savedNotification.channel, 'InApp');
    assert.equal(savedNotification.type, 'AdvisorAssigned');
    assert.equal(savedNotification.recipient, '507f1f77bcf86cd799439011');
    assert.equal(savedNotification.relatedEntityType, 'StudentProfile');
  } finally {
    Notification.create = originalCreate;
  }
});

test('does not create a notification without a recipient', async () => {
  const originalCreate = Notification.create;
  let called = false;

  Notification.create = async () => {
    called = true;
  };

  try {
    const result = await createInAppNotification({
      type: 'Test',
      message: 'Test notification'
    });

    assert.equal(result, null);
    assert.equal(called, false);
  } finally {
    Notification.create = originalCreate;
  }
});

test('notifies every active coordinator', async () => {
  const originalFind = User.find;
  const originalCreate = Notification.create;
  const recipients = [];

  User.find = () => ({
    select: () => ({
      lean: async () => [
        { _id: 'coordinator-1' },
        { _id: 'coordinator-2' }
      ]
    })
  });

  Notification.create = async data => {
    recipients.push(data.recipient);
    return data;
  };

  try {
    await notifyActiveCoordinators({
      type: 'SlotChangeSubmitted',
      title: 'New slot-change request',
      message: 'A student submitted a request.'
    });

    assert.deepEqual(recipients, ['coordinator-1', 'coordinator-2']);
  } finally {
    User.find = originalFind;
    Notification.create = originalCreate;
  }
});
