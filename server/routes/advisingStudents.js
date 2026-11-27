const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const User = require('../models/User');
const { Request } = require('../models/Request');
const { getCurrentTerm } = require('../utils/currentTerm');

const router = express.Router();
const pageSize = 25;
const studentIdFormat = /^\d{2}-\d{5}$/;
const maxSearchLength = 100;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// REQ 52 filter values come from the models: advising reasons from the student profile,
// advising workflow statuses from the schedule (REQ 6 reserves the swap statuses for normal
// students) and request types from the request discriminators (whole-schedule swaps are
// normal-student requests, REQ 34).
const advisingReasons = StudentProfile.schema.path('advisingReasons').options.type[0].enum;
const normalStudentStatuses = ['ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired'];
const scheduleStatuses = Schedule.schema.path('status').enumValues.filter(status => !normalStudentStatuses.includes(status));
const pendingRequestTypes = Object.keys(Request.discriminators).filter(type => type !== 'WholeSwap');
const filterKeys = ['advisor', 'major', 'advisingReason', 'scheduleStatus', 'pendingRequestType'];

// REQ 50: every advising student, including those assigned to other Advisors.
// The workflow status is derived from the current-term schedule rather than stored by hand.
// REQ 51: an optional search narrows the same list by student ID, full name or GUC email
// (case-insensitive, partial match, input treated literally).
// REQ 52: optional filters, combined with each other and with the search.
// REQ 53: the same pipeline loads one selected student (by id) for the advising details.
function listPipeline({ termId, cursor, search, filters = {}, id, countOnly = false }) {
  const pattern = search && new RegExp(escapeRegex(search), 'i');
  return [
    { $match: { studentType: 'Advising', ...(id ? { _id: new mongoose.Types.ObjectId(id) } : {}),
      ...(cursor ? { studentId: { $gt: cursor } } : {}),
      ...(filters.advisor ? { assignedAdvisor: new mongoose.Types.ObjectId(filters.advisor) } : {}),
      ...(filters.major ? { major: filters.major } : {}),
      ...(filters.advisingReason ? { advisingReasons: filters.advisingReason } : {}) } },
    ...(!countOnly ? [{ $sort: { studentId: 1 } }] : []),
    { $lookup: { from: 'users', localField: 'user', foreignField: '_id', as: 'user',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $unwind: '$user' },
    ...(pattern ? [{ $match: { $or: [{ studentId: pattern }, { 'user.fullName': pattern }, { 'user.email': pattern }] } }] : []),
    ...(!countOnly ? [{ $lookup: { from: 'users', localField: 'assignedAdvisor', foreignField: '_id', as: 'advisor',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } }] : []),
    ...(!countOnly || filters.scheduleStatus ? [
      { $lookup: { from: 'schedules', let: { student: '$_id' }, as: 'schedule', pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, { $eq: ['$term', termId] }] } } },
        { $project: { status: 1, updatedAt: 1 } }
      ] } },
      ...require('../services/advisingWorkflowStatus')(termId, true)
    ] : []),
    // Same derived status the list displays: no current-term schedule means Not Started.
    ...(filters.scheduleStatus ? [{ $match: { $expr: { $eq: [
      '$advisingWorkflowStatus', filters.scheduleStatus] } } }] : []),
    ...(filters.pendingRequestType ? [
      { $lookup: { from: Request.collection.collectionName, let: { student: '$_id' }, as: 'pendingRequest', pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$student', '$$student'] }, { $eq: ['$term', termId] },
          { $eq: ['$status', 'Pending'] }, { $eq: ['$requestType', filters.pendingRequestType] }] } } },
        { $limit: 1 }, { $project: { _id: 1 } }
      ] } },
      { $match: { pendingRequest: { $ne: [] } } }
    ] : []),
    ...(countOnly ? [{ $count: 'total' }] : [
      { $limit: pageSize + 1 },
      { $project: { advisingWorkflowStatus: 1, studentId: 1, blockingStep: 1, lastUpdate: 1, user: 1,
        ...(id ? { major: 1, currentSemester: 1, academicStanding: 1, advisingReasons: 1 } : {}),
        advisor: { $arrayElemAt: ['$advisor', 0] }, schedule: { $arrayElemAt: ['$schedule', 0] } } }
    ])
  ];
}

