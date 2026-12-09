const express = require('express');
const academicStandingRoutes = require('./routes/academicStanding');
const cors = require('cors');
const mongoose = require('mongoose');
const { parse } = require('csv-parse/sync');
const { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const schedulingPreferenceRoutes = require('./routes/schedulingPreferences');
const User = require('./models/User');
const AuthSession = require('./models/AuthSession');
const GoogleOAuthState = require('./models/GoogleOAuthState');
const CalendarIntegration = require('./models/CalendarIntegration');
const {
  createGoogleOAuthClient,
  createAuthorizationUrl,
  getGoogleAccountInfo,
  buildConnectionUpdate,
  calendarLink,
  requireCalendarPermission,
  isGoogleScopeError,
  calendarPermissionError
} = require('./services/googleCalendar');
const { decryptToken } = require('./services/tokenEncryption');
const { syncGoogleCalendar } = require('./services/googleCalendarSync');
const AuthRateLimit = require('./models/AuthRateLimit');
const StudentProfile = require('./models/StudentProfile');
const AcademicTerm = require('./models/AcademicTerm');
const Course = require('./models/Course');
const courseOfferingRoutes = require('./routes/courseOfferings');
const scheduleTemplateRoutes = require('./routes/scheduleTemplates');
const scheduleRoutes = require('./routes/schedules');
const walletRoutes = require('./routes/wallet');
const advisingStudentRoutes = require('./routes/advisingStudents');
const academicHistoryRoutes = require('./routes/academicHistory');
const Schedule = require('./models/Schedule');
const Notification = require('./models/Notification');
const AdvisorAssignmentHistory = require('./models/AdvisorAssignmentHistory');
const transaction = require('./services/transactions');
const { hashPassword, verifyPassword, validatePassword } = require('./utils/passwords');
const { getCurrentTerm } = require('./utils/currentTerm');
const { isBachelorProjectCourse } = require('./utils/bachelorProject');
const { studentWorkflowStages, studentListItem } = require('./services/studentDirectory');
const sendResetEmail = require('./services/resetEmail');
const { generateAdvisorPassword, nameFromEmail, sendAdvisingSystemEmail } = require('./services/advisingEmail');
const { createInAppNotification } = require('./services/notificationService');
const { runAdvisingDeadlineReminders } = require('./services/advisingDeadlineReminder');

const { sessionTokenHash: tokenHash, validRoleEmail, readSessionToken, resolveSession, sessionFailureMessage } = require('./services/sessionAuth');
const { disconnectSession: disconnectChatSession } = require('./services/advisingChatRealtime');
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => /^[^\s@]+@(student\.)?guc\.edu\.eg$/.test(email) && email.length <= 254;
const safeUser = user => ({ id: String(user._id), fullName: user.fullName, email: user.email, role: user.role });
const readToken = req => readSessionToken(req.headers.cookie);

function validateCourseCsv(csvText) {
  const requiredColumns = [
    'course code',
    'name',
    'credit hours',
    'course type',
    'faculty/major',
    'recommended semester',
    'offering season',
    'prerequisites'
  ];

  let rows;

  try {
    rows = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true
    });
  } catch (error) {
    return {
      valid: false,
      errors: [
        {
          row: 1,
          message: `Invalid CSV format: ${error.message}`
        }
      ]
    };
  }

  if (rows.length === 0) {
    return {
      valid: false,
      errors: [
        {
          row: 1,
          message: 'CSV file contains no data rows.'
        }
      ]
    };
  }

  const actualColumns = Object.keys(rows[0]).map(column =>
    column.trim().toLowerCase()
  );

  const missingColumns = requiredColumns.filter(
    column => !actualColumns.includes(column)
  );

  if (missingColumns.length > 0) {
    return {
      valid: false,
      errors: [
        {
          row: 1,
          message: `Missing required columns: ${missingColumns.join(', ')}.`
        }
      ]
    };
  }

  const errors = [];
  const seenCourseCodes = new Set();
  const validatedRows = [];

  rows.forEach((row, index) => {
    const rowNumber = index + 2;

    const courseCode = String(row['course code'] || '').trim();
    const name = String(row['name'] || '').trim();
    const creditHours = String(row['credit hours'] || '').trim();
    const courseType = String(row['course type'] || '').trim();
    const facultyMajor = String(row['faculty/major'] || '').trim();
    const recommendedSemester = String(
      row['recommended semester'] || ''
    ).trim();
    const offeringSeason = String(
      row['offering season'] || ''
    ).trim();
    const prerequisites = String(
      row['prerequisites'] || ''
    ).trim();

    if (!courseCode) {
      errors.push({
        row: rowNumber,
        message: 'Course code is required.'
      });
    }

    if (!name) {
      errors.push({
        row: rowNumber,
        message: 'Course name is required.'
      });
    }
    if (isBachelorProjectCourse({ courseCode, title: name })) {
      errors.push({ row: rowNumber, message: 'Set the bachelor project season in the advising draft.' });
    }

    const credits = Number(creditHours);

    if (!creditHours || !Number.isFinite(credits) || credits <= 0) {
      errors.push({
        row: rowNumber,
        message: 'Credit hours must be a positive number.'
      });
    }

    const normalizedType =
      courseType.charAt(0).toUpperCase() +
      courseType.slice(1).toLowerCase();

    if (!['Core', 'Elective', 'Huma'].includes(normalizedType)) {
      errors.push({
        row: rowNumber,
        message: 'Course type must be Core, Elective, or Huma.'
      });
    }

    if (!facultyMajor) {
      errors.push({
        row: rowNumber,
        message: 'Faculty/major is required.'
      });
    }

    const semester = Number(recommendedSemester);

    if (
      !recommendedSemester ||
      !Number.isInteger(semester) ||
      semester <= 0
    ) {
      errors.push({
        row: rowNumber,
        message: 'Recommended semester must be a positive integer.'
      });
    }

    const normalizedSeason =
      offeringSeason.charAt(0).toUpperCase() +
      offeringSeason.slice(1).toLowerCase();

    if (!['Winter', 'Spring', 'Summer'].includes(normalizedSeason)) {
      errors.push({
        row: rowNumber,
        message: 'Offering season must be Winter, Spring, or Summer.'
      });
    }

    const normalizedCode = courseCode.toUpperCase();

    if (seenCourseCodes.has(normalizedCode)) {
      errors.push({
        row: rowNumber,
        message: `Duplicate course code "${courseCode}" in CSV.`
      });
    }

    seenCourseCodes.add(normalizedCode);

    validatedRows.push({
      courseCode,
      title: name,
      credits,
      courseType: normalizedType,
      faculty: facultyMajor,
      major: facultyMajor,
      recommendedSemester: semester,
      offeringSeason: normalizedSeason,
      prerequisites
    });
  });

  return {
    valid: errors.length === 0,
    errors,
    rows: validatedRows
  };
}

