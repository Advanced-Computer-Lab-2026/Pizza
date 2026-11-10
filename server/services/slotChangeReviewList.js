const StudentProfile = require('../models/StudentProfile');
const { SlotChangeRequest } = require('../models/Request');
const { slotChangeStatuses, slotChangeItem } = require('./slotChangeRequestHistory');

// REQ 43: Advisors and Coordinators list advising-student slot-change requests (REQ 40).
// An Advisor sees requests from the advising students currently assigned to them; a Coordinator
// sees every advising student's requests. Pending requests come first because they await action,
// then newest first. Read only: nothing here changes a request, schedule or seat count.

const PAGE_SIZE = 25;
const MAX_PAGE = 10000;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

// The advising students whose requests this staff member may see.
async function visibleStudentIds(user) {
  const filter = { studentType: 'Advising' };
  if (user.role === 'Advisor') filter.assignedAdvisor = user._id;
  else if (user.role !== 'Coordinator') fail(403, 'You do not have permission for this action.');
  return StudentProfile.find(filter).distinct('_id');
}

function parsePage(query = {}) {
  if (Object.keys(query).some(key => key !== 'page') || (query.page !== undefined && typeof query.page !== 'string')) {
    fail(400, 'Invalid slot-change request list options.');
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) fail(400, 'Invalid page.');
  return page;
}

function reviewItem(request) {
  const item = slotChangeItem(request);
  if (!item) return null;
  const student = request.student && typeof request.student === 'object' ? request.student : null;
  const advisor = student?.assignedAdvisor && typeof student.assignedAdvisor === 'object' ? student.assignedAdvisor : null;
  return {
    ...item,
    student: student ? {
      id: String(student._id), studentId: student.studentId || null, fullName: student.user?.fullName || null,
      major: student.major || null, currentSemester: student.currentSemester ?? null
    } : null,
    advisor: advisor ? { fullName: advisor.fullName || null, email: advisor.email || null } : null
  };
}

async function listSlotChangeRequestsForStaff({ user, query }) {
  const page = parsePage(query);
  const students = await visibleStudentIds(user);
  const match = { requestType: 'SlotChange', status: { $in: slotChangeStatuses }, student: { $in: students } };

  const [rows, total, pending] = await Promise.all([
    SlotChangeRequest.aggregate([
      { $match: match },
      { $addFields: { awaitingAction: { $cond: [{ $eq: ['$status', 'Pending'] }, 0, 1] } } },
      { $sort: { awaitingAction: 1, submittedAt: -1, _id: -1 } },
      { $skip: (page - 1) * PAGE_SIZE },
      { $limit: PAGE_SIZE + 1 },
      { $project: { status: 1, term: 1, course: 1, componentType: 1, offering: 1, fromSlotId: 1, approvedSlotId: 1,
        preferenceNote: 1, responseNote: 1, submittedAt: 1, resolvedAt: 1, resolvedBy: 1, student: 1 } }
    ]),
    SlotChangeRequest.countDocuments(match),
    SlotChangeRequest.countDocuments({ ...match, status: 'Pending' })
  ]);

  const populated = await SlotChangeRequest.populate(rows.slice(0, PAGE_SIZE), [
    { path: 'term', select: 'termCode season year' },
    { path: 'course', select: 'courseCode title' },
    { path: 'offering', select: 'slots' },
    { path: 'resolvedBy', select: 'role fullName' },
    { path: 'student', select: 'studentId major currentSemester user assignedAdvisor',
      populate: [{ path: 'user', select: 'fullName' }, { path: 'assignedAdvisor', select: 'fullName email' }] }
  ]);

  const requests = populated.map(reviewItem).filter(Boolean);
  const scope = user.role === 'Advisor' ? 'your assigned advising students' : 'advising students';
  return {
    requests, page, pageSize: PAGE_SIZE, hasMore: rows.length > PAGE_SIZE, total, pending,
    scope: user.role === 'Advisor' ? 'Assigned' : 'All',
    message: total ? null : `No slot-change requests have been submitted by ${scope} yet.`
  };
}

module.exports = { listSlotChangeRequestsForStaff, parsePage, reviewItem, PAGE_SIZE };
