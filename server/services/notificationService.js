
const Notification = require('../models/Notification');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');

// Creates one in-app notification for a user.
async function createInAppNotification({
  recipient,
  type,
  title,
  message,
  relatedEntityType,
  relatedEntityId,
  dedupeKey
}, session = null) {
  if (!recipient) return null;

  const data = { recipient, type, channel: 'InApp', title, message,
    ...(relatedEntityType && { relatedEntityType }), ...(relatedEntityId && { relatedEntityId }), ...(dedupeKey && { dedupeKey }) };
  if (session) {
    const [notification] = await Notification.create([data], { session });
    return notification;
  }
  try {
    return await Notification.create(data);
  } catch (error) {
    // A notification failure must not undo an already completed operation.
    console.error('Could not create in-app notification:', error.message);
    return null;
  }
}

// Notifies all active coordinators.
async function notifyActiveCoordinators(notification, session = null) {
  try {
    const query = User.find({ role: 'Coordinator', accountStatus: 'Active' }).select('_id');
    if (session) query.session(session);
    const coordinators = await query.lean();
    const sent = [];
    // MongoDB operations on a shared transaction session run sequentially.
    for (const coordinator of coordinators) {
      sent.push(await createInAppNotification({ ...notification, recipient: coordinator._id }, session));
    }
    return sent;
  } catch (error) {
    if (session) throw error;
    console.error('Could not notify coordinators:', error.message);
    return [];
  }
}

async function notifyAssignedAdvisor(student, notification, session) {
  if (!student.assignedAdvisor) return;
  const advisor = await User.findOne({ _id: student.assignedAdvisor, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true })
    .select('_id').session(session).lean();
  if (advisor) await createInAppNotification({ ...notification, recipient: advisor._id }, session);
}

async function notifyAdvisingStudent(studentId, notification, session) {
  const student = await StudentProfile.findOne({ _id: studentId, studentType: 'Advising' }).select('user').session(session).lean();
  return createInAppNotification({ ...notification, recipient: student?.user }, session);
}

module.exports = {
  createInAppNotification,
  notifyActiveCoordinators,
  notifyAssignedAdvisor,
  notifyAdvisingStudent
};
