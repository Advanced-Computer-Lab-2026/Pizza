
const AcademicStandingHistory = require('../models/AcademicStandingHistory');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const { sendProbationWarningEmail } = require('./probationWarningEmail');

function normalizeStanding(standing) {
  const value = String(standing || '').trim().toLowerCase();

  if (value === 'probation') return 'Probation';

  if (
    value === 'good' ||
    value === 'good standing' ||
    value === 'good academic standing'
  ) {
    return 'Good Standing';
  }

  throw new Error(`Unsupported academic standing: ${standing}`);
}

async function recordAcademicStanding(
  { studentId, termId, standing },
  { sendEmail = sendProbationWarningEmail } = {}
) {
  if (!studentId || !termId) {
    throw new Error('studentId and termId are required.');
  }

  const normalizedStanding = normalizeStanding(standing);

  const term = await AcademicTerm.findById(termId).lean();

  if (!term) {
    throw new Error('Academic term was not found.');
  }

  const student = await StudentProfile.findById(studentId)
    .populate('user', 'fullName email');

  if (!student) {
    throw new Error('Student profile was not found.');
  }

  const currentRecord = await AcademicStandingHistory.findOneAndUpdate(
    { student: studentId, term: termId },
    {
      $set: { standing: normalizedStanding },
      $setOnInsert: {
        student: studentId,
        term: termId
      }
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true
    }
  );
  // Keep the student's current standing synchronized with the current term.
  if (term.isCurrent) {
    await StudentProfile.findByIdAndUpdate(studentId, {
      $set: { academicStanding: normalizedStanding }
    });
  }

  const allTerms = await AcademicTerm.find()
    .sort({ termStart: 1, _id: 1 })
    .select('_id termCode termStart')
    .lean();

  const currentIndex = allTerms.findIndex(
    item => item._id.toString() === termId.toString()
  );

  if (currentIndex <= 0) {
    return {
      record: currentRecord,
      warningEmailSent: false,
      reason: 'There is no previous academic term to compare.'
    };
  }

  const previousTerm = allTerms[currentIndex - 1];

  const previousRecord = await AcademicStandingHistory.findOne({
    student: studentId,
    term: previousTerm._id
  });

  if (
    normalizedStanding !== 'Probation' ||
    !previousRecord ||
    previousRecord.standing !== 'Probation'
  ) {
    return {
      record: currentRecord,
      warningEmailSent: false,
      reason: 'Two consecutive probation semesters were not found.'
    };
  }

  const user = student.user;

  if (!user || !user.email) {
    return {
      record: currentRecord,
      warningEmailSent: false,
      reason: 'Student email address was not found.'
    };
  }

  const claimTime = new Date();

  const claimedRecord = await AcademicStandingHistory.findOneAndUpdate(
    {
      _id: currentRecord._id,
      warningEmailSentAt: null
    },
    {
      $set: { warningEmailSentAt: claimTime }
    },
    { new: true }
  );

  if (!claimedRecord) {
    return {
      record: currentRecord,
      warningEmailSent: false,
      reason: 'The warning email was already sent.'
    };
  }

  const sent = await sendEmail({
    email: user.email,
    studentName: user.fullName,
    termCode: term.termCode
  });

  if (!sent) {
    await AcademicStandingHistory.updateOne(
      {
        _id: currentRecord._id,
        warningEmailSentAt: claimTime
      },
      {
        $set: { warningEmailSentAt: null }
      }
    );
  }

  return {
    record: currentRecord,
    warningEmailSent: sent,
    reason: sent
      ? 'Warning email sent after two consecutive probation semesters.'
      : 'Email delivery failed; the warning can be retried.'
  };
}

module.exports = { recordAcademicStanding };
