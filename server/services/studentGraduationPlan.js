const Student = require('../models/StudentProfile');
const GraduationPlan = require('../models/GraduationPlan');

const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };

async function ownAcceptedPlan(user) {
  if (user.role !== 'Student') fail('Only students can view their own accepted graduation plan.', 403);

  const student = await Student.findOne({ user: user._id })
    .select('_id studentId studentType user major currentSemester')
    .populate('user', 'fullName email')
    .lean();
  if (!student) fail('Your student profile has not been configured. Please contact administration.', 409);
  if (student.studentType !== 'Advising') fail('Only advising students can view an accepted graduation plan.', 403);

  const plan = await GraduationPlan.findOne({
    student: student._id,
    status: 'Accepted',
    isPrivateDraft: { $ne: true }
  })
    .populate('terms.term', 'termCode season year termStart termEnd')
    .populate('terms.courses.course', 'courseCode title credits')
    .populate('advisor', 'fullName email')
    .sort({ decidedAt: -1, submittedAt: -1, _id: -1 })
    .lean();

  if (!plan) return { plan: null };

  return { plan: {
    id: String(plan._id),
    status: plan.status,
    submittedAt: plan.submittedAt || null,
    acceptedAt: plan.decidedAt || null,
    student: {
      studentId: student.studentId || null,
      fullName: student.user?.fullName || null,
      email: student.user?.email || null,
      major: student.major || null,
      currentSemester: Number.isFinite(student.currentSemester) ? student.currentSemester : null
    },
    advisor: plan.advisor ? {
      fullName: plan.advisor.fullName || null,
      email: plan.advisor.email || null
    } : null,
    terms: (plan.terms || []).map(group => ({
      term: group.term ? {
        termCode: group.term.termCode || null,
        season: group.term.season || null,
        year: group.term.year || null,
        termStart: group.term.termStart || null,
        termEnd: group.term.termEnd || null
      } : null,
      courses: (group.courses || []).map(entry => ({
        course: entry.course ? {
          courseCode: entry.course.courseCode || null,
          title: entry.course.title || null,
          credits: Number.isFinite(entry.course.credits) ? entry.course.credits : null
        } : null,
        isExitExam: entry.isExitExam === true
      }))
    }))
  } };
}

module.exports = { ownAcceptedPlan };
