const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const RequestHistory = require('../models/RequestHistory');
const { SlotChangeRequest } = require('../models/Request');
const transaction = require('./transactions');
const notifications = require('./notificationService');

// REQ 42: an advising student withdraws their own Pending slot-change request (REQ 40).
// Only a Pending request may be withdrawn; an Approved, Rejected or Withdrawn request cannot be
// withdrawn again. Withdrawal changes only the request: the schedule and seat counts are untouched,
// because a pending request never moved the student (see REQ 40 and REQ 48).

const messages = {
  withdrawn: 'Your slot-change request has been withdrawn. Your assigned group is unchanged.',
  notFound: 'Slot-change request not found.',
  approved: 'This slot-change request has already been approved and cannot be withdrawn.',
  rejected: 'This slot-change request has already been rejected and cannot be withdrawn.',
  alreadyWithdrawn: 'This slot-change request has already been withdrawn.',
  notPending: 'Only a pending slot-change request can be withdrawn.'
};

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Why a stored request can no longer be withdrawn, or null while it is still Pending.
function withdrawBlocker(request) {
  switch (request?.status) {
    case 'Pending': return null;
    case 'Approved': return messages.approved;
    case 'Rejected': return messages.rejected;
    case 'Withdrawn': return messages.alreadyWithdrawn;
    default: return messages.notPending;
  }
}

async function withdrawSlotChangeRequest({ requestId, userId, now = new Date() }) {
  if (typeof requestId !== 'string' || !mongoose.isObjectIdOrHexString(requestId)) fail(400, 'Invalid slot-change request ID.');

  const student = await StudentProfile.findOne({ user: userId, studentType: 'Advising' })
    .select('_id studentId assignedAdvisor').lean();
  if (!student) fail(403, 'Only advising students can withdraw slot-change requests.');
  // Return the same result for another student's request and a missing one.
  const owned = { _id: requestId, student: student._id };
  return transaction(async session => {
    const request = await SlotChangeRequest.findOne(owned).select('_id status').session(session).lean();
    if (!request) fail(404, messages.notFound);
    const blocker = withdrawBlocker(request);
    if (blocker) fail(409, blocker);

    // A single conditional write: only a request that is still Pending changes, so a repeated
    // withdrawal or a concurrent staff decision (REQ 48) cannot both succeed.
    const withdrawn = await SlotChangeRequest.findOneAndUpdate(
      { ...owned, status: 'Pending' },
      { $set: { status: 'Withdrawn', resolvedAt: now, resolvedBy: userId } },
      { returnDocument: 'after', session }
    ).select('_id status resolvedAt').lean();
    if (!withdrawn) {
      const latest = await SlotChangeRequest.findOne(owned).select('status').session(session).lean();
      fail(409, latest ? withdrawBlocker(latest) || messages.notPending : messages.notFound);
    }

    await RequestHistory.create([{ request: withdrawn._id, action: 'SlotChangeWithdrawn',
      oldStatus: 'Pending', newStatus: 'Withdrawn', performedBy: userId }], { session });
    await notifications.notifyAssignedAdvisor(student, {
      type: 'SlotChangeWithdrawn', title: 'Slot-change request withdrawn',
      message: `Student ${student.studentId} withdrew a pending slot-change request.`,
      relatedEntityType: 'SlotChangeRequest', relatedEntityId: withdrawn._id
    }, session);

    return {
      message: messages.withdrawn,
      request: { id: String(withdrawn._id), status: 'Withdrawn', resolvedAt: withdrawn.resolvedAt }
    };
  });
}

module.exports = { withdrawSlotChangeRequest, withdrawBlocker, messages };
