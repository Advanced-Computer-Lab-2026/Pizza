const mongoose = require('mongoose');

const CourseOffering = require('../models/CourseOffering');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const ScheduleActivity = require('../models/ScheduleActivity');
const { draftFingerprint, recordAiDraftApplication, markAiDraftModified } = require('./aiDraftAudit');
const { timetableFingerprint } = require('./aiDraftCandidates');

const { OfferingError } = require('./courseOfferings');
const transaction = require('./transactions');
const notifications = require('./notificationService');
const lockTerms = require('./schedulingLock');
const { days, time, meetingsFor, overlaps } = require('../models/shared/meetings');
const currentTerm = require('../utils/currentTerm');
const { reviewStatuses } = require('./scheduleView');

const idOf = value => String(value?._id || value || '');

const slotFields = [
  ['lectureSlotId', 'Lecture', 'lectureHours'],
  ['tutorialSlotId', 'Tutorial', 'tutorialHours'],
  ['labSlotId', 'Lab', 'labHours']
];

const { loadRules, applySelectionRules, checkSelectionRules } = require('./advisingRules');
const { matchesAdvisingGroup } = require('./advisingOfferingEligibility');
const draftSeats = require('./draftSeats');

const editableStatuses = new Set(['Draft', 'Reopened']);

function requiresReviewAfterReopen(schedule) {
  return schedule?.status === 'Reopened' || (schedule?.status === 'Draft' && Boolean(schedule.reopenReason));
}

function canProcessSchedule(schedule) {
  return schedule?.scheduleType === 'Advising' && !requiresReviewAfterReopen(schedule) &&
    (editableStatuses.has(schedule.status) || reviewStatuses.has(schedule.status));
}

function canReopenSchedule(schedule) {
  return schedule?.scheduleType === 'Advising' && schedule.status === 'Processed';
}

function validId(value) {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
}

function validateBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new OfferingError('Enter advising draft schedule details.');
  }

  const allowed = ['courses', 'expectedVersion', 'bachelorSeason'];

  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new OfferingError('The advising draft contains unsupported fields.');
  }

  if (!Array.isArray(body.courses)) {
    throw new OfferingError('The draft courses must be an array.');
  }

  if (
    body.expectedVersion !== undefined &&
    (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
  ) {
    throw new OfferingError('The expected schedule version is invalid.');
  }

  const bachelorSeason = body.bachelorSeason ?? null;
  if (bachelorSeason !== null && !['', 'Winter', 'Spring'].includes(bachelorSeason)) {
    throw new OfferingError('Choose Winter or Spring for the bachelor project.');
  }
  return {
    courses: body.courses,
    bachelorSeason: bachelorSeason || null,
    expectedVersion: body.expectedVersion
  };
}

function validateCourseEntry(entry, index, allowIncomplete) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new OfferingError(`Course ${index + 1} is invalid.`);
  }

  const allowed = [
    'course',
    'offering',
    'lectureSlotId',
    'tutorialSlotId',
    'labSlotId'
  ];

  if (Object.keys(entry).some(key => !allowed.includes(key))) {
    throw new OfferingError(
      `Course ${index + 1} contains unsupported fields.`
    );
  }

  const validReference = value => validId(value) || (allowIncomplete && value === '');
  if (!validReference(entry.course) || !validReference(entry.offering)) {
    throw new OfferingError(
      `Course ${index + 1} requires a valid course and offering ID.`
    );
  }

  for (const [field] of slotFields) {
    if (
      entry[field] !== undefined &&
      entry[field] !== null &&
      typeof entry[field] !== 'string'
    ) {
      throw new OfferingError(
        `${field} for course ${index + 1} must be a string.`
      );
    }
  }
}

function validMeeting(meeting) {
  return meeting && days.includes(meeting.day) &&
    time.test(meeting.startTime) && time.test(meeting.endTime) &&
    meeting.startTime < meeting.endTime && typeof meeting.room === 'string' && meeting.room.trim();
}

function rejectIssue(message, status = 409) {
  throw new OfferingError(message, status);
}

