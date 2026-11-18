const mongoose = require('mongoose');
const Student = require('../models/StudentProfile');
const { ExitExamRequest } = require('../models/Request');

const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };
async function ownStudent(user) {
  if (user.role !== 'Student') fail('Only advising students can view their own exit-exam requests.', 403);
  const student = await Student.findOne({ user: user._id, studentType: 'Advising' }).select('_id').lean();
  if (!student) fail('Only advising students can view their own exit-exam requests.', 403);
  return student;
}
const populated = query => query.select('status course term reason responseNote submittedAt resolvedAt resolvedBy submittedBy')
  .populate('course', 'courseCode title').populate('term', 'termCode season year')
  .populate('submittedBy', 'fullName email').populate('resolvedBy', 'fullName role');

// Explicit output fields keep private plans, internal remarks and staff account
// credentials out of the student response, including for legacy request records.
function view(request) {
  return { id: String(request._id), status: request.status,
    course: { courseCode: request.course?.courseCode || null, title: request.course?.title || null },
    term: request.term?.termCode ? { termCode: request.term.termCode, season: request.term.season, year: request.term.year } : null,
    advisor: request.submittedBy ? { fullName: request.submittedBy.fullName || null, email: request.submittedBy.email || null } : null,
    reason: request.reason || '', responseNote: request.responseNote || '', submittedAt: request.submittedAt || null,
    resolvedAt: request.resolvedAt || null,
    coordinator: request.resolvedBy ? { fullName: request.resolvedBy.fullName || null, role: request.resolvedBy.role || null } : null };
}

async function list({ user, page = 1 }) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) fail('Select a valid exit-exam request page.', 400);
  const student = await ownStudent(user);
  const rows = await populated(ExitExamRequest.find({ student: student._id })
    .sort({ submittedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(26)).lean();
  return { requests: rows.slice(0, 25).map(view), page, hasMore: rows.length > 25 };
}
async function detail({ user, requestId }) {
  const student = await ownStudent(user);
  if (typeof requestId !== 'string' || !mongoose.isObjectIdOrHexString(requestId)) fail('Invalid exit-exam request ID.', 400);
  const request = await populated(ExitExamRequest.findOne({ _id: requestId, student: student._id })).lean();
  if (!request) fail('Exit-exam request not found.', 404);
  return { request: view(request) };
}

module.exports = { list, detail };
