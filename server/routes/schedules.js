const express = require('express');
const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const ScheduleActivity = require('../models/ScheduleActivity');
const SchedulingPreference = require('../models/SchedulingPreference');
const { populateForView, resolveCalendar, studentCanView, canRequestSlotChange, assignedSlots } = require('../services/scheduleView');
const registeredCourses = require('../services/registeredCourses');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const { eligibleDestinations } = require('../services/scheduleSwapDestinations');
const { WholeSwapRequest, SlotChangeRequest } = require('../models/Request');
const { eligibleOpenRequest, publicOpenRequest } = require('../services/scheduleSwapOpenRequests');
const { historyStatuses, historyItem, sortHistory, groupKey } = require('../services/swapRequestHistory');
const AcademicTerm = require('../models/AcademicTerm');
const { getCurrentTerm } = require('../utils/currentTerm');
const { isBachelorProjectCourse } = require('../utils/bachelorProject');
const { submitWholeSwapRequest, submissionState, messages: submissionMessages } = require('../services/submitWholeSwapRequest');
const { swapDeadlineOpen, swapDeadlinePassedMessage } = require('../services/swapDeadline');
const {
  completeWholeSwapRequest
} = require('../services/completeWholeSwapRequest');
const { withdrawWholeSwapRequest } = require('../services/withdrawWholeSwapRequest');
const router = express.Router();
router.use(require('./extraHourSettlement'));
router.use(require('./advisingWorkflow'));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use(require('./aiDrafts'));
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AcademicHistory = require('../models/AcademicHistory');
const {
  saveAdvisingDraft, validateAdvisingDraft, markDraftReady, canProcessSchedule, processAdvisingSchedule,
  canReopenSchedule, reopenAdvisingSchedule, requiresReviewAfterReopen
} = require('../services/advisingDraftSchedule');
const { matchesAdvisingGroup } = require('../services/advisingOfferingEligibility');
const { meetingsFor } = require('../models/shared/meetings');

router.get(['/activity-history', '/students/:id/activity-history'], async (req, res) => {
  if (!['Coordinator', 'Administrator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Only coordinators and administrators may view schedule activity history.' });
  }
  const filter = { action: { $in: ['Processed', 'Reopened'] } };
  if (req.params.id !== undefined) {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Invalid student ID.' });
    if (!await StudentProfile.exists({ _id: req.params.id, studentType: 'Advising' })) {
      return res.status(404).json({ message: 'Advising student not found.' });
    }
    filter.student = req.params.id;
  }
  const entries = await ScheduleActivity.find(filter)
    .select('studentIdSnapshot action version actorNameSnapshot actorEmailSnapshot actorRoleSnapshot createdAt reopenReason')
    .sort({ createdAt: -1, _id: -1 }).lean();
  return res.json({ entries });
});