async function inspectCourses({
  student, term, draftCourses, rules, session, previous = [],
  requireComplete = false, report = rejectIssue, availableOfferings
}) {
  const courseIds = new Set();
  const offeringIds = new Set();

  for (const [index, entry] of draftCourses.entries()) {
    validateCourseEntry(entry, index, requireComplete);
    const courseId = entry.course.toLowerCase();
    const offeringId = entry.offering.toLowerCase();
    if (courseId && courseIds.has(courseId)) {
      report('A course cannot appear more than once in an advising draft.');
    }
    if (offeringId && offeringIds.has(offeringId)) {
      report('A course offering cannot appear more than once in an advising draft.');
    }
    if (courseId) courseIds.add(courseId);
    if (offeringId) offeringIds.add(offeringId);
  }

  const offerings = availableOfferings ?? (offeringIds.size
    ? await CourseOffering.find({ _id: { $in: [...offeringIds] } }).session(session).lean()
    : []);
  const courseMap = new Map(rules.catalogue.map(course => [idOf(course), course]));
  const offeringMap = new Map(offerings.map(offering => [idOf(offering), offering]));
  const passed = new Set(rules.passed);
  const reservations = new Map(previous.map(entry => [idOf(entry.offering), entry]));
  const selectedMeetings = [];
  const result = [];

  for (const [index, entry] of draftCourses.entries()) {
    const course = courseMap.get(entry.course.toLowerCase());
    const offering = offeringMap.get(entry.offering.toLowerCase());
    const label = course?.courseCode || `Course ${index + 1}`;

    if (!course) {
      report(entry.course ? `${label}: course ${entry.course} does not exist.` : `${label}: select a course.`, 404);
    }
    if (!offering) {
      report(entry.offering ? `${label}: course offering ${entry.offering} does not exist.` : `${label}: select a course offering.`, 404);
    }
    if (offering) {
      if (course && idOf(offering.course) !== idOf(course)) {
        report(`${label}: the selected course does not match its course offering.`);
      }
      if (idOf(offering.term) !== idOf(term)) {
        report(`${label}: all selected course offerings must belong to the current academic term.`);
      }
      if (!offering.isPublished) {
        report(requireComplete ? `${label}: the offering is unpublished.` : 'Only published course offerings can be used in an advising draft.');
      }
      if (course && !matchesAdvisingGroup(offering, course, student)) {
        report(`${label}: course offering is not eligible for this student's major and semester.`);
      }
    }
    if (course) {
      if ((course.recommendedSemester && course.recommendedSemester > student.currentSemester) ||
          (course.offeringSeason && course.offeringSeason !== term.season)) {
        report(`${label}: not eligible in this semester or season.`);
      }
      if (passed.has(idOf(course))) {
        report(`${label}: the student has already passed this course.`);
      }
      const missing = (course.prerequisites || []).map(idOf).filter(prerequisite => prerequisite && !passed.has(prerequisite));
      if (missing.length) {
        const codes = missing.map(prerequisite => courseMap.get(prerequisite)?.courseCode || prerequisite);
        report(`${label}: prerequisite course(s) have not been passed: ${codes.join(', ')}`);
      }
    }

    const scheduleCourse = { course: course?._id, offering: offering?._id, category: 'Regular' };
    const slots = offering?.slots || [];
    if (requireComplete && offering && !slots.length) report(`${label}: no meeting groups exist for this offering.`);
    for (const [field, type, hoursField] of slotFields) {
      const component = type.toLowerCase();
      const selectedSlotId = entry[field];
      const required = course?.components?.[hoursField] > 0 || slots.some(slot => slot.type === type);
      if (!selectedSlotId) {
        if (requireComplete && required) report(`${label}: assign a required ${component} group.`);
        continue;
      }
      if (!offering) continue;

      const slot = slots.find(item => item.slotId === selectedSlotId && item.type === type);
      if (!slot) {
        report(`${label}: the selected ${component} group is invalid.`);
        continue;
      }

      const group = `${label} ${component} group ${slot.groupNumber}`;
      if (requireComplete) {
        const reserved = reservations.get(idOf(offering))?.[field] === selectedSlotId;
        const { assignedCount, maxCapacity } = slot;
        if (!Number.isInteger(assignedCount) || !Number.isInteger(maxCapacity) ||
            assignedCount < (reserved ? 1 : 0) || maxCapacity < 0) {
          report(`${group}: seat counts are inconsistent. Refresh seat availability.`);
        } else if (assignedCount + (reserved ? 0 : 1) > maxCapacity) {
          report(`${group}: ${assignedCount > maxCapacity ? 'capacity has been exceeded' : 'no seats remain'}.`);
        }
      }

      scheduleCourse[field] = selectedSlotId;
      for (const meeting of meetingsFor(slot)) {
        if (!validMeeting(meeting)) {
          report(`${label}: ${component} meeting is incomplete.`);
          continue;
        }

        for (const { meeting: other, group: otherGroup } of selectedMeetings) {
          if (!overlaps(other, meeting)) continue;
          report(requireComplete
            ? `Timetable clash: ${otherGroup} (${other.startTime}–${other.endTime}) and ${group} (${meeting.startTime}–${meeting.endTime}) on ${meeting.day}.`
            : `${label}: the selected timetable creates a conflict.`);
        }
        selectedMeetings.push({ meeting, group });
      }
    }

    if (course) result.push(scheduleCourse);
  }

  return result;
}

