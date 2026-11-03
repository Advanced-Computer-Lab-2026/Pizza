const { Request } = require('../models/Request');

// REQ 6: normal students' statuses. Their schedule is processed from the group template
// (REQ 30), and the latest current-term whole-schedule swap request (REQ 34) moves it on.
const normalStudentStatuses = ['ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired'];
const swapStatuses = { Pending: 'SwapRequestOpen', Approved: 'SwapCompleted', Completed: 'SwapCompleted',
  Withdrawn: 'SwapWithdrawn', Expired: 'SwapExpired' };

// REQ 6: the workflow status is calculated from completed workflow actions in the current
// term rather than stored on the profile: no schedule means Not Started, an advising student
// shows their schedule's advising status, and a normal student shows Schedule Assigned or the
// state of their latest swap request.
function studentWorkflowStages(termId) {
  const currentTerm = { $eq: ['$term', termId] };
  return [
    { $lookup: { from: 'users', localField: 'assignedAdvisor', foreignField: '_id', as: 'advisor',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $lookup: { from: 'schedules', let: { student: '$_id' }, as: 'schedule', pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, currentTerm] } } },
      { $project: { status: 1, updatedAt: 1 } }
    ] } },
    { $lookup: { from: Request.collection.collectionName, let: { student: '$_id' }, as: 'swap', pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, currentTerm, { $eq: ['$requestType', 'WholeSwap'] }] } } },
      { $sort: { submittedAt: -1, _id: -1 } }, { $limit: 1 }, { $project: { status: 1, updatedAt: 1 } }
    ] } },
    { $set: { advisor: { $arrayElemAt: ['$advisor', 0] }, schedule: { $arrayElemAt: ['$schedule', 0] },
      swap: { $arrayElemAt: ['$swap', 0] } } },
    ...require('./advisingWorkflowStatus')(termId),
    { $set: { workflowStatus: { $switch: { branches: [
      { case: { $eq: ['$studentType', 'Advising'] }, then: '$advisingWorkflowStatus' },
      { case: { $not: ['$schedule'] }, then: 'Not Started' },
      ...Object.entries(swapStatuses).map(([status, then]) => ({ case: { $eq: ['$swap.status', status] }, then })),
      { case: { $in: ['$schedule.status', normalStudentStatuses] }, then: '$schedule.status' }
    ], default: 'ScheduleAssigned' } } } }
  ];
}

// The last update is the latest of the profile, current-term schedule and swap request changes.
function studentListItem(row) {
  const updates = [row.lastUpdate, row.schedule?.updatedAt, row.swap?.updatedAt].filter(Boolean).map(value => new Date(value));
  return {
    _id: String(row._id), studentId: row.studentId, studentType: row.studentType, faculty: row.faculty, major: row.major,
    currentSemester: row.currentSemester ?? null, academicStanding: row.academicStanding || null,
    assignedAdvisor: row.advisor ? { id: String(row.advisor._id), fullName: row.advisor.fullName, email: row.advisor.email } : null,
    workflowStatus: row.workflowStatus || 'Not Started',
    blockingStep: row.blockingStep || null,
    lastUpdatedAt: updates.length ? new Date(Math.max(...updates)) : null
  };
}

module.exports = { studentWorkflowStages, studentListItem };
