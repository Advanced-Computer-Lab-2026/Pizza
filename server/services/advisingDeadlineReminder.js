const Schedule = require('../models/Schedule');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const Notification = require('../models/Notification');

const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;
const OPEN_ADVISING_STATUSES = new Set([
  'Not Started', 'Draft', 'Reopened', 'ReadyForReview', 'ChangeRequestPending',
  'PendingApproval', 'AwaitingPaymentChoice', 'Deferred', 'ReadyToProcess'
]);
const statusNames = {
  ReadyForReview: 'Ready for student review', ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval', AwaitingPaymentChoice: 'Awaiting payment choice',
  Deferred: 'Deferred to next installment', ReadyToProcess: 'Ready to process'
};
const idOf = value => String(value?._id || value || '');

// REQ 121: one reminder per staff member, student, term and deadline. Using the
// student rather than the schedule ID also covers drafts that have not been created.
async function runAdvisingDeadlineReminders({ now = new Date(), dryRun = false, termId } = {}) {
  const checkedAt = new Date(now);
  if (Number.isNaN(checkedAt.getTime())) throw new Error('Invalid reminder check time.');
  const result = { dueTerms: 0, openSchedules: 0, created: 0, alreadyReminded: 0, wouldCreate: 0, failed: 0,
    ...(dryRun ? { reminders: [] } : {}) };
  const terms = await AcademicTerm.find({
    ...(termId ? { _id: termId } : {}),
    advisingDeadline: { $gt: checkedAt, $lte: new Date(checkedAt.getTime() + REMINDER_WINDOW_MS) }
  }).select('_id termCode advisingDeadline').lean();
  result.dueTerms = terms.length;
  if (!terms.length) return result;

  const [staff, students] = await Promise.all([
    User.find({ accountStatus: 'Active', $or: [
      { role: 'Coordinator' }, { role: 'Advisor', inAdvisingSystem: true }
    ] }).select('_id role fullName email').lean(),
    StudentProfile.find({ studentType: 'Advising' }).select('_id studentId assignedAdvisor user')
      .populate('user', 'fullName').lean()
  ]);
  if (!staff.length || !students.length) return result;
  const advisors = new Map(staff.filter(user => user.role === 'Advisor').map(user => [idOf(user), user]));
  const coordinators = staff.filter(user => user.role === 'Coordinator');

  for (const term of terms) {
    const schedules = await Schedule.find({
      term: term._id, student: { $in: students.map(student => student._id) }, scheduleType: 'Advising'
    }).select('_id student status').lean();
    const byStudent = new Map(schedules.map(schedule => [idOf(schedule.student), schedule]));
    const deadline = new Date(term.advisingDeadline);
    const deadlineText = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short'
    }).format(deadline);

    for (const student of students) {
      const schedule = byStudent.get(idOf(student));
      const status = schedule?.status || 'Not Started';
      if (!OPEN_ADVISING_STATUSES.has(status)) continue;
      result.openSchedules++;
      const advisor = advisors.get(idOf(student.assignedAdvisor));
      const recipients = new Map([...coordinators, ...(advisor ? [advisor] : [])].map(user => [idOf(user), user]));
      const studentName = student.user?.fullName ? `${student.user.fullName} (${student.studentId})` : student.studentId;
      for (const recipient of recipients.values()) {
        const dedupeKey = `AdvisingDeadlineReminder:${idOf(recipient)}:${idOf(student)}:${idOf(term)}:${deadline.toISOString()}`;
        const notification = {
          recipient: recipient._id, type: 'AdvisingDeadlineReminder', channel: 'InApp',
          title: 'Advising deadline approaching',
          message: `${studentName}: advising schedule for ${term.termCode} is still open (${statusNames[status] || status}). ` +
            `Deadline: ${deadlineText} (Africa/Cairo). Complete the outstanding advising actions before the deadline.` +
            (!advisor ? ' No active assigned Advisor is available.' : ''),
          relatedEntityType: schedule ? 'Schedule' : 'StudentProfile',
          relatedEntityId: schedule?._id || student._id, dedupeKey
        };
        try {
          if (dryRun) {
            const exists = Boolean(await Notification.exists({ dedupeKey }));
            result[exists ? 'alreadyReminded' : 'wouldCreate']++;
            result.reminders.push({ recipientName: recipient.fullName, recipientEmail: recipient.email,
              recipientRole: recipient.role, studentId: student.studentId, termCode: term.termCode,
              status, deadline: deadline.toISOString(), alreadyReminded: exists });
          } else {
            // The unique partial index protects overlapping workers and separate
            // application instances, without resetting isRead on existing reminders.
            const saved = await Notification.updateOne({ dedupeKey }, { $setOnInsert: notification }, {
              upsert: true, runValidators: true, setDefaultsOnInsert: true
            });
            result[saved.upsertedCount ? 'created' : 'alreadyReminded']++;
          }
        } catch (error) {
          if (error.code === 11000) result.alreadyReminded++;
          else {
            result.failed++;
            console.error('Could not create advising deadline reminder:', error.message);
          }
        }
      }
    }
  }
  return result;
}

module.exports = { runAdvisingDeadlineReminders, OPEN_ADVISING_STATUSES, REMINDER_WINDOW_MS };