async function resolveCoursePrerequisites(prerequisiteText) {
  if (!prerequisiteText || !prerequisiteText.trim()) {
    return { prerequisites: [] };
  }

  const prerequisiteCodes = prerequisiteText
    .split(';')
    .map(code => code.trim().toUpperCase())
    .filter(Boolean);

  const uniqueCodes = [...new Set(prerequisiteCodes)];

  const courses = await Course.find({
    courseCode: { $in: uniqueCodes }
  }).select('_id courseCode');

  const courseMap = new Map(
    courses.map(course => [
      course.courseCode.toUpperCase(),
      course._id
    ])
  );

  const missingCodes = uniqueCodes.filter(
    code => !courseMap.has(code)
  );

  if (missingCodes.length > 0) {
    return {
      error: `Prerequisite course(s) not found: ${missingCodes.join(', ')}.`
    };
  }

  return {
    prerequisites: uniqueCodes.map(code => courseMap.get(code))
  };
}
function createApp({ secret = process.env.AUTH_SECRET, origin = process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  sendEmail = sendResetEmail, rateLimit = true, remindAdvisingDeadlines = runAdvisingDeadlineReminders } = {}) {
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET must contain at least 32 characters');
  const app = express();
  app.disable('x-powered-by');
  async function remindForTerm(term) {
    try { return await remindAdvisingDeadlines({ termId: term._id }); }
    catch (error) {
      console.error('Advising reminder check after term save failed:', error.message);
      return { failed: 1 };
    }
  }
  app.use(cors({ origin, credentials: true }));
  // Stripe signs raw bytes. This exact endpoint precedes JSON parsing and the
  // browser-origin guard; its HMAC verification replaces browser authentication.
  app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json(await require('./services/extraHourSettlement').handleStripeEvent(req.body, req.get('Stripe-Signature'))); }
    catch (error) { res.status(error.status || 500).json({ message: error.status ? error.message : 'Stripe event could not be processed. Retry delivery.' }); }
  });
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (req.get('X-Requested-With') !== 'GUC-Portal' || (req.get('Origin') && req.get('Origin') !== origin))) {
      return res.status(403).json({ message: 'Request origin could not be verified.' });
    }
    next();
  });
  const digest = value => createHmac('sha256', secret).update(value).digest('hex');
  const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' };
  const clearCookie = res => res.clearCookie('guc_session', cookieOptions);
  const otpHash = (email, code) => digest('reset:' + email + ':' + code);
  const dummyHash = hashPassword(randomBytes(32).toString('hex'));

  async function throttle(req, res, next) {
    if (!rateLimit) return next();
    const window = Math.floor(Date.now() / 900000);
    const email = normalizeEmail(req.body?.email);
    for (const [kind, value, limit] of [['ip', req.ip, 60], ['email', email, 10]]) {
      const key = digest(req.path + ':' + kind + ':' + value + ':' + window);
      let record;
      try {
        record = await AuthRateLimit.findOneAndUpdate({ _id: key }, {
          $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * 900000) }
        }, { upsert: true, returnDocument: 'after' });
      } catch (error) {
        if (error.code !== 11000) throw error;
        record = await AuthRateLimit.findOneAndUpdate({ _id: key }, { $inc: { count: 1 } }, { returnDocument: 'after' });
      }
      if (record.count > limit) {
        res.set('Retry-After', String(Math.ceil(((window + 1) * 900000 - Date.now()) / 1000)));
        return res.status(429).json({ message: 'Too many attempts. Please try again later.' });
      }
    }
    next();
  }
  async function authenticated(req, res, next) {
    const { user, reason } = await resolveSession(readToken(req));
    if (!user) {
      clearCookie(res);
      return res.status(401).json({ message: sessionFailureMessage(reason) });
    }
    req.user = user;
    next();
  }

  function authorize(roles) {
    return (req, res, next) => {
      if (!roles.includes(req.user.role)) return res.status(403).json({ message: 'You do not have permission to perform this action.' });
      next();
    };
  }

  app.get('/', (req, res) => res.send('Backend is running!'));
  app.get('/api/message', (req, res) => res.json({ message: 'Hello from the Express backend!' }));

  app.post('/api/auth/login', throttle, async (req, res) => {
    const email = normalizeEmail(req.body?.email), password = req.body?.password;
    if (!validEmail(email) || typeof password !== 'string' || password.length < 1 || password.length > 128) {
      return res.status(400).json({ message: 'Enter a valid GUC email and password.' });
    }
    const user = await User.findOne({ email }).select('+password +authVersion');
    const matches = await verifyPassword(password, user?.password || await dummyHash);
    if (!user || !matches || user.accountStatus !== 'Active' || !validRoleEmail(user)) {
      return res.status(401).json({ message: 'Invalid credentials or inactive account.' });
    }
    if (user.role === 'Advisor' && !user.inAdvisingSystem) {
      return res.status(403).json({ message: 'Your advisor account has not been added to the advising system by a coordinator.' });
    }
    const token = randomBytes(32).toString('hex');
    const existing = readToken(req);
    if (existing) await AuthSession.deleteOne({ tokenHash: tokenHash(existing) });
    const expiresAt = new Date(Date.now() + 8 * 3600000);
    await AuthSession.create({ tokenHash: tokenHash(token), user: user._id, authVersion: user.authVersion || 0, expiresAt });
    res.cookie('guc_session', token, { ...cookieOptions, maxAge: 8 * 3600000 });
    res.json({ user: safeUser(user) });
  });

  app.post('/api/auth/password-reset/request', throttle, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ message: 'Enter a valid GUC email.' });
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    const hash = otpHash(email, code);
    const user = await User.findOneAndUpdate({
      email, accountStatus: 'Active', $or: [
        { passwordResetSentAt: { $exists: false } }, { passwordResetSentAt: { $lt: new Date(Date.now() - 60000) } }
      ]
    }, {
      $set: {
        passwordResetToken: hash, passwordResetExpires: new Date(Date.now() + 600000),
        passwordResetAttempts: 0, passwordResetSentAt: new Date()
      }
    }, { returnDocument: 'after' });
    if (user && validRoleEmail(user)) {
      try { await sendEmail({ email: user.email, code }); }
      catch {
        await User.updateOne({ _id: user._id, passwordResetToken: hash }, {
          $unset: {
            passwordResetToken: '', passwordResetExpires: '', passwordResetSentAt: ''
          }
        });
        console.error('Password reset email delivery failed. Check SMTP configuration.');
      }
    }
    res.status(202).json({ message: 'If an active account exists, a reset code will be sent to its GUC email.' });
  });

  app.post('/api/auth/password-reset/confirm', throttle, async (req, res) => {
    const email = normalizeEmail(req.body?.email), code = req.body?.code, password = req.body?.password;
    if (!validEmail(email) || typeof code !== 'string' || !/^\d{6}$/.test(code) || !validatePassword(password)) {
      return res.status(400).json({ message: 'Enter your GUC email, six-digit code and a password of 12–128 characters.' });
    }
    const invalid = () => res.status(400).json({ message: 'The code is invalid, expired or has too many failed attempts.' });
    const user = await User.findOneAndUpdate({
      email, accountStatus: 'Active', passwordResetExpires: { $gt: new Date() },
      passwordResetToken: { $exists: true }, passwordResetAttempts: { $lt: 5 }
    }, { $inc: { passwordResetAttempts: 1 } }, { returnDocument: 'after' }).select('+passwordResetToken');
    if (!user || !validRoleEmail(user)) return invalid();
    const expected = Buffer.from(user.passwordResetToken, 'hex'), supplied = Buffer.from(otpHash(email, code), 'hex');
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return invalid();
    const hashedPassword = await hashPassword(password);
    const result = await User.updateOne({
      _id: user._id, accountStatus: 'Active', passwordResetToken: user.passwordResetToken,
      passwordResetExpires: { $gt: new Date() }, passwordResetAttempts: { $lte: 5 }
    }, {
      $set: { password: hashedPassword }, $inc: { authVersion: 1 },
      $unset: { passwordResetToken: '', passwordResetExpires: '', passwordResetSentAt: '', passwordResetAttempts: '' }
    });
    if (!result.modifiedCount) return invalid();
    clearCookie(res);
    res.json({ message: 'Password reset. Log in with your new password.' });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = readToken(req);
    if (token) {
      await AuthSession.deleteOne({ tokenHash: tokenHash(token) });
      // REQ 156: a logged-out session must not keep a live private-chat socket.
      disconnectChatSession(tokenHash(token));
    }
    clearCookie(res);
    res.sendStatus(204);
  });

  app.get('/api/me', authenticated, async (req, res) => {
    const profile = safeUser(req.user);
    if (req.user.role === 'Student') {
      const student = await StudentProfile.findOne({ user: req.user._id }).populate('assignedAdvisor', 'fullName email');
      if (!student) return res.status(409).json({ message: 'Your student profile has not been configured. Please contact administration.' });
      const term = await getCurrentTerm();
      const schedule = term && await Schedule.findOne({ student: student._id, term: term._id }).select('status');
      profile.student = {
        studentId: student.studentId, studentType: student.studentType, major: student.major,
        currentSemester: student.currentSemester, academicStanding: student.academicStanding || 'Not recorded',
        assignedAdvisor: student.assignedAdvisor ? { fullName: student.assignedAdvisor.fullName, email: student.assignedAdvisor.email } : null,
        scheduleStatus: schedule?.status || (term ? 'Not Started' : 'No current term')
      };
    }
    res.json({ profile });
  });

  app.get('/api/notifications', authenticated, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const before = req.query.before;
    if (before && (typeof before !== 'string' || !mongoose.isObjectIdOrHexString(before))) return res.status(400).json({ message: 'Invalid notification cursor.' });
    const filter = { recipient: req.user._id, channel: 'InApp' };
    const notifications = await Notification.find({ ...filter, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 }).limit(21).select('title message type isRead readAt createdAt').lean();
    const hasMore = notifications.length > 20;
    const items = notifications.slice(0, 20);
    res.json({
      notifications: items, nextCursor: hasMore ? String(items.at(-1)._id) : null,
      unreadCount: await Notification.countDocuments({ ...filter, isRead: false })
    });
  });

  const escapeFilterRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  app.get('/api/students/filter-options', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    try {
      const [distinctMajors, distinctStandings, distinctSemesters, distinctBlockingSteps, assignedAdvisorIds] = await Promise.all([
        StudentProfile.distinct('major'),
        StudentProfile.distinct('academicStanding'),
        StudentProfile.distinct('currentSemester'),
        StudentProfile.distinct('blockingStep'),
        StudentProfile.distinct('assignedAdvisor')
      ]);

      const advisors = await User.find({
        $or: [
          { role: 'Advisor', inAdvisingSystem: true },
          { _id: { $in: assignedAdvisorIds.filter(Boolean) } }
        ]
      }).select('fullName email').sort({ fullName: 1 });

      const allMajors = Array.from(new Set(['Computer Science', 'DMET', ...distinctMajors.filter(Boolean)])).sort();
      const allStandings = Array.from(new Set(['Good', 'Warning', 'Probation', ...distinctStandings.filter(Boolean)])).sort();
      const allSemesters = Array.from(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, ...distinctSemesters.filter(Number.isFinite)])).sort((a, b) => a - b);
      const allBlockingSteps = Array.from(new Set([
        'Advisor draft schedule',
        'Student review',
        'Change request pending',
        'Pending approval',
        'Payment choice',
        'Ready to process',
        ...distinctBlockingSteps.filter(Boolean)
      ])).sort();

      const workflowStatuses = [
        {
          group: 'Normal Student Statuses',
          items: [
            { value: 'ScheduleAssigned', label: 'Schedule Assigned' },
            { value: 'SwapRequestOpen', label: 'Swap Request Open' },
            { value: 'SwapCompleted', label: 'Swap Completed' },
            { value: 'SwapWithdrawn', label: 'Swap Withdrawn' },
            { value: 'SwapExpired', label: 'Swap Expired' }
          ]
        },
        {
          group: 'Advising Student Statuses',
          items: [
            { value: 'Not Started', label: 'Not Started' },
            { value: 'Draft', label: 'Draft' },
            { value: 'ReadyForReview', label: 'Ready for Student Review' },
            { value: 'ChangeRequestPending', label: 'Change Request Pending' },
            { value: 'PendingApproval', label: 'Pending Approval' },
            { value: 'AwaitingPaymentChoice', label: 'Awaiting Payment Choice' },
            { value: 'Deferred', label: 'Deferred to Next Installment' },
            { value: 'ReadyToProcess', label: 'Ready to Process' },
            { value: 'Processed', label: 'Processed' },
            { value: 'Reopened', label: 'Reopened' }
          ]
        }
      ];

      res.json({
        studentTypes: ['Normal', 'Advising'],
        advisors: advisors.map(a => ({ id: String(a._id), fullName: a.fullName, email: a.email })),
        majors: allMajors,
        semesters: allSemesters,
        standings: allStandings,
        blockingSteps: allBlockingSteps,
        accountStatuses: ['Active', 'Inactive'],
        workflowStatuses
      });
    } catch (error) {
      console.error('Failed to load filter options:', error);
      res.status(500).json({ message: 'Failed to load filter options.' });
    }
  });

  app.get('/api/students', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    const { search, studentType, advisorId, assignedAdvisor, major, semester, currentSemester, standing, academicStanding, workflowStatus, blockingStep, accountStatus, cursor } = req.query;
    const countOnly = req.query.countOnly === 'true';

    const match = {};

    // 1. Profile Filters
    if (studentType) match.studentType = studentType;

    const chosenAdvisor = advisorId || assignedAdvisor;
    if (chosenAdvisor === 'unassigned' || chosenAdvisor === 'none') {
      match.$or = [{ assignedAdvisor: null }, { assignedAdvisor: { $exists: false } }];
    } else if (chosenAdvisor && mongoose.isObjectIdOrHexString(chosenAdvisor)) {
      match.assignedAdvisor = new mongoose.Types.ObjectId(chosenAdvisor);
    }

    if (major) match.major = major;

    const sem = semester || currentSemester;
    if (sem && !Number.isNaN(parseInt(sem, 10))) match.currentSemester = parseInt(sem, 10);

    const standingVal = standing || academicStanding;
    if (standingVal) {
      if (/^good/i.test(standingVal.trim())) {
        match.academicStanding = { $regex: /^good/i };
      } else {
        match.academicStanding = new RegExp('^' + escapeFilterRegex(standingVal.trim()) + '$', 'i');
      }
    }

    if (blockingStep) {
      const stepTrimmed = blockingStep.trim();
      if (stepTrimmed.toLowerCase() === 'none') {
        const noneCond = [{ blockingStep: null }, { blockingStep: { $exists: false } }, { blockingStep: '' }];
        if (match.$or) {
          match.$and = [{ $or: match.$or }, { $or: noneCond }];
          delete match.$or;
        } else {
          match.$or = noneCond;
        }
      } else {
        match.blockingStep = new RegExp('^' + escapeFilterRegex(stepTrimmed) + '$', 'i');
      }
    }

    // 2. Pagination (Cursor)
    if (!countOnly && cursor && mongoose.isObjectIdOrHexString(cursor)) {
      match._id = { $lt: new mongoose.Types.ObjectId(cursor) };
    }

    // Build Aggregation Pipeline
    const pipeline = [
      { $match: match },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
    ];

    // 3. User-level filters (Account Status & Search)
    const userMatch = {};
    if (accountStatus) userMatch['user.accountStatus'] = accountStatus;

    if (search && search.trim()) {
      const regex = new RegExp(escapeFilterRegex(search.trim()), 'i');
      const searchOr = [
        { 'user.fullName': regex },
        { 'user.email': regex },
        { studentId: regex }
      ];

      if (Object.keys(userMatch).length > 0) {
        pipeline.push({ $match: { $and: [{ 'user.accountStatus': accountStatus }, { $or: searchOr }] } });
      } else {
        pipeline.push({ $match: { $or: searchOr } });
      }
    } else if (Object.keys(userMatch).length > 0) {
      pipeline.push({ $match: userMatch });
    }

    if (!countOnly) pipeline.push({ $sort: { _id: -1 } });

    // Workflow status resolution map (REQ 6 & REQ 8)
    const workflowStatusAliases = {
      'not started': 'Not Started',
      'draft': 'Draft',
      'ready for student review': 'ReadyForReview',
      'ready for review': 'ReadyForReview',
      'readyforreview': 'ReadyForReview',
      'change request pending': 'ChangeRequestPending',
      'changerequestpending': 'ChangeRequestPending',
      'pending approval': 'PendingApproval',
      'pendingapproval': 'PendingApproval',
      'awaiting payment choice': 'AwaitingPaymentChoice',
      'awaitingpaymentchoice': 'AwaitingPaymentChoice',
      'deferred to next installment': 'Deferred',
      'deferred': 'Deferred',
      'ready to process': 'ReadyToProcess',
      'readytoprocess': 'ReadyToProcess',
      'processed': 'Processed',
      'reopened': 'Reopened',
      'schedule assigned': 'ScheduleAssigned',
      'scheduleassigned': 'ScheduleAssigned',
      'swap request open': 'SwapRequestOpen',
      'swaprequestopen': 'SwapRequestOpen',
      'swap completed': 'SwapCompleted',
      'swapcompleted': 'SwapCompleted',
      'swap withdrawn': 'SwapWithdrawn',
      'swapwithdrawn': 'SwapWithdrawn',
      'swap expired': 'SwapExpired',
      'swapexpired': 'SwapExpired'
    };

    const resolvedStatus = workflowStatus && workflowStatus.trim()
      ? (workflowStatusAliases[workflowStatus.trim().toLowerCase()] || workflowStatus.trim())
      : null;

    try {
      // REQ 6: the workflow status is calculated for the current term, so a status filter runs
      // after the calculation; without one, only the requested page is looked up.
      const term = !countOnly || resolvedStatus ? await getCurrentTerm() : null;
      if (!countOnly && !resolvedStatus) pipeline.push({ $limit: 21 });
      if (!countOnly || resolvedStatus) pipeline.push(...studentWorkflowStages(term?._id ?? null));
      if (resolvedStatus) pipeline.push({ $match: { workflowStatus: resolvedStatus } });

      if (countOnly) {
        const [count] = await StudentProfile.aggregate([...pipeline, { $count: 'total' }]);
        return res.json({ total: count?.total ?? 0 });
      }
      if (resolvedStatus) pipeline.push({ $limit: 21 });

      const results = await StudentProfile.aggregate(pipeline);

      const hasMore = results.length > 20;
      const items = results.slice(0, 20).map(s => ({
        ...studentListItem(s),
        user: { ...safeUser(s.user), accountStatus: s.user.accountStatus }
      }));

      res.json({
        term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null,
        students: items,
        nextCursor: hasMore ? String(items.at(-1)._id) : null
      });
    } catch (error) {
      console.error('Aggregation failed:', error);
      res.status(500).json({ message: 'Internal server error during student fetch.' });
    }
  });

  app.get('/api/students/:id', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Invalid student ID.' });
    const student = await StudentProfile.findById(req.params.id).populate('user').populate('assignedAdvisor', 'fullName email');
    if (!student || !student.user) return res.status(404).json({ message: 'Student not found.' });
    // Include accountStatus so the Administrator can toggle it from the detail view
    res.json({ student, user: { ...safeUser(student.user), accountStatus: student.user.accountStatus } });
  });

  // Req 14: Change only the assignment; academic and scheduling records stay intact.
  app.patch('/api/students/:id/advisor', authenticated, authorize(['Coordinator']), async (req, res) => {
    const advisorId = req.body?.advisorId;
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !mongoose.isObjectIdOrHexString(advisorId)) {
      return res.status(400).json({ message: 'Select a valid student and advisor.' });
    }
    const result = await transaction(async session => {
      const student = await StudentProfile.findById(req.params.id).session(session);
      if (!student) return { status: 404, message: 'Student not found.' };
      if (student.studentType !== 'Advising') return { status: 400, message: 'Only advising students can be assigned an advisor.' };
      const advisor = await User.findOne({ _id: advisorId, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true }).session(session);
      if (!advisor || !validRoleEmail(advisor)) return { status: 400, message: 'Choose an active advisor in the advising system.' };
      const assignedAdvisor = { _id: advisor._id, fullName: advisor.fullName, email: advisor.email };
      if (String(student.assignedAdvisor) === String(advisor._id)) return { assignedAdvisor, message: 'This advisor is already assigned.' };
      const now = new Date();
      const previous = student.assignedAdvisor;
      const closed = await AdvisorAssignmentHistory.updateMany({ student: student._id, removedAt: null }, { $set: { removedAt: now } }, { session });
      // Retain a legacy assignment even when it predates assignment auditing.
      if (previous && !closed.matchedCount) {
        await AdvisorAssignmentHistory.create([{
          student: student._id, advisor: previous,
          assignedAt: now, assignmentStartUnknown: true, removedAt: now
        }], { session });
      }
      student.assignedAdvisor = advisor._id;
      student.lastUpdate = now;
      await student.save({ session });
      await AdvisorAssignmentHistory.create([{ student: student._id, advisor: advisor._id, assignedAt: now, assignedBy: req.user._id }], { session });
      await createInAppNotification({
        recipient: advisor._id, type: 'AdvisorAssigned', title: 'New student assigned',
        message: `Student ${student.studentId} has been assigned to you. Open Advising students to view the assignment.`,
        relatedEntityType: 'StudentProfile', relatedEntityId: student._id
      }, session);
      return {
        assignedAdvisor,
        changed: true,
        studentId: student._id,
        message: previous ? 'Advisor reassigned successfully.' : 'Advisor assigned successfully.'
      };
    });
    res.status(result.status || 200).json(result);
  });

  // Req 10: Activate or deactivate a user account (Administrator only)
  // Deactivation prevents login without deleting academic, scheduling or audit history.
  app.patch('/api/users/:id/status', authenticated, authorize(['Administrator']), async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }

    const { accountStatus } = req.body;
    if (accountStatus !== 'Active' && accountStatus !== 'Inactive') {
      return res.status(400).json({ message: 'accountStatus must be "Active" or "Inactive".' });
    }

    // An Administrator cannot deactivate their own account
    if (String(req.user._id) === req.params.id && accountStatus === 'Inactive') {
      return res.status(403).json({ message: 'You cannot deactivate your own account.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    // No-op if already in the requested state
    if (user.accountStatus === accountStatus) {
      return res.json({ user: safeUser(user), message: `Account is already ${accountStatus}.` });
    }

    user.accountStatus = accountStatus;
    await user.save();

    // On deactivation: immediately invalidate all active sessions so the user
    // is forced out on their next request without waiting for token expiry.
    if (accountStatus === 'Inactive') {
      await AuthSession.deleteMany({ user: user._id });
    }

    res.json({ user: safeUser(user), message: `Account has been ${accountStatus === 'Active' ? 'activated' : 'deactivated'}.` });
  });

  // Req 11: Add an advisor using the advisor's GUC email (Coordinator / Administrator)
  // Note: When a valid email is entered, the advisor's full name is displayed.
  // Advisor's account is created in database upon addition.
  app.get('/api/advisors/lookup', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    const email = normalizeEmail(req.query.email);
    if (!email || !email.endsWith('@guc.edu.eg')) {
      return res.status(400).json({ message: 'Enter a valid staff GUC email (@guc.edu.eg).' });
    }
    const user = await User.findOne({ email });
    if (user) {
      return res.json({
        found: true,
        existsInDb: true,
        user: {
          id: String(user._id),
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          inAdvisingSystem: !!user.inAdvisingSystem,
          accountStatus: user.accountStatus
        }
      });
    }

    // If account does not exist yet in DB, derive full name from GUC email prefix
    const derivedName = nameFromEmail(email);
    res.json({
      found: true,
      existsInDb: false,
      user: {
        fullName: derivedName,
        email,
        role: 'Advisor',
        inAdvisingSystem: false,
        accountStatus: 'Active'
      }
    });
  });

  app.post('/api/advisors', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!email || !email.endsWith('@guc.edu.eg')) {
      return res.status(400).json({ message: 'Enter a valid staff GUC email (@guc.edu.eg).' });
    }

    let user = await User.findOne({ email });

    if (user && user.accountStatus === 'Inactive') {
      return res.status(400).json({ message: 'Cannot add an inactive user account to the advising system.' });
    }

    if (user && user.role === 'Advisor' && user.inAdvisingSystem) {
      return res.status(409).json({ message: `${user.fullName} is already an active advisor in the advising system.` });
    }

    // Generate credentials matching project pattern (AdvisorPass<6digits>!)
    const generatedPassword = generateAdvisorPassword();

    if (!user) {
      // Create new advisor account in database
      const fullName = (typeof req.body?.fullName === 'string' && req.body.fullName.trim()) || nameFromEmail(email);
      user = new User({
        fullName,
        email,
        password: generatedPassword,
        role: 'Advisor',
        inAdvisingSystem: true,
        accountStatus: 'Active'
      });
      await user.save();
    } else {
      // Update existing account
      user.role = 'Advisor';
      user.inAdvisingSystem = true;
      user.password = generatedPassword;
      await user.save();
    }

    // Send advising email and print prominent banner to server terminal (Req 13)
    await sendAdvisingSystemEmail({
      email: user.email,
      advisorName: user.fullName,
      action: 'added',
      coordinatorName: req.user.fullName,
      password: generatedPassword
    });

    // Create InApp notification for the added advisor
    await Notification.create({
      recipient: user._id,
      type: 'AdvisingSystem',
      channel: 'InApp',
      title: 'Added to Advising System',
      message: `You have been added to the advising system as an advisor by ${req.user.fullName}.`
    });

    res.status(201).json({
      message: `${user.fullName} has been successfully added to the advising system.`,
      advisor: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        inAdvisingSystem: user.inAdvisingSystem,
        accountStatus: user.accountStatus
      },
      generatedPassword
    });
  });

  // Req 12: Remove an advisor from the advising system using the advisor's GUC email
  // Note: Removing an advisor does not delete the advisor's previous actions from schedule activity history.
  // Req 13: Advisor receives email when removed.
  app.delete('/api/advisors', authenticated, authorize(['Coordinator', 'Administrator']), async (req, res) => {
    const email = normalizeEmail(req.body?.email || req.query.email);
    if (!email || !email.endsWith('@guc.edu.eg')) {
      return res.status(400).json({ message: 'Enter a valid staff GUC email (@guc.edu.eg).' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: 'Advisor not found with this email.' });
    }

    if (!user.inAdvisingSystem) {
      return res.status(400).json({ message: `${user.fullName} is not currently an active advisor in the advising system.` });
    }

    // Mark as removed from advising system
    user.inAdvisingSystem = false;
    await user.save();

    // Immediately revoke all active sessions for this advisor (forcing logout)
    await AuthSession.deleteMany({ user: user._id });

    // Unassign this advisor from active student profiles
    await StudentProfile.updateMany({ assignedAdvisor: user._id }, { $unset: { assignedAdvisor: '' } });

    // CRITICAL: ScheduleActivity records and audit trails are 100% PRESERVED.
    // No activity logs are deleted.

    // Send removal email & print notice to console terminal (Req 13)
    await sendAdvisingSystemEmail({
      email: user.email,
      advisorName: user.fullName,
      action: 'removed',
      coordinatorName: req.user.fullName
    });

    // Create InApp notification for the removed advisor
    await Notification.create({
      recipient: user._id,
      type: 'AdvisingSystem',
      channel: 'InApp',
      title: 'Removed from Advising System',
      message: `You have been removed from the active advising system by ${req.user.fullName}. Your past schedule activity history has been preserved.`
    });

    res.json({
      message: `${user.fullName} has been removed from the advising system. All schedule activity history has been retained.`,
      advisor: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        inAdvisingSystem: false
      }
    });
  });

  app.get('/api/advisors', authenticated, async (req, res) => {
    const advisors = await User.find({ role: 'Advisor', inAdvisingSystem: true })
      .select('fullName email role accountStatus inAdvisingSystem createdAt')
      .sort({ fullName: 1 });

    res.json({
      advisors: advisors.map(a => ({
        id: String(a._id),
        fullName: a.fullName,
        email: a.email,
        role: a.role,
        inAdvisingSystem: !!a.inAdvisingSystem,
        accountStatus: a.accountStatus,
        createdAt: a.createdAt
      }))
    });
  });

  app.patch('/api/notifications/:id/read', authenticated, async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Invalid notification ID.' });
    const filter = { _id: req.params.id, recipient: req.user._id, channel: 'InApp' };
    const notification = await Notification.findOneAndUpdate({ ...filter, isRead: false }, {
      $set: { isRead: true, readAt: new Date() }
    }, { returnDocument: 'after' }).select('title message type isRead readAt createdAt') ||
      await Notification.findOne(filter).select('title message type isRead readAt createdAt');
    if (!notification) return res.status(404).json({ message: 'Notification not found.' });
    res.json({ notification });
  });

  // REQ 16 - Create Academic Term
  app.post('/api/academic-terms', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      const {
        year,
        season,
        termCode,
        termStart,
        termEnd,
        teachingStart,
        teachingEnd,
        advisingDeadline,
        swapDeadline
      } = req.body;

      if (
        year === undefined ||
        !season ||
        !termCode ||
        !termStart ||
        !termEnd ||
        !teachingStart ||
        !teachingEnd ||
        !advisingDeadline ||
        !swapDeadline
      ) {
        return res.status(400).json({
          message: 'All academic term fields are required.'
        });
      }

      const existingTerm = await AcademicTerm.findOne({
        $or: [
          { termCode },
          { year: Number(year), season }
        ]
      });

      if (existingTerm) {
        return res.status(409).json({
          message: 'An academic term with this code or year and season already exists.'
        });
      }

      const term = await AcademicTerm.create({
        year: Number(year),
        season,
        termCode,
        termStart: new Date(termStart),
        termEnd: new Date(termEnd),
        teachingStart: new Date(teachingStart),
        teachingEnd: new Date(teachingEnd),
        advisingDeadline: new Date(advisingDeadline),
        swapDeadline: new Date(swapDeadline)
      });

      const reminderCheck = await remindForTerm(term);
      res.status(201).json({ term, reminderCheck });
    } catch (error) {
      console.error('Create academic term failed:', error);
      res.status(500).json({
        message: 'Failed to create academic term.'
      });
    }
  });

  // REQ 17/Academic Terms - View Academic Terms
  app.get('/api/academic-terms', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      const terms = await AcademicTerm.find()
        .sort({ termStart: -1 });

      res.json({ terms });
    } catch (error) {
      console.error('Get academic terms failed:', error);
      res.status(500).json({
        message: 'Failed to retrieve academic terms.'
      });
    }
  });


  app.patch('/api/academic-terms/:id', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({
          message: 'Invalid academic term ID.'
        });
      }

      const allowedFields = [
        'year',
        'season',
        'termCode',
        'termStart',
        'termEnd',
        'teachingStart',
        'teachingEnd',
        'advisingDeadline',
        'swapDeadline'
      ];

      const updates = {};

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates[field] = req.body[field];
        }
      }

      if (updates.year !== undefined) {
        updates.year = Number(updates.year);
      }

      const dateFields = [
        'termStart',
        'termEnd',
        'teachingStart',
        'teachingEnd',
        'advisingDeadline',
        'swapDeadline'
      ];

      for (const field of dateFields) {
        if (updates[field] !== undefined) {
          updates[field] = new Date(updates[field]);
        }
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          message: 'No valid fields were provided for update.'
        });
      }

      const term = await AcademicTerm.findByIdAndUpdate(
        req.params.id,
        updates,
        {
          new: true,
          runValidators: true
        }
      );

      if (!term) {
        return res.status(404).json({
          message: 'Academic term not found.'
        });
      }

      const reminderCheck = updates.advisingDeadline !== undefined ? await remindForTerm(term) : undefined;
      res.json({ term, ...(reminderCheck && { reminderCheck }) });
    } catch (error) {
      console.error('Update academic term failed:', error);

      if (error.code === 11000) {
        return res.status(409).json({
          message: 'An academic term with this code or year and season already exists.'
        });
      }

      res.status(500).json({
        message: 'Failed to update academic term.'
      });
    }
  });


  app.post('/api/courses', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      const {
        courseCode,
        title,
        credits,
        courseType,
        faculty,
        major,
        recommendedSemester,
        offeringSeason,
        prerequisites, restrictedWith
      } = req.body;

      if (
        !courseCode ||
        !title ||
        credits === undefined ||
        !courseType
      ) {
        return res.status(400).json({
          message: 'Course code, title, credits, and course type are required.'
        });
      }

      if (isBachelorProjectCourse({ courseCode, title })) {
        return res.status(400).json({ message: 'Set the bachelor project season in the advising draft.' });
      }

      const existingCourse = await Course.findOne({
        courseCode: courseCode.trim()
      });

      if (existingCourse) {
        return res.status(409).json({
          message: 'A course with this code already exists.'
        });
      }

      const course = await Course.create({
        courseCode: courseCode.trim(),
        title: title.trim(),
        credits: Number(credits),
        courseType,
        faculty: faculty?.trim() || undefined,
        major: major?.trim() || undefined,
        recommendedSemester:
          recommendedSemester === undefined
            ? undefined
            : Number(recommendedSemester),
        offeringSeason: offeringSeason || undefined,
        restrictedWith: Array.isArray(restrictedWith) ? restrictedWith : [],
        prerequisites: Array.isArray(prerequisites) ? prerequisites : []
      });

      res.status(201).json({ course });
    } catch (error) {
      console.error('Create course failed:', error);

      if (error.code === 11000) {
        return res.status(409).json({
          message: 'A course with this code already exists.'
        });
      }

      res.status(500).json({
        message: 'Failed to create course.'
      });
    }
  });


  app.get('/api/courses', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      const courses = await Course.find()
        .populate('prerequisites', 'courseCode title')
        .sort({ courseCode: 1 });

      res.json({ courses });
    } catch (error) {
      console.error('Get courses failed:', error);
      res.status(500).json({
        message: 'Failed to retrieve course catalogue.'
      });
    }
  });


  app.get('/api/courses/:id', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({
          message: 'Invalid course ID.'
        });
      }

      const course = await Course.findById(req.params.id)
        .populate('prerequisites', 'courseCode title');

      if (!course) {
        return res.status(404).json({
          message: 'Course not found.'
        });
      }

      res.json({ course });
    } catch (error) {
      console.error('Get course details failed:', error);
      res.status(500).json({
        message: 'Failed to retrieve course details.'
      });
    }
  });

  // REQ 20 - Update Course
  app.patch('/api/courses/:id', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({
          message: 'Invalid course ID.'
        });
      }

      const allowedFields = [
        'courseCode',
        'title',
        'credits',
        'courseType',
        'faculty',
        'major',
        'recommendedSemester',
        'offeringSeason',
        'prerequisites', 'restrictedWith'
      ];

      const updates = {};

      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates[field] = req.body[field];
        }
      }

      if (updates.courseCode !== undefined) {
        updates.courseCode = updates.courseCode.trim();
      }

      if (updates.title !== undefined) {
        updates.title = updates.title.trim();
      }

      if (updates.faculty !== undefined && typeof updates.faculty === 'string') {
        updates.faculty = updates.faculty.trim();
      }

      if (updates.major !== undefined && typeof updates.major === 'string') {
        updates.major = updates.major.trim();
      }

      if (updates.credits !== undefined) {
        updates.credits = Number(updates.credits);
      }

      if (updates.recommendedSemester !== undefined) {
        updates.recommendedSemester = Number(updates.recommendedSemester);
      }

      if (updates.prerequisites !== undefined && !Array.isArray(updates.prerequisites)) {
        return res.status(400).json({
          message: 'Prerequisites must be an array.'
        });
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          message: 'No valid fields were provided for update.'
        });
      }

      const course = await Course.findByIdAndUpdate(
        req.params.id,
        updates,
        {
          new: true,
          runValidators: true
        }
      ).populate('prerequisites', 'courseCode title');

      if (!course) {
        return res.status(404).json({
          message: 'Course not found.'
        });
      }

      res.json({ course });
    } catch (error) {
      console.error('Update course failed:', error);

      if (error.code === 11000) {
        return res.status(409).json({
          message: 'A course with this code already exists.'
        });
      }

      res.status(500).json({
        message: 'Failed to update course.'
      });
    }
  });

  // REQ 21 - Delete Course
  app.delete('/api/courses/:id', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return res.status(400).json({
          message: 'Invalid course ID.'
        });
      }

      const course = await Course.findByIdAndDelete(req.params.id);

      if (!course) {
        return res.status(404).json({
          message: 'Course not found.'
        });
      }

      res.json({
        message: 'Course deleted successfully.'
      });
    } catch (error) {
      console.error('Delete course failed:', error);
      res.status(500).json({
        message: 'Failed to delete course.'
      });
    }
  });

  // REQ 128 - Validate Course CSV
  app.post('/api/courses/import/validate', authenticated, authorize(['Administrator']), (req, res) => {
    try {
      const csvText = req.body?.csv;

      if (typeof csvText !== 'string' || !csvText.trim()) {
        return res.status(400).json({
          message: 'CSV content is required.'
        });
      }

      const result = validateCourseCsv(csvText);

      if (!result.valid) {
        return res.status(400).json({
          message: 'CSV validation failed.',
          errors: result.errors
        });
      }

      res.json({
        message: 'CSV validation successful.',
        rows: result.rows
      });
    } catch (error) {
      console.error('CSV validation failed:', error);
      res.status(500).json({
        message: 'Failed to validate CSV.'
      });
    }
  });

  // REQ 128 - Import Courses from CSV
  app.post('/api/courses/import', authenticated, authorize(['Administrator']), async (req, res) => {
    try {
      const csvText = req.body?.csv;

      if (typeof csvText !== 'string' || !csvText.trim()) {
        return res.status(400).json({
          message: 'CSV content is required.'
        });
      }

      // Step 1: Validate the ENTIRE CSV before changing the database.
      const validation = validateCourseCsv(csvText);

      if (!validation.valid) {
        return res.status(400).json({
          message: 'CSV validation failed. No courses were imported.',
          errors: validation.errors
        });
      }

      const rows = validation.rows;

      // Build a set of all course codes in this CSV so we can allow
      // intra-CSV prerequisite references (e.g. row 8 lists row 13 as prereq).
      const csvCodesUpper = new Set(
        rows.map(r => r.courseCode.toUpperCase())
      );

      // Step 2: Pass 1 — Upsert every course WITHOUT prerequisites so that
      // every code exists in the DB before we try to resolve prerequisites.
      let created = 0;
      let updated = 0;

      const upsertedIds = new Map(); // courseCode (upper) -> ObjectId

      for (const row of rows) {
        const codeUpper = row.courseCode.toUpperCase();
        const existing = await Course.findOne({ courseCode: row.courseCode });

        if (existing) {
          existing.title = row.title;
          existing.credits = row.credits;
          existing.courseType = row.courseType;
          existing.faculty = row.faculty;
          existing.major = row.major;
          existing.recommendedSemester = row.recommendedSemester;
          existing.offeringSeason = row.offeringSeason;
          existing.prerequisites = [];
          await existing.save();
          upsertedIds.set(codeUpper, existing._id);
          updated++;
        } else {
          const created_doc = await Course.create({
            ...row,
            prerequisites: []
          });
          upsertedIds.set(codeUpper, created_doc._id);
          created++;
        }
      }

      // Step 3: Pass 2 — Now resolve prerequisites for every row.
      // All CSV courses are in the DB, so intra-CSV refs will resolve.
      for (const row of rows) {
        if (!row.prerequisites || !row.prerequisites.trim()) continue;

        const prerequisiteCodes = row.prerequisites
          .split(';')
          .map(c => c.trim().toUpperCase())
          .filter(Boolean);

        const uniqueCodes = [...new Set(prerequisiteCodes)];

        // Check if any prerequisite codes are unknown (not in DB and not in CSV).
        const dbCourses = await Course.find({
          courseCode: { $in: uniqueCodes }
        }).select('_id courseCode');

        const dbMap = new Map(
          dbCourses.map(c => [c.courseCode.toUpperCase(), c._id])
        );

        const missingCodes = uniqueCodes.filter(
          code => !dbMap.has(code) && !csvCodesUpper.has(code)
        );

        if (missingCodes.length > 0) {
          // Roll back: delete all newly created courses from this import.
          await Course.deleteMany({
            courseCode: { $in: [...csvCodesUpper] }
          });
          return res.status(400).json({
            message: 'CSV import failed. No courses were imported.',
            errors: [
              {
                courseCode: row.courseCode,
                message: `Prerequisite course(s) not found: ${missingCodes.join(', ')}.`
              }
            ]
          });
        }

        const prereqIds = uniqueCodes.map(code => dbMap.get(code));

        await Course.findOneAndUpdate(
          { courseCode: row.courseCode },
          { prerequisites: prereqIds }
        );
      }

      res.status(200).json({
        message: 'Courses imported successfully.',
        summary: {
          created,
          updated,
          total: rows.length
        }
      });
    } catch (error) {
      console.error('Course CSV import failed:', error);

      if (error.code === 11000) {
        return res.status(409).json({
          message: 'Course import failed because a duplicate course code was detected.'
        });
      }

      res.status(500).json({
        message: 'Failed to import courses.'
      });
    }
  });

  // REQ 116: securely start Google Calendar OAuth.
  app.post('/api/calendar/google/connect', authenticated, authorize(['Student']), async (req, res) => {
    try {
      const sessionToken = readToken(req);

      if (!sessionToken) {
        return res.status(401).json({ message: 'Please log in to continue.' });
      }

      const session = await AuthSession.findOne({
        tokenHash: tokenHash(sessionToken),
        user: req.user._id,
        authVersion: req.user.authVersion || 0,
        expiresAt: { $gt: new Date() }
      });


      if (!session) {
        return res.status(401).json({ message: 'Your session is no longer valid. Please log in again.' });
      }

      const state = randomBytes(32).toString('hex');

      await GoogleOAuthState.create({
        stateHash: createHash('sha256').update(state).digest('hex'),
        user: req.user._id,
        sessionTokenHash: session.tokenHash,
        authVersion: session.authVersion,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000)
      });

      const url = createAuthorizationUrl(state);

      return res.json({ url });
    } catch (error) {
      console.error('Google Calendar connection start failed:', error.name);
      return res.status(500).json({
        message: 'Could not start Google Calendar connection.'
      });
    }
  });

  // REQ 116: complete Google Calendar OAuth securely.
  app.get('/api/calendar/google/callback', async (req, res) => {
    const redirectResult = status => {
      const destination = new URL('/', origin);
      destination.searchParams.set('google_calendar', status);
      return res.redirect(303, destination.toString());
    };

    try {
      const state = req.query.state;

      if (typeof state !== 'string' || !/^[a-f0-9]{64}$/.test(state)) {
        return redirectResult('error');
      }

      // Atomically consume the state so it cannot be reused.
      const stateHash = createHash('sha256').update(state).digest('hex');

      const oauthState = await GoogleOAuthState.findOneAndDelete({
        stateHash,
        expiresAt: { $gt: new Date() }
      });

      if (!oauthState) {
        return redirectResult('error');
      }

      // Validate the original login session without relying on its cookie
      // being sent by Google's cross-site redirect.
      const session = await AuthSession.findOne({
        tokenHash: oauthState.sessionTokenHash,
        user: oauthState.user,
        authVersion: oauthState.authVersion,
        expiresAt: { $gt: new Date() }
      });

      const user = session &&
        await User.findById(oauthState.user).select('+authVersion');

      if (
        !user ||
        user.role !== 'Student' ||
        user.accountStatus !== 'Active' ||
        !validRoleEmail(user) ||
        (user.authVersion || 0) !== session.authVersion
      ) {
        return redirectResult('error');
      }

      if (req.query.error || typeof req.query.code !== 'string') {
        return redirectResult('error');
      }

      const oauth2Client = createGoogleOAuthClient();
      const { tokens } = await oauth2Client.getToken(req.query.code);

      if (!tokens.access_token) {
        throw new Error('Google did not return an access token.');
      }

      oauth2Client.setCredentials(tokens);
      await requireCalendarPermission(oauth2Client, tokens.scope);

      const googleAccount = await getGoogleAccountInfo(oauth2Client);

      const existingIntegration = await CalendarIntegration.findOne({
        user: user._id
      }).select('+refreshToken');

      await CalendarIntegration.findOneAndUpdate(
        { user: user._id },
        {
          $set: buildConnectionUpdate(tokens, googleAccount, existingIntegration)
        },
        {
          upsert: true,
          new: true,
          runValidators: true,
          setDefaultsOnInsert: true
        }
      );

      return redirectResult('connected');
    } catch (error) {
      console.error('Google Calendar callback failed:', error);
      return redirectResult(isGoogleScopeError(error) ? 'missing_permissions' : 'error');
    }
  });

  // REQ 116: check whether the student has connected Google Calendar.
  app.get('/api/calendar/google/status', authenticated, authorize(['Student']), async (req, res) => {
    try {
      const integration = await CalendarIntegration.findOne({
        user: req.user._id,
        provider: 'Google'
      }).select('+accessToken +refreshToken');

      // Older connections predate the account label. Resolve it once so the
      // student can see the actual destination before syncing or reconnecting.
      if (integration && !integration.providerAccountEmail) {
        const auth = createGoogleOAuthClient();
        auth.setCredentials({
          access_token: decryptToken(integration.accessToken),
          refresh_token: decryptToken(integration.refreshToken),
          expiry_date: integration.expiresAt?.getTime()
        });
        const account = await getGoogleAccountInfo(auth);
        if (account.id !== integration.providerAccountId) {
          throw new Error('The saved Google account does not match its credentials.');
        }
        integration.providerAccountEmail = account.email;
        await integration.save();
      }

      return res.json({
        connected: Boolean(integration),
        accountEmail: integration?.providerAccountEmail || null,
        calendarUrl: integration ? integration.calendarUrl || calendarLink(integration.providerAccountEmail) : null,
        connectedAt: integration?.connectedAt || null,
        lastSyncAt: integration?.lastSyncAt || null
      });
    } catch (error) {
      console.error('Google Calendar status check failed:', error.name);
      return res.status(500).json({
        message: 'Could not retrieve Google Calendar connection status.'
      });
    }
  });

  // REQ 116: synchronize the student's assigned schedule with Google Calendar.