async function view(req, res) {
  res.set('Cache-Control', 'no-store');
  const self = req.params.id === undefined;
  if (self && req.user.role !== 'Student') return res.status(403).json({ message: 'Only students have a personal schedule.' });
  if (!self && !['Advisor', 'Coordinator', 'Administrator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'You may view only your own schedule.' });
  }
  const identifier = req.params.id;
  if (!self && !mongoose.isObjectIdOrHexString(identifier) && !/^\d{2}-\d{5}$/.test(identifier)) {
    return res.status(400).json({ message: 'Enter a valid student ID (for example, 64-12345).' });
  }
  const filter = self ? { user: req.user._id } : mongoose.isObjectIdOrHexString(identifier)
    ? { _id: identifier } : { studentId: identifier };
  if (req.user.role === 'Advisor') filter.studentType = 'Advising';
  const student = await StudentProfile.findOne(filter).populate('user', 'fullName');
  if (!student) return res.status(404).json({ message: 'Student not found.' });
  const term = await getCurrentTerm();
  const summary = { student: { studentId: student.studentId, fullName: student.user?.fullName,
    studentType: student.studentType }, term: term ? { termCode: term.termCode, year: term.year, season: term.season } : null };
  if (!term) return res.json({ ...summary, schedule: null, message: 'No current academic term has been configured.' });
  const schedule = await populateForView(Schedule.findOne({ student: student._id, term: term._id }));
  const unavailable = () => res.json({ ...summary, schedule: null,
    message: self ? 'Your schedule is not available yet. It will appear once it is ready for you to view.' : 'No schedule has been created for this student in the current term.' });
  if (!schedule) return unavailable();
  const calendar = resolveCalendar(schedule);
  if (self && !studentCanView(student, schedule, calendar)) return unavailable();
  // REQ 40: the student's assigned groups they may ask to change, marking components that
  // already have a pending request, plus the advising deadline that closes requests.
  let slotChange;
  if (self && canRequestSlotChange(student, schedule, term, calendar)) {
    const pending = await SlotChangeRequest.find({ student: student._id, term: term._id, status: 'Pending' })
      .select('course componentType').lean();
    const pendingKeys = new Set(pending.map(request => `${request.course}:${request.componentType}`));
    slotChange = { scheduleId: schedule._id, deadline: term.advisingDeadline,
      options: assignedSlots(schedule).map(option => ({ ...option, pendingRequest: pendingKeys.has(`${option.course}:${option.type}`) })) };
  }
  res.json({ ...summary, schedule: { status: schedule.status, version: schedule.version,
    groupNumber: schedule.groupNumber,
    isFinal: schedule.scheduleType === 'Normal'
      ? ['ScheduleAssigned', 'SwapRequestOpen', 'SwapCompleted', 'SwapWithdrawn', 'SwapExpired', 'Processed'].includes(schedule.status)
      : schedule.status === 'Processed',
    updatedAt: schedule.updatedAt, registeredCourses: registeredCourses(schedule), slotChange, ...calendar } });
}


router.get('/me/swap-destinations', async (req, res) => {
  ;

  if (req.user.role !== 'Student') {
    return res.status(403).json({
      message: 'Only normal students may view swap destination groups.'
    });
  }
  const student = await StudentProfile.findOne({
    user: req.user._id
  });

  if (!student || student.studentType !== 'Normal') {
    return res.status(403).json({
      message: 'Only normal students may view swap destination groups.'
    });
  }

  const term = await getCurrentTerm();

  if (!term) {
    return res.json({
      groups: [],
      message: 'No current academic term has been configured.'
    });
  }

const schedule = await Schedule.findOne({
  student: student._id,
  term: term._id
})
  .populate('courses.course', 'courseCode title')
  .populate('courses.offering', 'course term isPublished slots');

  if (
    !schedule ||
    schedule.scheduleType !== 'Normal' ||
    !['ScheduleAssigned', 'SwapRequestOpen', 'Processed'].includes(schedule.status)
  ) {
    return res.json({
      groups: [],
      message: schedule?.status === 'SwapCompleted' ? submissionMessages.swapCompleted : submissionMessages.unavailable
    });
  }


const currentCalendar = resolveCalendar(schedule);

if (currentCalendar.issues.length) {
  return res.json({
    groups: [],
    message: 'Your current schedule has incomplete or conflicting meetings. Contact the scheduling office.'
  });
}

  const templates = await ScheduleTemplate.find({
    term: schedule.term,
    status: 'Published'
  })
    .populate('courses.course', 'courseCode title')
    .populate('courses.offering', 'course term isPublished slots');

  const groups = eligibleDestinations(schedule, templates);

  // REQ 35: what the request form needs. The current group comes from the processed record.
  const activeRequest = await WholeSwapRequest.findOne({ student: student._id, term: term._id, status: 'Pending' })
    .select('_id currentGroup desiredGroups submittedAt').lean();

  res.json({
    groups,
    currentGroup: schedule.groupNumber,
    submission: {
      ...submissionState({ term, activeRequest }),
      swapDeadline: term.swapDeadline || null,
      activeRequest: activeRequest ? {
        id: String(activeRequest._id), currentGroup: activeRequest.currentGroup,
        desiredGroups: activeRequest.desiredGroups, submittedAt: activeRequest.submittedAt
      } : null
    },
    message: groups.length
      ? null
      : 'No eligible destination groups match your registered subjects.'
  });
});

// REQ 35: submit a whole-schedule swap request. Only the desired groups come from the client;
// the student, term, current group and current schedule are taken from the session and records.
router.post('/me/swap-requests', async (req, res) => {
  if (req.user.role !== 'Student') {
    return res.status(403).json({ message: 'Only normal students can submit whole-schedule swap requests.' });
  }
  try {
    const result = await submitWholeSwapRequest({ userId: req.user._id, desiredGroups: req.body?.desiredGroups });
    return res.status(201).json(result);
  } catch (error) {
    if (!error.status) console.error('Whole-schedule swap request submission failed:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Unable to submit the swap request. Please try again.'
    });
  }
});