function listItem(row) {
  const updates = [row.lastUpdate, row.schedule?.updatedAt].filter(Boolean).map(value => new Date(value));
  return {
    id: String(row._id), studentId: row.studentId, fullName: row.user.fullName, email: row.user.email,
    assignedAdvisor: row.advisor ? { id: String(row.advisor._id), fullName: row.advisor.fullName, email: row.advisor.email } : null,
    workflowStatus: row.advisingWorkflowStatus || row.schedule?.status || 'Not Started',
    blockingStep: row.blockingStep || null,
    lastUpdatedAt: updates.length ? new Date(Math.max(...updates)) : null
  };
}

function readFilters(query) {
  const filters = {};
  for (const key of filterKeys) {
    const value = query[key];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string') return null;
    filters[key] = value.trim();
  }
  const { advisor, major, advisingReason, scheduleStatus, pendingRequestType } = filters;
  if ((advisor && !mongoose.isObjectIdOrHexString(advisor)) || (major !== undefined && (!major || major.length > maxSearchLength)) ||
      (advisingReason && !advisingReasons.includes(advisingReason)) ||
      (scheduleStatus && !scheduleStatuses.includes(scheduleStatus)) ||
      (pendingRequestType && !pendingRequestTypes.includes(pendingRequestType))) return null;
  return filters;
}

// REQ 52: the options offered in each filter. Advisors include everyone in the advising
// system, anyone still assigned to an advising student, and the logged-in Advisor.
router.get('/filters', async (req, res) => {
  const [assignedAdvisorIds, majors] = await Promise.all([
    StudentProfile.distinct('assignedAdvisor', { studentType: 'Advising' }),
    StudentProfile.distinct('major', { studentType: 'Advising' })
  ]);
  const advisors = await User.find({ $or: [{ role: 'Advisor', inAdvisingSystem: true },
    { _id: { $in: [...assignedAdvisorIds.filter(Boolean), req.user._id] } }] }).select('fullName email').sort({ fullName: 1 });
  res.json({
    advisors: advisors.map(advisor => ({ id: String(advisor._id), fullName: advisor.fullName, email: advisor.email })),
    majors: majors.filter(Boolean).sort(), advisingReasons, scheduleStatuses, pendingRequestTypes
  });
});

router.get('/', async (req, res) => {
  const { cursor, search, countOnly: countQuery } = req.query;
  if (Object.keys(req.query).some(key => key !== 'cursor' && key !== 'search' && key !== 'countOnly' && !filterKeys.includes(key)) ||
      (countQuery !== undefined && countQuery !== 'true') ||
      (cursor !== undefined && (typeof cursor !== 'string' || !studentIdFormat.test(cursor)))) {
    return res.status(400).json({ message: 'Invalid advising student list query. Refresh the list and try again.' });
  }
  if (search !== undefined && (typeof search !== 'string' || search.trim().length > maxSearchLength)) {
    return res.status(400).json({ message: `Enter a student ID, full name or GUC email of at most ${maxSearchLength} characters.` });
  }
  const filters = readFilters(req.query);
  if (!filters) return res.status(400).json({ message: 'One of the selected filters is not valid. Clear the filters and try again.' });
  const countOnly = countQuery === 'true';
  const term = !countOnly || filters.scheduleStatus || filters.pendingRequestType ? await getCurrentTerm() : null;
  const rows = await StudentProfile.aggregate(listPipeline({ termId: term?._id ?? null,
    cursor: countOnly ? null : cursor, search: search?.trim(), filters, countOnly }));
  if (countOnly) return res.json({ total: rows[0]?.total ?? 0 });
  const page = rows.slice(0, pageSize);
  res.json({
    term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null,
    students: page.map(listItem),
    nextCursor: rows.length > pageSize ? page.at(-1).studentId : null
  });
});

// REQ 53: any Advisor may open an advising student selected from the displayed results.
// Shows the list columns plus the student's academic/advising profile and current-term
// pending requests; academic history, transcripts and preferences belong to later requirements.
router.get('/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Invalid advising student.' });
  const term = await getCurrentTerm();
  const [row] = await StudentProfile.aggregate(listPipeline({ termId: term?._id ?? null, id: req.params.id }));
  if (!row) return res.status(404).json({ message: 'Advising student not found. Refresh the list and try again.' });
  const pendingRequests = term ? await Request.find({ student: row._id, term: term._id, status: 'Pending' })
    .select('requestType submittedAt').sort({ submittedAt: 1 }).lean() : [];
  res.json({
    term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null,
    student: { ...listItem(row), major: row.major, currentSemester: row.currentSemester ?? null,
      academicStanding: row.academicStanding || null, advisingReasons: row.advisingReasons || [],
      pendingRequests: pendingRequests.map(request => ({ id: String(request._id), type: request.requestType, submittedAt: request.submittedAt })) }
  });
});

module.exports = router;