app.post(
  '/api/calendar/google/sync',
  authenticated,
  authorize(['Student']),
  async (req, res) => {
    try {
      const result = await syncGoogleCalendar(req.user._id);
      return res.json(result);
    } catch (error) {
      console.error('Google Calendar synchronization failed:', error);
      if (isGoogleScopeError(error)) {
        const permissionError = calendarPermissionError();
        return res.status(permissionError.status).json({ message: permissionError.message });
      }

      return res.status(error.status || 500).json({
        message: error.status
          ? error.message
          : 'Could not synchronize Google Calendar. Please try again.'
      });
    }
  }
);



  // REQ 22: creation and form choices are restricted to administrators.
  app.use('/api/course-offerings', authenticated, authorize(['Administrator']), courseOfferingRoutes);
  app.use('/api/schedules', authenticated, authorize(['Student', 'Advisor', 'Coordinator', 'Administrator']), scheduleRoutes);
  app.use('/api/wallet', authenticated, authorize(['Student']), walletRoutes);
  // REQ 50: Advisors view all advising students, not only their own assignments.
  app.use('/api/advising-students', authenticated, authorize(['Advisor']), advisingStudentRoutes);
  // REQ 54: advising students view their own history; Advisors and Coordinators view any advising student.
  app.use('/api/academic-history', authenticated, authorize(['Student', 'Advisor', 'Coordinator']), academicHistoryRoutes);
  app.use(
    '/api/academic-standing',
    authenticated,
    authorize(['Coordinator', 'Administrator']),
    academicStandingRoutes
  );
  app.use('/api/schedule-templates', authenticated, authorize(['Coordinator']), scheduleTemplateRoutes);
  app.use('/api/quality-policies', authenticated, authorize(['Coordinator']), require('./routes/qualityPolicies'));
  app.use('/api/quality-assessments', authenticated, authorize(['Advisor', 'Coordinator']), require('./routes/qualityAssessments'));
  app.use('/api/my-schedule-quality', authenticated, authorize(['Student']), require('./routes/studentScheduleQuality'));
  app.use('/api/quality-reviews', authenticated, authorize(['Coordinator', 'Advisor']), require('./routes/qualityReviews'));
  app.use('/api/scheduling-preferences', authenticated, authorize(['Student']), schedulingPreferenceRoutes);
  app.use('/api/advisor-availability', authenticated, authorize(['Advisor']), require('./routes/advisorAvailability'));
  app.use('/api/appointments',authenticated,authorize(['Student', 'Advisor']),require('./routes/appointments'));
  app.get('/api/consultations/overview', authenticated, authorize(['Administrator']), require('./routes/consultations'));
  app.use('/api/graduation-plans', authenticated, authorize(['Advisor']), require('./routes/graduationPlans'));
  // Submitted-plan review is separate so Coordinator access cannot reach private-draft routes.
  app.use('/api/submitted-graduation-plans', authenticated, authorize(['Advisor', 'Coordinator']), require('./routes/submittedGraduationPlans'));
  app.use('/api/pending-work-dashboard', authenticated, authorize(['Coordinator']), require('./routes/pendingWorkDashboard'));
  // REQ 114 is a separate personal read-only view; it never accepts a student ID from the caller.
  app.use('/api/my-graduation-plan', authenticated, authorize(['Student']), require('./routes/studentGraduationPlan'));
  app.use('/api/exit-exams', authenticated, authorize(['Advisor', 'Coordinator']), require('./routes/exitExams'));
  app.use('/api/my-exit-exams', authenticated, authorize(['Student']), require('./routes/studentExitExams'));
  // REQ 129: university examination configuration is Administrator-only.
  app.use('/api/exam-periods', authenticated, authorize(['Administrator']), require('./routes/examPeriods'));
  app.use('/api/exam-preparation', authenticated, authorize(['Coordinator']), require('./routes/examPreparation'));
  app.use('/api/my-examinations', authenticated, authorize(['Student']), require('./routes/studentExaminations'));
  // REQ 156-158, 162: private advising-student/advisor messaging. The service also requires an advising
  // student and the current advisor assignment for every conversation, message and attachment.
  app.use('/api/advising-chat', authenticated, authorize(['Student', 'Advisor']), require('./routes/advisingChat'));
  app.use('/api/advising-chat/templates', authenticated, require('./routes/responseTemplates'));
  app.use('/api/advising-announcements', authenticated, authorize(['Advisor']), require('./routes/advisingAnnouncements'));
  // REQ 159-161: record/schedule cards and discussion threads on top of the same conversations and checks.
  app.use('/api/advising-context', authenticated, authorize(['Student', 'Advisor']), require('./routes/advisingContext'));
  // REQ 167: aggregate, metadata-only communication oversight for Administrators.
  app.use('/api/communication-oversight', authenticated, authorize(['Administrator']), require('./routes/communicationOversight'));

  app.use('/api', (req, res) => res.status(404).json({ message: 'Endpoint not found.' }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500;
    if (status === 500) console.error('API request failed:', error.name);
    res.status(status).json({ message: status === 500 ? 'Something went wrong. Please try again.' : 'Invalid request body.' });
  });
  return app;
}
module.exports = createApp;
