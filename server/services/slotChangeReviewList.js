const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const Course = require('../models/Course');
const { SlotChangeRequest } = require('../models/Request');
const { slotChangeStatuses, slotChangeItem } = require('./slotChangeRequestHistory');

// REQ 43: Advisors and Coordinators list advising-student slot-change requests (REQ 40).
// An Advisor sees requests from the advising students currently assigned to them; a Coordinator
// sees every advising student's requests. Pending requests come first because they await action,
// then newest first. Read only: nothing here changes a request, schedule or seat count.
// REQ 44: the list can be searched by student ID, student name or course code.

const PAGE_SIZE = 25;
const MAX_PAGE = 10000;
const MAX_SEARCH = 100;
const options = ['page', 'search', 'status', 'advisor', 'course', 'from', 'to'];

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

function parseOptions(query = {}) {
  if (Object.keys(query).some(key => !options.includes(key)) ||
      options.some(key => query[key] !== undefined && typeof query[key] !== 'string')) {
    fail(400, 'Invalid slot-change request list options.');
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) fail(400, 'Invalid page.');
  // Whitespace is collapsed so "  Yasmine   Amr " finds "Yasmine Amr".
  const search = (query.search || '').trim().replace(/\s+/g, ' ');
  if (search.length > MAX_SEARCH) fail(400, `Search is limited to ${MAX_SEARCH} characters.`);
  const status = query.status || '';
  if (status && !slotChangeStatuses.includes(status)) fail(400, 'Invalid request status.');
  const advisor = query.advisor || '';
  if (advisor && !/^[a-f\d]{24}$/i.test(advisor)) fail(400, 'Invalid advisor.');
  const course = query.course || '';
  if (course && !/^[a-f\d]{24}$/i.test(course)) fail(400, 'Invalid course.');
  const date = value => {
    if (!value) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Invalid submission date.');
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(400, 'Invalid submission date.');
    return parsed;
  };
  const from = date(query.from);
  const to = date(query.to);
  if (from && to && from > to) fail(400, 'Start date must be on or before end date.');
  return { page, search, status, advisor, course, from, to };
}

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Case-insensitive, literal (never a user-supplied pattern) partial matches. Course codes also match
// without their space, so "MATH 103" finds MATH103 and "math103" finds "MATH 103".
async function searchCondition(search, students) {
  const text = new RegExp(literal(search), 'i');
  const compact = search.replace(/\s+/g, '');
  const code = new RegExp(compact.split('').map(literal).join('\\s*'), 'i');
  const [byStudentId, users, courses] = await Promise.all([
    StudentProfile.find({ _id: { $in: students }, studentId: text }).distinct('_id'),
    User.find({ role: 'Student', fullName: text }).distinct('_id'),
    Course.find({ courseCode: code }).distinct('_id')
  ]);
  const byName = users.length ? await StudentProfile.find({ _id: { $in: students }, user: { $in: users } }).distinct('_id') : [];
  return { $or: [{ student: { $in: [...byStudentId, ...byName] } }, { course: { $in: courses } }] };
}

function emptyMessage(user, search, hasFilters) {
  if (search) return `No slot-change requests match "${search}". Check the student ID, student name or course code.`;
  if (hasFilters) return 'No slot-change requests match these filters.';
  const scope = user.role === 'Advisor' ? 'your assigned advising students' : 'advising students';
  return `No slot-change requests have been submitted by ${scope} yet.`;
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
  const { page, search, status, advisor, course, from, to } = parseOptions(query);
  const students = await visibleStudentIds(user);
  let filteredStudents = students;
  if (advisor) {
    if (user.role === 'Advisor' && String(user._id) !== advisor) fail(403, 'You may only filter by your assigned advisor.');
    filteredStudents = await StudentProfile.find({ _id: { $in: students }, assignedAdvisor: advisor }).distinct('_id');
  }
  const match = { requestType: 'SlotChange', status: status || { $in: slotChangeStatuses }, student: { $in: filteredStudents },
    // Aggregation pipelines are not schema-cast by Mongoose; match the stored ObjectId directly.
    ...(course && { course: new mongoose.Types.ObjectId(course) }),
    ...((from || to) && { submittedAt: { ...(from && { $gte: from }), ...(to && { $lt: new Date(to.getTime() + 86400000) }) } }),
    ...(search && await searchCondition(search, students)) };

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
    status && status !== 'Pending' ? 0 : SlotChangeRequest.countDocuments({ ...match, status: 'Pending' })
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
  const [advisorProfiles, courseIds] = await Promise.all([
    StudentProfile.find({ _id: { $in: students }, assignedAdvisor: { $exists: true } }).distinct('assignedAdvisor'),
    SlotChangeRequest.distinct('course', { requestType: 'SlotChange', status: { $in: slotChangeStatuses }, student: { $in: students } })
  ]);
  const [advisors, courses] = await Promise.all([
    User.find({ _id: { $in: advisorProfiles }, role: 'Advisor' }).select('fullName email').sort({ fullName: 1 }).lean(),
    Course.find({ _id: { $in: courseIds } }).select('courseCode title').sort({ courseCode: 1 }).lean()
  ]);
  return {
    requests, page, pageSize: PAGE_SIZE, hasMore: rows.length > PAGE_SIZE, total, pending, search, status, advisor: advisor || '', course: course || '',
    from: from?.toISOString().slice(0, 10) || '', to: to?.toISOString().slice(0, 10) || '',
    filters: { advisors, courses },
    scope: user.role === 'Advisor' ? 'Assigned' : 'All',
    message: total ? null : emptyMessage(user, search, Boolean(status || advisor || course || from || to))
  };
}

module.exports = { listSlotChangeRequestsForStaff, parseOptions, reviewItem, PAGE_SIZE };
