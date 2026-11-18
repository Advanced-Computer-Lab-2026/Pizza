
const Notification = require('../models/Notification');
const User = require('../models/User');

// Creates one in-app notification for a user.
async function createInAppNotification({
  recipient,
  type,
  title,
  message,
  relatedEntityType,
  relatedEntityId
}) {
  if (!recipient) return null;

  try {
    return await Notification.create({
      recipient,
      type,
      channel: 'InApp',
      title,
      message,
      ...(relatedEntityType && { relatedEntityType }),
      ...(relatedEntityId && { relatedEntityId })
    });
  } catch (error) {
    // A notification failure must not undo an already completed operation.
    console.error('Could not create in-app notification:', error.message);
    return null;
  }
}

// Notifies all active coordinators.
async function notifyActiveCoordinators(notification) {
  try {
    const coordinators = await User.find({
      role: 'Coordinator',
      accountStatus: 'Active'
    }).select('_id').lean();

    return await Promise.all(
      coordinators.map(coordinator =>
        createInAppNotification({
          ...notification,
          recipient: coordinator._id
        })
      )
    );
  } catch (error) {
    console.error('Could not notify coordinators:', error.message);
    return [];
  }
}

module.exports = {
  createInAppNotification,
  notifyActiveCoordinators
};
