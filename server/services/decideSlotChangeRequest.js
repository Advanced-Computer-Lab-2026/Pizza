const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const RequestHistory = require('../models/RequestHistory');
const { SlotChangeRequest } = require('../models/Request');
const transaction = require('./transactions');
const { assignCourseSlots } = require('./seatAllocation');
const notifications = require('./notificationService');

const componentFields = { Lecture: 'lectureSlotId', Tutorial: 'tutorialSlotId', Lab: 'labSlotId' };
const idOf = value => String(value?._id || value || '');

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function parseDecision(body) {
  const keys = ['status', 'replacementSlotId', 'responseNote'];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
    Object.keys(body).some(key => !keys.includes(key)) || !['Approved', 'Rejected'].includes(body.status)) {
    fail(400, 'Enter a valid approve or reject decision.');
  }
  if (body.responseNote !== undefined && (typeof body.responseNote !== 'string' || body.responseNote.trim().length > 2000)) {
    fail(400, 'The response note must be text of up to 2,000 characters.');
  }
  const responseNote = body.responseNote?.trim() || '';
  if (body.status === 'Approved') {
    if (typeof body.replacementSlotId !== 'string' || !body.replacementSlotId.trim()) {
      fail(400, 'Select the exact replacement group to approve.');
    }
    return { status: body.status, replacementSlotId: body.replacementSlotId, responseNote };
  }
  if (body.replacementSlotId !== undefined) fail(400, 'A replacement group is only used when approving a request.');
  return { status: body.status, replacementSlotId: null, responseNote };
}

async function decideSlotChangeRequest({ requestId, user, body, now = new Date() }) {
  if (typeof requestId !== 'string' || !mongoose.isObjectIdOrHexString(requestId)) fail(400, 'Invalid slot-change request ID.');
  if (!['Advisor', 'Coordinator'].includes(user?.role)) fail(403, 'You do not have permission for this action.');
  const decision = parseDecision(body);

  return transaction(async session => {
    const request = await SlotChangeRequest.findById(requestId).session(session);
    if (!request) fail(404, 'Slot-change request not found.');

    const studentFilter = { _id: request.student, studentType: 'Advising' };
    if (user.role === 'Advisor') studentFilter.assignedAdvisor = user._id;
    const student = await StudentProfile.findOne(studentFilter)
      .select('_id user')
      .session(session)
      .lean();
    if (!student) fail(404, 'Slot-change request not found.');
    if (request.status !== 'Pending') fail(409, 'Only a pending slot-change request can be decided.');

    if (decision.status === 'Approved') {
      const field = componentFields[request.componentType];
      if (!field) fail(409, 'The request component is no longer valid.');
      const schedule = await Schedule.findOne({ student: student._id, term: request.term, scheduleType: 'Advising' }).session(session);
      if (!schedule || schedule.status !== 'ReadyForReview') fail(409, 'The student schedule is no longer ready for review.');
      const entries = schedule.courses.filter(entry => idOf(entry.course) === idOf(request.course) && idOf(entry.offering) === idOf(request.offering));
      if (entries.length !== 1 || entries[0][field] !== request.fromSlotId) {
        fail(409, 'The student’s current group changed after this request was submitted. Refresh the request and try again.');
      }
      if (decision.replacementSlotId === request.fromSlotId) fail(400, 'Choose a different replacement group.');
      const slots = Object.fromEntries(Object.values(componentFields).map(key => [key, entries[0][key]]));
      slots[field] = decision.replacementSlotId;
      await assignCourseSlots({
        scheduleId: schedule._id, courseId: request.course, expectedVersion: schedule.version,
        slots, session, reviewerId: user._id
      });
    }

    const update = { status: decision.status, resolvedAt: now, resolvedBy: user._id };
    const unset = {};
    if (decision.responseNote) update.responseNote = decision.responseNote;
    else unset.responseNote = 1;
    if (decision.status === 'Approved') update.approvedSlotId = decision.replacementSlotId;
    else unset.approvedSlotId = 1;

    const resolved = await SlotChangeRequest.findOneAndUpdate(
      { _id: request._id, student: student._id, status: 'Pending' },
      { $set: update, ...(Object.keys(unset).length && { $unset: unset }) },
      { returnDocument: 'after', session }
    );
    if (!resolved) fail(409, 'This slot-change request was already decided. Refresh the request list.');

    await RequestHistory.create([{
      request: request._id, action: `SlotChange${decision.status}`, oldStatus: 'Pending', newStatus: decision.status,
      performedBy: user._id, ...(decision.responseNote && { note: decision.responseNote })
    }], { session });

    await notifications.createInAppNotification({
      recipient: student.user, type: `SlotChange${decision.status}`,
      title: `Slot-change request ${decision.status.toLowerCase()}`,
      message: decision.status === 'Approved'
        ? 'Your slot-change request was approved. Open Weekly schedule to see the replacement group.'
        : 'Your slot-change request was rejected. Open your advising requests to see the decision.',
      relatedEntityType: 'SlotChangeRequest', relatedEntityId: request._id
    }, session);
    return {
      message: `Slot-change request ${decision.status.toLowerCase()}.`,
      request: {
        id: String(resolved._id),
        status: resolved.status,
        approvedSlotId: resolved.approvedSlotId || null,
        responseNote: resolved.responseNote || null,
        resolvedAt: resolved.resolvedAt
      }
    };
  });
}

module.exports = { decideSlotChangeRequest, parseDecision };