// REQ 39: withdraw the signed-in normal student's own open whole-schedule swap request.
router.post('/me/swap-requests/:requestId/withdraw', async (req, res) => {
  if (req.user.role !== 'Student') {
    return res.status(403).json({ message: 'Only normal students can withdraw whole-schedule swap requests.' });
  }
  try {
    return res.json(await withdrawWholeSwapRequest({ requestId: req.params.requestId, userId: req.user._id }));
  } catch (error) {
    if (!error.status) console.error('Whole-schedule swap request withdrawal failed:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Unable to withdraw the swap request. Please try again.'
    });
  }
});

// REQ 36: Anonymous, server-filtered open whole-schedule swap requests.
router.get('/me/open-swap-requests', async (req, res) => {
  if (req.user.role !== 'Student') {
    return res.status(403).json({ message: 'Only normal students can view open swap requests.' });
  }
  const student = await StudentProfile.findOne({ user: req.user._id });
  if (!student || student.studentType !== 'Normal') {
    return res.status(403).json({ message: 'Only normal students can view open swap requests.' });
  }
  const term = await getCurrentTerm();
  if (!term) return res.json({ requests: [], message: 'No current academic term has been configured.' });
  // A Pending request past the swap deadline is expired and can no longer be completed (REQ 37).
  if (!swapDeadlineOpen(term)) {
    return res.json({ requests: [], message: `${swapDeadlinePassedMessage} Open requests can no longer be completed.` });
  }
  const populateSchedule = query => query
    .populate('courses.course', 'courseCode title')
    .populate('courses.offering', 'course term isPublished slots');
  const viewerSchedule = await populateSchedule(Schedule.findOne({ student: student._id, term: term._id }));
  if (!viewerSchedule || viewerSchedule.scheduleType !== 'Normal' ||
      !['Processed', 'ScheduleAssigned', 'SwapRequestOpen'].includes(viewerSchedule.status)) {
    return res.json({ requests: [], message: viewerSchedule?.status === 'SwapCompleted'
      ? submissionMessages.swapCompleted : submissionMessages.unavailable });
  }
  if (resolveCalendar(viewerSchedule).issues.length) {
    return res.json({ requests: [], message: 'Your current schedule has incomplete or conflicting meetings.' });
  }
  const open = await WholeSwapRequest.find({
    term: term._id, status: 'Pending', student: { $ne: student._id },
    desiredGroups: String(viewerSchedule.groupNumber)
  }).select('_id student term status requestType currentSchedule currentGroup desiredGroups currentCourses')
    .sort({ submittedAt: -1, _id: -1 }).lean();
  if (!open.length) return res.json({ requests: [], message: 'No eligible open swap requests are available.' });
  const studentIds = [...new Set(open.map(request => String(request.student)))];
  const normalStudents = await StudentProfile.find({ _id: { $in: studentIds }, studentType: 'Normal' }).select('_id').lean();
  const normalIds = new Set(normalStudents.map(profile => String(profile._id)));
  const schedules = await populateSchedule(Schedule.find({ term: term._id, student: { $in: [...normalIds] } }));
  const byStudent = new Map(schedules.map(schedule => [String(schedule.student), schedule]));
  const requests = open.filter(request => normalIds.has(String(request.student)))
    .filter(request => eligibleOpenRequest(request, byStudent.get(String(request.student)), viewerSchedule, student._id))
    .map(request => publicOpenRequest(request, byStudent.get(String(request.student))));
  return res.json({ requests, message: requests.length ? null : 'No eligible open swap requests are available.' });
});


router.post('/me/open-swap-requests/:requestId/complete', async (req, res) => {
  if (req.user.role !== 'Student') {
    return res.status(403).json({
      message: 'Only normal students can complete swaps.'
    });
  }

  try {
    const result = await completeWholeSwapRequest({
      requestId: req.params.requestId,
      userId: req.user._id
    });

    return res.json(result);
  } catch (error) {
    if (!error.status) {
      console.error('Whole-schedule swap completion failed:', error);
    }

    return res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : 'Unable to complete the swap. Please try again.'
    });
  }
});

