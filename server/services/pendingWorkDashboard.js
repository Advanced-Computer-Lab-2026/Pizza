const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { Request, WholeSwapRequest } = require('../models/Request');
const { getCurrentTerm } = require('../utils/currentTerm');
const { studentWorkflowStages, studentListItem } = require('./studentDirectory');
const { displayStatus, historyStatuses } = require('./swapRequestHistory');

const idOf = value => String(value?._id || value || '');

function studentSummary(row) {
  const item = studentListItem(row);
  return {
    id: item._id,
    studentId: item.studentId,
    fullName: row.user?.fullName || null,
    email: row.user?.email || null,
    studentType: row.studentType,
    assignedAdvisor: item.assignedAdvisor,
    workflowStatus: item.workflowStatus,
    blockingStep: item.blockingStep,
    lastUpdatedAt: item.lastUpdatedAt
  };
}

function requestSummary(request, { normalSwap = false, now = new Date() } = {}) {
  const term = request.term;
  const status = normalSwap ? displayStatus(request, term, now) : request.status;
  return {
    id: idOf(request),
    requestType: request.requestType,
    status,
    submittedAt: request.submittedAt || null,
    term: term ? { termCode: term.termCode || null, season: term.season || null, year: term.year || null } : null,
    currentGroup: normalSwap ? request.currentGroup || null : null,
    desiredGroups: normalSwap && Array.isArray(request.desiredGroups) ? request.desiredGroups : [],
    course: request.course ? { courseCode: request.course.courseCode || null, title: request.course.title || null } : null,
    courses: (request.items || []).map(item => ({
      courseCode: item.course?.courseCode || null,
      title: item.course?.title || null,
      hours: Number.isFinite(item.hours) ? item.hours : null
    })),
    componentType: request.componentType || null,
    settlementStatus: request.requestType === 'ExtraHour' ? request.settlementStatus || null : null
  };
}

function groupStudents(students) {
  const groups = new Map();
  for (const student of students) {
    const advisorKey = student.assignedAdvisor?.id || '';
    const key = `${student.studentType}\u0000${advisorKey}`;
    if (!groups.has(key)) groups.set(key, {
      studentType: student.studentType,
      advisor: student.assignedAdvisor,
      students: []
    });
    groups.get(key).students.push(student);
  }
  return [...groups.values()].sort((a, b) => a.studentType.localeCompare(b.studentType) ||
    (a.advisor?.fullName || '').localeCompare(b.advisor?.fullName || ''));
}

function groupRequests(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const advisorKey = entry.student.assignedAdvisor?.id || '';
    const key = `${entry.student.studentType}\u0000${entry.request.requestType}\u0000${advisorKey}`;
    if (!groups.has(key)) groups.set(key, {
      studentType: entry.student.studentType,
      requestType: entry.request.requestType,
      advisor: entry.student.assignedAdvisor,
      requests: []
    });
    groups.get(key).requests.push({ student: entry.student, request: entry.request });
  }
  return [...groups.values()].sort((a, b) => a.studentType.localeCompare(b.studentType) ||
    a.requestType.localeCompare(b.requestType) || (a.advisor?.fullName || '').localeCompare(b.advisor?.fullName || ''));
}

async function listPendingWork({ now = new Date() } = {}) {
  const term = await getCurrentTerm();
  const rows = await StudentProfile.aggregate([
    { $lookup: { from: User.collection.collectionName, localField: 'user', foreignField: '_id', as: 'user',
      pipeline: [{ $project: { fullName: 1, email: 1 } }] } },
    { $unwind: '$user' },
    ...studentWorkflowStages(term?._id ?? null),
    { $sort: { studentType: 1, studentId: 1 } },
    { $project: { studentId: 1, studentType: 1, blockingStep: 1, lastUpdate: 1, user: 1,
      advisor: 1, schedule: 1, swap: 1, workflowStatus: 1 } }
  ]);
  const students = rows.map(studentSummary);
  const byId = new Map(students.map(student => [student.id, student]));
  const normalIds = rows.filter(row => row.studentType === 'Normal').map(row => row._id);
  const advisingIds = rows.filter(row => row.studentType === 'Advising').map(row => row._id);

  const [swaps, advisingRequests] = await Promise.all([
    normalIds.length ? WholeSwapRequest.find({ student: { $in: normalIds }, status: { $in: historyStatuses } })
      .populate('term', 'termCode season year swapDeadline')
      .sort({ submittedAt: -1, _id: -1 }).lean() : [],
    advisingIds.length ? Request.find({ student: { $in: advisingIds }, $or: [
      { status: 'Pending' }, { requestType: 'ExtraHour', status: { $in: ['Approved', 'AwaitingPayment'] } }
    ] })
      .populate('term', 'termCode season year')
      .populate('course', 'courseCode title')
      .populate('items.course', 'courseCode title')
      .sort({ submittedAt: -1, _id: -1 }).lean() : []
  ]);

  const entries = [];
  for (const request of swaps) {
    const student = byId.get(idOf(request.student));
    if (!student) continue;
    const mapped = requestSummary(request, { normalSwap: true, now });
    // Only open or completed swaps belong on the pending-work dashboard. A stale Pending
    // request is displayed as Expired by the shared swap-history rules and is omitted.
    if (!['Open', 'Completed'].includes(mapped.status)) continue;
    entries.push({ student, request: mapped });
  }
  for (const request of advisingRequests) {
    const student = byId.get(idOf(request.student));
    if (!student) continue;
    entries.push({ student, request: requestSummary(request, { now }) });
  }

  const currentTerm = term ? { termCode: term.termCode, season: term.season, year: term.year } : null;
  return {
    term: currentTerm,
    studentGroups: groupStudents(students),
    requestGroups: groupRequests(entries),
    totals: { students: students.length, requests: entries.length }
  };
}

module.exports = { listPendingWork, studentSummary, requestSummary, groupStudents, groupRequests };
