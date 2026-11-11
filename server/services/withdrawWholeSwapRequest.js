const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const { WholeSwapRequest } = require('../models/Request');
const { swapDeadlineOpen } = require('./swapDeadline');

// REQ 39: a normal student withdraws their own Open whole-schedule swap request.
// Completed, Withdrawn and Expired requests cannot be withdrawn. An open request whose term's
// swap deadline has passed is Expired (the same rule REQ 38 uses to display it).
// Withdrawal changes only the request; the processed schedule is untouched (see REQ 35).

const messages = {
  withdrawn: 'Your whole-schedule swap request has been withdrawn.',
  notFound: 'Swap request not found.',
  completed: 'This swap request has already been completed and cannot be withdrawn.',
  alreadyWithdrawn: 'This swap request has already been withdrawn.',
  expired: 'This swap request has expired because the swap deadline has passed. It cannot be withdrawn.',
  notOpen: 'Only an open swap request can be withdrawn.'
};

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

// Why a stored request can no longer be withdrawn, or null while it is still open.
function withdrawBlocker(request, term, now = new Date()) {
  switch (request.status) {
    case 'Pending': return swapDeadlineOpen(term, now) ? null : messages.expired;
    case 'Completed':
    case 'Approved': return messages.completed;
    case 'Withdrawn': return messages.alreadyWithdrawn;
    case 'Expired': return messages.expired;
    default: return messages.notOpen;
  }
}

async function withdrawWholeSwapRequest({ requestId, userId, now = new Date() }) {
  if (!mongoose.isValidObjectId(requestId)) fail(400, 'Invalid swap request ID.');

  const student = await StudentProfile.findOne({ user: userId }).select('_id studentType').lean();
  if (!student || student.studentType !== 'Normal') fail(403, 'Only normal students can withdraw whole-schedule swap requests.');

  // Another student's request is reported exactly like a missing one, so its existence is not revealed.
  const owned = { _id: requestId, student: student._id };
  const request = await WholeSwapRequest.findOne(owned).select('_id status term').lean();
  if (!request) fail(404, messages.notFound);

  const term = await AcademicTerm.findById(request.term).select('swapDeadline').lean();
  const blocker = withdrawBlocker(request, term, now);
  if (blocker) fail(409, blocker);

  // A single conditional write: only a request that is still Pending changes, so a repeated
  // withdrawal or a concurrent REQ 37 completion cannot both succeed.
  const withdrawn = await WholeSwapRequest.findOneAndUpdate(
    { ...owned, status: 'Pending' },
    { $set: { status: 'Withdrawn', resolvedAt: now, resolvedBy: userId } },
    { returnDocument: 'after' }
  ).select('_id status resolvedAt').lean();

  if (!withdrawn) {
    const latest = await WholeSwapRequest.findOne(owned).select('status').lean();
    fail(409, latest ? withdrawBlocker(latest, term, now) || messages.notOpen : messages.notFound);
  }

  return {
    message: messages.withdrawn,
    request: { id: String(withdrawn._id), status: 'Withdrawn', resolvedAt: withdrawn.resolvedAt }
  };
}

module.exports = { withdrawWholeSwapRequest, withdrawBlocker, messages };