// REQ 38: the signed-in normal student's own whole-schedule swap requests (submitted by
// them or completed by them) with group details and Open/Completed/Withdrawn/Expired status.
// The student is always taken from the session, never from the request.
router.get('/me/swap-requests', async (req, res) => {
  const denied = () => res.status(403).json({ message: 'Only normal students can view whole-schedule swap requests.' });
  if (req.user.role !== 'Student') return denied();
  try {
    const student = await StudentProfile.findOne({ user: req.user._id });
    if (!student || student.studentType !== 'Normal') return denied();

    const requests = await WholeSwapRequest.find({
      status: { $in: historyStatuses },
      $or: [
        { student: student._id },
        { resolvedBy: req.user._id, status: { $in: ['Completed', 'Approved'] } }
      ]
    }).select('_id student term status requestType currentSchedule currentGroup desiredGroups submittedAt resolvedAt responseNote')
      .sort({ submittedAt: -1, _id: -1 }).lean();
    if (!requests.length) {
      return res.json({ requests: [], message: 'You have not submitted or completed any whole-schedule swap requests yet.' });
    }

    const termIds = [...new Set(requests.map(request => String(request.term)))];
    const scheduleIds = [...new Set(requests.map(request => request.currentSchedule).filter(Boolean).map(String))];
    const groupNumbers = [...new Set(requests.flatMap(request => [request.currentGroup, ...(request.desiredGroups || [])])
      .map(groupKey).filter(group => /^\d+$/.test(group)).map(Number))];
    const [terms, schedules, templates] = await Promise.all([
      AcademicTerm.find({ _id: { $in: termIds } }).select('termCode year season swapDeadline').lean(),
      scheduleIds.length
        ? Schedule.find({ _id: { $in: scheduleIds } }).select('student term groupNumber courses.course')
          .populate('courses.course', 'courseCode').lean()
        : [],
      groupNumbers.length
        ? ScheduleTemplate.find({ term: { $in: termIds }, status: 'Published', groupNumber: { $in: groupNumbers } })
          .populate('courses.course', 'courseCode title')
          .populate('courses.offering', 'course term isPublished slots').lean()
        : []
    ]);
    const termById = new Map(terms.map(term => [String(term._id), term]));
    const scheduleById = new Map(schedules.map(schedule => [String(schedule._id), schedule]));
    const now = new Date();
    const items = sortHistory(requests.map(request => historyItem(request, {
      viewerStudentId: student._id,
      term: termById.get(String(request.term)),
      requestSchedule: scheduleById.get(String(request.currentSchedule)),
      templates,
      now
    })).filter(Boolean));
    return res.json({
      requests: items,
      message: items.length ? null : 'You have not submitted or completed any whole-schedule swap requests yet.'
    });
  } catch (error) {
    console.error('Failed to load whole-schedule swap requests:', error);
    return res.status(500).json({ message: 'Unable to load your swap requests. Please try again.' });
  }
});


// REQ 58: Load an advising student's current draft and scheduling preferences.
router.get('/students/:id/draft', async (req, res) => {
  try {
    if (!['Advisor', 'Coordinator', 'Administrator'].includes(req.user.role)) {
      return res.status(403).json({
        message: 'Only advisors and coordinators may view advising drafts.'
      });
    }

    const { id } = req.params;

    if (!mongoose.isObjectIdOrHexString(id)) {
      return res.status(400).json({
        message: 'Invalid student ID.'
      });
    }

    const student = await StudentProfile.findById(id)
      .populate('assignedAdvisor', 'fullName email')
      .lean();

    if (!student) {
      return res.status(404).json({
        message: 'Student not found.'
      });
    }

    if (student.studentType !== 'Advising') {
      return res.status(404).json({
        message: 'This student is not an advising student.'
      });
    }

    const term = await getCurrentTerm();

    if (!term) {
      return res.status(409).json({
        message: 'No current academic term is available.'
      });
    }

    const [schedule, preferenceDoc] = await Promise.all([
      Schedule.findOne({
        student: student._id,
        term: term._id
      })
        .populate('courses.course')
        .populate('courses.offering')
        .lean(),

      SchedulingPreference.findOne({
        student: student._id,
        term: term._id
      }).lean()
    ]);

    const preferences = [...(preferenceDoc?.preferences || [])]
      .map((preference, index) => ({
        ...preference,
        _order: index
      }))
      .sort(
        (a, b) =>
          (Number(a.priority) || 1) - (Number(b.priority) || 1) ||
          a._order - b._order
      )
      .map(({ _order, ...preference }) => preference);

    return res.json({
      student: {
        _id: student._id,
        studentId: student.studentId,
        studentType: student.studentType,
        major: student.major,
        currentSemester: student.currentSemester,
        academicStanding: student.academicStanding || 'Not recorded',
        assignedAdvisor: student.assignedAdvisor
          ? {
              _id: student.assignedAdvisor._id,
              fullName: student.assignedAdvisor.fullName,
              email: student.assignedAdvisor.email
            }
          : null
      },

      term: {
        _id: term._id,
        year: term.year,
        season: term.season,
        termCode: term.termCode,
        advisingDeadline: term.advisingDeadline
      },

      schedule: schedule
        ? {
            _id: schedule._id,
            status: schedule.status,
            version: schedule.version,
            canProcess: ['Advisor', 'Coordinator'].includes(req.user.role) && canProcessSchedule(schedule),
            canReopen: ['Advisor', 'Coordinator'].includes(req.user.role) && canReopenSchedule(schedule),
            requiresReviewAfterReopen: requiresReviewAfterReopen(schedule),
            reopenReason: schedule.reopenReason,
            groupNumber: schedule.groupNumber || null,
            bachelorSeason: schedule.bachelorSeason || '',
            courses: (schedule.courses || []).filter(entry => entry.category !== 'BachelorProject'),
            updatedAt: schedule.updatedAt
          }
        : null,

      preferences: {
        items: preferences,
        note: preferenceDoc?.note || '',
        lastUpdatedAt:
          preferenceDoc?.lastUpdatedAt ||
          preferenceDoc?.updatedAt ||
          null
      }
    });
  } catch (error) {
    console.error('Failed to load advising draft:', error);

    return res.status(500).json({
      message: 'Failed to load the advising draft.'
    });
  }
});