async function collectValidation({ student, term, schedule, courses, bachelorSeason, session, rules, availableOfferings }) {
  rules ??= await loadRules(student, term, schedule, session);
  const previous = schedule?.courses || [];
  const issues = new Set();
  const report = message => issues.add(message);
  const entries = await inspectCourses({
    student, term, draftCourses: courses, rules, session, availableOfferings,
    previous, requireComplete: true, report
  });
  if (!courses.length && !bachelorSeason) report('No courses have been selected.');
  const uniqueCourses = [...new Map(entries.map(entry => [idOf(entry.course), entry])).values()];
  checkSelectionRules({ rules, entries: uniqueCourses, previous, bachelorSeason, requireComplete: true, report });
  return { issues: [...issues], requiredCourses: rules.mandatory, requests: rules.requests };
}

async function validateAdvisingDraft({ studentId, body }) {
  if (!validId(studentId)) rejectIssue('Invalid student ID.', 400);
  const input = validateBody(body);

  // Read the draft, eligibility and seat counters together. This check never locks or reserves seats.
  return transaction(async session => {
    const student = await StudentProfile.findById(studentId).session(session).lean();
    if (student?.studentType !== 'Advising') rejectIssue('Advising student not found.', 404);

    const term = await currentTerm.getCurrentTerm();
    if (!term) rejectIssue('No current academic term is available.');

    const schedule = await Schedule.findOne({ student: student._id, term: term._id }).session(session).lean();
    if (schedule && (schedule.scheduleType !== 'Advising' || !editableStatuses.has(schedule.status))) {
      rejectIssue('Only advising drafts can be checked.');
    }
    if (schedule?.version !== input.expectedVersion) {
      rejectIssue('This draft changed after you loaded it. Reload the draft before checking again.');
    }

    const { issues } = await collectValidation({
      student, term, schedule, courses: input.courses, bachelorSeason: input.bachelorSeason, session
    });
    return { issues };
  });
}

async function changeSavedSchedule({ studentId, body }, action, change) {
  if (!validId(studentId)) rejectIssue('Invalid student ID.', 400);
  if (!validId(body?.scheduleId) || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1 ||
      Object.keys(body).some(key => !['scheduleId', 'expectedVersion'].includes(key))) {
    rejectIssue(`Reload the saved schedule before ${action}.`, 400);
  }

  return transaction(async session => {
    const student = await StudentProfile.findById(studentId).session(session).lean();
    if (student?.studentType !== 'Advising') rejectIssue('Advising student not found.', 404);
    const term = await currentTerm.getCurrentTerm();
    if (!term) rejectIssue('No current academic term is available.');

    await lockTerms([term._id], session);
    const schedule = await Schedule.findOne({ student: student._id, term: term._id }).session(session);
    if (!schedule || idOf(schedule) !== body.scheduleId.toLowerCase() || schedule.version !== body.expectedVersion) {
      rejectIssue(`This schedule changed after you loaded it. Reload it before ${action}.`);
    }
    return change({ student, term, schedule, session });
  });
}

function validateSavedSchedule(context) {
  const { schedule } = context;
  const courses = (schedule.courses || []).filter(entry => entry.category !== 'BachelorProject').map(entry => ({
    course: idOf(entry.course), offering: idOf(entry.offering),
    lectureSlotId: entry.lectureSlotId, tutorialSlotId: entry.tutorialSlotId, labSlotId: entry.labSlotId
  }));
  return collectValidation({ ...context, courses, bachelorSeason: schedule.bachelorSeason });
}

