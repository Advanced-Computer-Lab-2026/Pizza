const { Request } = require('../models/Request');

// Shared by both student directories. The saved schedule remains an editable draft;
// its display status also reflects current approvals and settlement actions.
function stages(termId, scheduleArray = false) {
  const status = scheduleArray ? { $arrayElemAt: ['$schedule.status', 0] } : '$schedule.status';
  return [
    { $lookup: { from: Request.collection.collectionName, let: { student: '$_id' }, as: 'workflowRequests', pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, { $eq: ['$term', termId] },
        { $in: ['$requestType', ['MandatoryRemoval', 'ExtraHour', 'SlotChange']] }] } } },
      { $project: { status: 1, requestType: 1 } }
    ] } },
    { $set: { advisingWorkflowStatus: { $switch: { branches: [
      { case: { $in: [status, ['Processed', 'Reopened']] }, then: status },
      { case: { $in: ['Pending', '$workflowRequests.status'] }, then: 'PendingApproval' },
      { case: { $gt: [{ $size: { $filter: { input: '$workflowRequests', as: 'request', cond: { $and: [
        { $eq: ['$$request.requestType', 'ExtraHour'] }, { $in: ['$$request.status', ['Approved', 'AwaitingPayment']] }
      ] } } } }, 0] }, then: 'AwaitingPaymentChoice' }
    ], default: { $ifNull: [status, 'Not Started'] } } } } }
  ];
}
module.exports = stages;