// REQ 79: Check all issues in the current draft selections without saving them.
router.post('/students/:id/draft/validate', async (req, res) => {
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators may validate advising drafts.' });
  }
  try {
    return res.json(await validateAdvisingDraft({ studentId: req.params.id, body: req.body }));
  } catch (error) {
    if (!error.status) console.error('Failed to validate advising draft:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Failed to validate the advising draft. Try again.'
    });
  }
});

// REQ 80: Release the saved draft for read-only student review.
router.post('/students/:id/draft/ready', async (req, res) => {
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators may mark advising drafts ready for review.' });
  }
  try {
    const schedule = await markDraftReady({ studentId: req.params.id, userId: req.user._id, body: req.body });
    return res.json({ schedule, message: 'Schedule is ready for student review.' });
  } catch (error) {
    if (!error.status) console.error('Failed to mark advising draft ready:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Failed to mark the draft ready. Try again.',
      errors: error.issues
    });
  }
});

// REQ 81: Finalize the validated saved schedule once all blockers are resolved.
router.post('/students/:id/draft/process', async (req, res) => {
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators may process advising schedules.' });
  }
  try {
    const schedule = await processAdvisingSchedule({ studentId: req.params.id, actor: req.user, body: req.body });
    return res.json({ schedule, message: 'Schedule processed. The student can view and download the final schedule.' });
  } catch (error) {
    if (!error.status) console.error('Failed to process advising schedule:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Failed to process the schedule. Try again.',
      errors: error.issues
    });
  }
});

// REQ 82: Return the processed schedule to a private draft and record why.
router.post('/students/:id/draft/reopen', async (req, res) => {
  if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Only advisors and coordinators may reopen advising schedules.' });
  }
  try {
    const schedule = await reopenAdvisingSchedule({ studentId: req.params.id, actor: req.user, body: req.body });
    return res.json({ schedule, message: 'Schedule reopened as a draft. Mark it ready for student review when it is complete.' });
  } catch (error) {
    if (!error.status) console.error('Failed to reopen advising schedule:', error);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : 'Failed to reopen the schedule. Try again.'
    });
  }
});

// REQ 58: Create or update an advising student's draft schedule.
router.put('/students/:id/draft', async (req, res) => {
  try {
    if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
      return res.status(403).json({
        message: 'Only advisors and coordinators may edit advising drafts.'
      });
    }

    const schedule = await saveAdvisingDraft({
      studentId: req.params.id,
      userId: req.user._id,
      body: req.body
    });

    await schedule.populate([
      {
        path: 'courses.course',
        select: 'courseCode title credits courseType'
      },
      {
        path: 'courses.offering',
        select: 'course term isPublished eligibleGroups slots'
      }
    ]);

    return res.status(200).json({
      schedule: {
        _id: schedule._id,
        status: schedule.status,
        version: schedule.version,
        bachelorSeason: schedule.bachelorSeason || '',
        courses: schedule.courses,
        updatedAt: schedule.updatedAt,
        lastUpdatedBy: schedule.lastUpdatedBy
      },
      message: 'Advising draft saved successfully.'
    });
  } catch (error) {
    console.error('Failed to save advising draft:', error);

    return res.status(error.status || 400).json({
      message: error.message || 'Failed to save the advising draft.'
    });
  }
});