async function markDraftReady({ studentId, userId, body }) {
  return changeSavedSchedule({ studentId, body }, 'marking it ready for review', async context => {
    const { student, schedule, session } = context;
    if (schedule.scheduleType !== 'Advising' || !editableStatuses.has(schedule.status)) {
      rejectIssue('Only an open advising draft can be marked ready for review.');
    }

    const { issues, requiredCourses } = await validateSavedSchedule(context);
    if (issues.length) {
      throw Object.assign(new OfferingError('Resolve the validation issues before marking this draft ready.', 409), { issues });
    }

    schedule.status = 'ReadyForReview';
    schedule.version += 1;
    schedule.lastUpdatedBy = userId;
    schedule.reviewValidation = {
      version: schedule.version, validatedAt: new Date(), validatedBy: userId, requiredCourses, blockingIssues: []
    };
    await schedule.save({ session });
    await notifications.createInAppNotification({
      recipient: student.user, type: 'AdvisingScheduleReadyForReview', title: 'Advising schedule ready for review',
      message: 'Open Weekly schedule to review your advising schedule. You can request a slot change before it is processed and before the advising deadline.',
      relatedEntityType: 'Schedule', relatedEntityId: schedule._id
    }, session);
    return { status: schedule.status, version: schedule.version };
  });
}

async function processAdvisingSchedule({ studentId, actor, body }) {
  return changeSavedSchedule({ studentId, body }, 'processing it', async context => {
    const { schedule } = context;
    if (requiresReviewAfterReopen(schedule)) rejectIssue('Mark this reopened draft ready for student review before processing it again.');
    if (!canProcessSchedule(schedule)) rejectIssue('Only an open advising schedule can be processed.');

    const { issues, requests } = await validateSavedSchedule(context);
    if (requests.some(request => request.requestType === 'SlotChange' && request.status === 'Pending')) {
      issues.push('Resolve all pending slot-change requests before processing.');
    }
    if (requests.some(request => request.requestType === 'MandatoryRemoval' && request.status === 'Pending')) {
      issues.push('Resolve pending mandatory-course removal approvals before processing.');
    }
    if (requests.some(request => request.requestType === 'ExtraHour' && request.status === 'Pending')) {
      issues.push('Resolve pending extra-hours approvals before processing.');
    }
    if (requests.some(request => request.requestType === 'ExtraHour' &&
      (['Approved', 'AwaitingPayment'].includes(request.status) ||
        (['Paid', 'Deferred'].includes(request.status) && request.settlementStatus != null && request.settlementStatus !== 'Settled')))) {
      issues.push('Complete payment or confirm next-installment deferral for approved extra hours before processing.');
    }
    if (issues.length) {
      throw Object.assign(new OfferingError('Resolve the blocking issues before processing this schedule.', 409), { issues });
    }

    schedule.status = 'Processed';
    return saveScheduleTransition(context, actor, 'Processed');
  });
}

async function reopenAdvisingSchedule({ studentId, actor, body }) {
  const { reason, ...scheduleRef } = body || {};
  const reopenReason = typeof reason === 'string' ? reason.trim() : '';
  if (!reopenReason || reopenReason.length > 2000) rejectIssue('Enter a reopening reason of up to 2,000 characters.', 400);

  return changeSavedSchedule({ studentId, body: scheduleRef }, 'reopening it', async context => {
    const { schedule } = context;
    if (!canReopenSchedule(schedule)) rejectIssue('Only a processed advising schedule can be reopened.');

    schedule.status = 'Draft';
    schedule.reopenReason = reopenReason;
    return saveScheduleTransition(context, actor, 'Reopened');
  });
}

async function saveScheduleTransition({ student, schedule, session }, actor, action) {
  schedule.version += 1;
  schedule.reviewValidation = undefined;
  schedule.lastUpdatedBy = actor._id;
  await schedule.save({ session });
  await ScheduleActivity.create([{
    student: student._id, studentIdSnapshot: student.studentId, schedule: schedule._id, version: schedule.version,
    action, actor: actor._id, actorNameSnapshot: actor.fullName, actorEmailSnapshot: actor.email, actorRoleSnapshot: actor.role,
    ...(action === 'Reopened' && { reopenReason: schedule.reopenReason })
  }], { session });
  const processed = action === 'Processed';
  await notifications.createInAppNotification({
    recipient: student.user, type: processed ? 'AdvisingScheduleProcessed' : 'AdvisingScheduleReopened',
    title: processed ? 'Advising schedule processed' : 'Advising schedule reopened',
    message: processed ? 'Your advising schedule is final. Open Weekly schedule to view or download it.'
      : 'Your advising schedule has been reopened for changes. It will be available in Weekly schedule again when it is ready for review.',
    relatedEntityType: 'Schedule', relatedEntityId: schedule._id
  }, session);
  return { status: schedule.status, version: schedule.version };
}

async function saveAdvisingDraft({
  studentId,
  userId,
  body,
  aiSelection
}) {
  if (!validId(studentId)) {
    throw new OfferingError('Invalid student ID.');
  }

  const input = validateBody(body);
  let editedAiOption = false;
  if (aiSelection) {
    input.courses.forEach((entry, index) => validateCourseEntry(entry, index, false));
    editedAiOption = draftFingerprint(input) !== draftFingerprint({
      courses: aiSelection.option.courses, bachelorSeason: aiSelection.run.bachelorSeason
    });
  }
  const applyingOriginal = Boolean(aiSelection && !editedAiOption);

  const result = await transaction(async session => {
    const student = await StudentProfile.findById(studentId)
      .session(session);

    if (!student) {
      throw new OfferingError('Student not found.', 404);
    }

    if (student.studentType !== 'Advising') {
      throw new OfferingError(
        'Only advising students can have an advising draft schedule.',
        409
      );
    }

    const term = await currentTerm.getCurrentTerm(session);

    if (!term) {
      throw new OfferingError(
        'No current academic term is available.',
        409
      );
    }

    if (term.advisingDeadline && new Date() > new Date(term.advisingDeadline)) throw new OfferingError('The advising deadline has passed.', 409);
    await lockTerms([term._id], session);

    let schedule = await Schedule.findOne({
      student: student._id,
      term: term._id
    }).session(session);

    if (aiSelection && (idOf(term) !== idOf(aiSelection.run.term) ||
      idOf(schedule) !== idOf(aiSelection.run.schedule) || aiSelection.run.expiresAt <= new Date())) {
      rejectIssue('This AI preview is outdated. Generate new options before applying.');
    }

    if (schedule) {
      if (schedule.scheduleType !== 'Advising') {
        throw new OfferingError(
          'This student already has a non-advising schedule for the current term.',
          409
        );
      }

      if (!editableStatuses.has(schedule.status)) {
        throw new OfferingError(
          `The schedule cannot be edited while its status is ${schedule.status}.`,
          409
        );
      }

      if (
        input.expectedVersion === undefined
      ) {
        throw new OfferingError(
          'An expected schedule version is required when updating a draft.',
          400
        );
      }

      if (input.expectedVersion !== schedule.version) {
        throw new OfferingError(
          'This draft changed after you loaded it. Reload the draft before saving.',
          409
        );
      }
    }

    const rules = await loadRules(student, term, schedule, session);
    const availableOfferings = applyingOriginal ? await CourseOffering.find({
      _id: { $in: input.courses.map(entry => entry.offering) }
    }).session(session).lean() : undefined;
    let scheduleCourses = await inspectCourses({
      student, term, draftCourses: input.courses, rules, session, previous: schedule?.courses || [],
      requireComplete: applyingOriginal, availableOfferings
    });
    if (applyingOriginal) {
      if (!scheduleCourses.length && !input.bachelorSeason) rejectIssue('No courses have been selected.');
      if (timetableFingerprint(availableOfferings, input.courses) !== aiSelection.option.timetable) {
        rejectIssue('A meeting group changed after the preview. Generate new options before applying.');
      }
    }
    scheduleCourses = applySelectionRules({
      rules, entries: scheduleCourses, previous: schedule?.courses || [], bachelorSeason: input.bachelorSeason,
      requireComplete: applyingOriginal
    });
    await draftSeats(schedule?.courses || [], scheduleCourses, session);

    if (!schedule) {
      schedule = new Schedule({
        student: student._id,
        term: term._id,
        scheduleType: 'Advising',
        status: 'Draft',
        version: 1,
        courses: scheduleCourses,
        scheduleTemplate: undefined,
        groupNumber: undefined,
        reopenReason: undefined,
        lastUpdatedBy: userId,
        reviewValidation: undefined
      });
    } else {
      schedule.courses = scheduleCourses;
      schedule.version += 1;
      schedule.lastUpdatedBy = userId;

      /*
       * Any content change invalidates an earlier review validation because
       * the validation belongs to a specific schedule version.
       */
      schedule.reviewValidation = undefined;
    }

    schedule.bachelorSeason = input.bachelorSeason || undefined;
    await markAiDraftModified(schedule, session);
    if (aiSelection) {
      await recordAiDraftApplication({ schedule, student, aiSelection: { ...aiSelection, termCode: term.termCode },
        edited: editedAiOption, session });
    }
    await schedule.save({ session });

    return schedule;
  });

  result?.$session(null);

  return result;
}

module.exports = {
  saveAdvisingDraft,
  collectValidation,
  validateAdvisingDraft,
  markDraftReady,
  canProcessSchedule,
  processAdvisingSchedule,
  canReopenSchedule,
  reopenAdvisingSchedule,
  requiresReviewAfterReopen
};