// REQ 58: Return published course offerings that can be considered
// for the selected advising student's current draft.
router.get('/students/:id/draft-options', async (req, res) => {
  try {
    if (!['Advisor', 'Coordinator'].includes(req.user.role)) {
      return res.status(403).json({
        message: 'Only advisors and coordinators may view advising draft options.'
      });
    }

    const { id } = req.params;

    if (!mongoose.isObjectIdOrHexString(id)) {
      return res.status(400).json({
        message: 'Invalid student ID.'
      });
    }

    const student = await StudentProfile.findById(id).lean();

    if (!student) {
      return res.status(404).json({
        message: 'Student not found.'
      });
    }

    if (student.studentType !== 'Advising') {
      return res.status(404).json({
        message: 'This student is not an advising student.'
      });
    }

    const term = await getCurrentTerm();

    if (!term) {
      return res.status(409).json({
        message: 'No current academic term is available.'
      });
    }

    const history = await AcademicHistory.findOne({
      student: student._id
    })
      .select('records.course records.resultStatus')
      .lean();

    const passedCourseIds = new Set(
      (history?.records || [])
        .filter(record => record.resultStatus === 'Passed')
        .map(record => String(record.course))
    );

    const offerings = await CourseOffering.find({
      term: term._id,
      isPublished: true
    })
      .populate({
        path: 'course',
        select: 'courseCode title credits courseType major recommendedSemester offeringSeason prerequisites'
      })
      .lean();

    const savedSchedule = await Schedule.findOne({ student: student._id, term: term._id }).select('courses').lean();
    const ownSlots = new Set((savedSchedule?.courses || []).flatMap(entry =>
      ['lectureSlotId', 'tutorialSlotId', 'labSlotId'].filter(field => entry[field]).map(field => `${entry.offering}:${field}:${entry[field]}`)));

    const options = offerings
      .filter(offering => offering.course && !isBachelorProjectCourse(offering.course))
      .filter(offering => matchesAdvisingGroup(offering, offering.course, student))
      .filter(offering => !passedCourseIds.has(String(offering.course._id)))
      .filter(o => (o.course.prerequisites || []).every(p => passedCourseIds.has(String(p))))
      .filter(o => (!o.course.recommendedSemester || o.course.recommendedSemester <= student.currentSemester) && (!o.course.offeringSeason || o.course.offeringSeason === term.season))
      .map(offering => ({
        _id: offering._id,
        course: {
          _id: offering.course._id,
          courseCode: offering.course.courseCode,
          title: offering.course.title,
          credits: offering.course.credits,
          courseType: offering.course.courseType,
          recommendedSemester: offering.course.recommendedSemester,
          prerequisites: (offering.course.prerequisites || []).map(
            prerequisite => String(prerequisite)
          )
        },
        term: offering.term,
        section: offering.section,
        eligibleGroups: offering.eligibleGroups || [],
        // Lean queries omit Mongoose virtuals. Send calculated seats explicitly.
        slots: (offering.slots || []).map(slot => ({
          slotId: slot.slotId, type: slot.type, groupNumber: slot.groupNumber,
          maxCapacity: slot.maxCapacity, assignedCount: slot.assignedCount,
          remainingCapacity: slot.maxCapacity - slot.assignedCount,
          isAssignedToStudent: ownSlots.has(`${offering._id}:${({ Lecture: 'lectureSlotId', Tutorial: 'tutorialSlotId', Lab: 'labSlotId' })[slot.type]}:${slot.slotId}`),
          meetings: meetingsFor(slot).map(meeting => ({ day: meeting.day, startTime: meeting.startTime,
            endTime: meeting.endTime, room: meeting.room }))
        }))
      }))
      .sort((a, b) =>
        String(a.course.courseCode || '').localeCompare(
          String(b.course.courseCode || '')
        )
      );

    return res.json({
      student: {
        _id: student._id,
        studentId: student.studentId,
        major: student.major,
        currentSemester: student.currentSemester
      },
      term: {
        _id: term._id,
        termCode: term.termCode,
        year: term.year,
        season: term.season
      },
      offerings: options
    });
  } catch (error) {
    console.error('Failed to load advising draft options:', error);

    return res.status(500).json({
      message: 'Failed to load advising draft options.'
    });
  }
});

router.get('/me', view);
router.get('/students/:id', view);
module.exports = router;
