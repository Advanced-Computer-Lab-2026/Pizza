// Add the presentation dataset to the existing W2026 portal database.
const { createHash, randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');
const AcademicTerm = require('../models/AcademicTerm');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Appointment = require('../models/Appointment');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const ExamPeriod = require('../models/ExamPeriod');
const Schedule = require('../models/Schedule');
const SchedulingPreference = require('../models/SchedulingPreference');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { ADVISOR_TIME_ZONE, APPOINTMENT_STATUSES, BLOCKING_APPOINTMENT_STATUSES } = require('../models/appointmentContract');
const { meetingsFor, overlaps } = require('../models/shared/meetings');
const { generateCandidates } = require('../services/appointments');
const { collectValidation, saveAdvisingDraft } = require('../services/advisingDraftSchedule');
const { components, findCandidates } = require('../services/aiDraftCandidates');
const { id, loadRules } = require('../services/advisingRules');
const { defaultConstraints } = require('../services/ollamaDraftModel');
const { loadExamRegistrationData } = require('../services/examPreparation');
const appointmentPolicy = require('../services/appointmentPolicy');
const draftSeats = require('../services/draftSeats');
const lockTerms = require('../services/schedulingLock');
const transaction = require('../services/transactions');

const termCode = 'W2026';
const omarStudentId = '64-11818';
const lessonTimes = {
  '08:00': '09:30', '10:00': '11:30', '12:00': '13:30', '14:00': '15:30', '16:00': '17:30'
};
const sunday = 'Sunday', monday = 'Monday', tuesday = 'Tuesday', wednesday = 'Wednesday', thursday = 'Thursday';
const timetable = {
  MATH501: [
    ['Lecture', 'H12', [[sunday, '08:00'], [sunday, '10:00'], [sunday, '14:00']]],
    ['Tutorial', 'C3.204', [[tuesday, '10:00'], [tuesday, '12:00'], [monday, '14:00']]]
  ],
  DMET501: [
    ['Lecture', 'H14', [[sunday, '10:00'], [monday, '12:00'], [tuesday, '12:00']]],
    ['Lab', 'C7.104 Media Lab', [[wednesday, '12:00'], [wednesday, '14:00'], [thursday, '10:00']]]
  ],
  CSEN503: [
    ['Lecture', 'H16', [[monday, '08:00'], [sunday, '12:00'], [monday, '12:00']]],
    ['Lab', 'C6.103 Networks Lab', [[wednesday, '10:00'], [tuesday, '14:00'], [thursday, '12:00']]]
  ],
  CSEN605: [
    ['Lecture', 'H18', [[tuesday, '08:00'], [monday, '10:00'], [sunday, '16:00']]],
    ['Lab', 'C5.102 Digital Systems Lab', [[thursday, '14:00'], [wednesday, '10:00'], [tuesday, '16:00']]]
  ],
  DE303: [
    ['Lecture', 'C2.203', [
      [[monday, '10:00'], [thursday, '16:00']],
      [[monday, '14:00'], [wednesday, '12:00']],
      [[tuesday, '10:00'], [thursday, '14:00']]
    ]]
  ],
  SM101: [
    ['Lecture', 'C1.201', [[thursday, '10:00'], [tuesday, '10:00'], [wednesday, '12:00']]]
  ]
};
const draftCodes = Object.keys(timetable);
const existingExamCodes = ['CSEN301', 'CSEN703', 'ELCT301', 'MATH103'];
const preferences = [
  { priority: 1, type: 'DesiredDayOff', day: thursday },
  { priority: 2, type: 'AvoidedTimeRange', startTime: '08:00', endTime: '09:30' },
  { priority: 3, type: 'PreferredTimeRange', startTime: '10:00', endTime: '14:00' },
  { priority: 4, type: 'AvoidedTimeRange', startTime: '16:00', endTime: '18:00' },
  { priority: 5, type: 'PreferredGroup', groupNumber: 2 }
];
const note = 'My commute is easier after 09:30. I would like Thursday free for a standing family commitment. '
  + 'If Thursday cannot stay free, group my classes closely and avoid late finishes where possible.';

// Independent enrollments make the exam preparation show weighted overlaps across courses.
const registrations = [
  ['Mariam Fathy', 'Advising', 'CS', 5, 1, draftCodes],
  ['Youssef Hatem', 'Normal', 'CS', 5, 2, ['MATH501', 'DMET501', 'CSEN503', 'CSEN605']],
  ['Farida Adel', 'Normal', 'DMET', 5, 3, ['MATH501', 'DMET501', 'CSEN503', 'CSEN605']],
  ['Karim Nasser', 'Advising', 'CS', 5, 2, ['MATH501', 'CSEN503', 'CSEN605', 'DE303']],
  ['Nadine Ashraf', 'Advising', 'DMET', 5, 1, ['DMET501', 'CSEN503', 'SM101']],
  ['Seif Tarek', 'Advising', 'CS', 7, 3, ['CSEN703', 'MATH501', 'DE303']]
];

const fixtureId = label => new mongoose.Types.ObjectId(
  createHash('sha256').update(`portal-presentation:${termCode}:${label}`).digest('hex').slice(0, 24)
);

function makeSlots(code) {
  return timetable[code].flatMap(([type, room, rows]) => rows.map((row, index) => ({
    slotId: `${termCode}-${code}-${type.toLowerCase()}-${index + 1}`,
    type,
    groupNumber: index + 1,
    maxCapacity: { Lecture: 48, Tutorial: 24, Lab: 18 }[type],
    meetings: (Array.isArray(row[0]) ? row : [row]).map(([day, startTime]) => ({
      day, startTime, endTime: lessonTimes[startTime], room
    }))
  })));
}

function scheduleEntries(codes, group, offerings) {
  return codes.map(code => {
    const offering = offerings.get(code);
    const entry = { course: id(offering.course), offering: id(offering) };
    for (const [field, type] of components) {
      const groups = offering.slots.filter(slot => slot.type === type);
      const slot = groups.find(slot => slot.groupNumber === group) || groups[0];
      if (slot) entry[field] = slot.slotId;
    }
    return entry;
  });
}

function checkMeetings(entries, offerings) {
  const byId = new Map([...offerings.values()].map(offering => [id(offering), offering]));
  const selected = entries.flatMap(entry => byId.get(entry.offering).slots
    .filter(slot => components.some(([field]) => entry[field] === slot.slotId))
    .flatMap(meetingsFor));
  if (selected.some((meeting, index) => selected.slice(0, index).some(other => overlaps(meeting, other)))) {
    throw new Error('A presentation registration has overlapping classes. Check its group choices.');
  }
}

async function seedRegistrations(term, advisor, offerings, session) {
  for (const [index, [fullName, studentType, major, currentSemester, group, codes]] of registrations.entries()) {
    const studentId = `64-119${String(index + 1).padStart(2, '0')}`;
    const profileId = fixtureId(studentId);
    if (await Schedule.exists({ student: profileId, term: term._id }).session(session)) continue;
    let profile = await StudentProfile.findById(profileId).session(session);
    if (!profile) {
      const email = `demo.w26.${fullName.toLowerCase().replace(' ', '.')}@student.guc.edu.eg`;
      if (await StudentProfile.exists({ studentId }).session(session) || await User.exists({ email }).session(session)) {
        throw new Error(`The presentation student ${studentId} collides with an existing account.`);
      }
      const user = new User({ fullName, email, role: 'Student', password: randomBytes(24).toString('hex') });
      await user.save({ session });
      profile = new StudentProfile({ _id: profileId, user: user._id, studentId, studentType, major, currentSemester,
        faculty: 'Media Engineering & Technology', academicStanding: 'Good Standing',
        ...(studentType === 'Advising' ? { assignedAdvisor: advisor._id, advisingReasons: ['Transfer'] } : {}) });
      await profile.save({ session });
    }
    const courses = scheduleEntries(codes, group, offerings).map(entry => ({ ...entry, category: 'Regular' }));
    checkMeetings(courses, offerings);
    await draftSeats([], courses, session);
    await new Schedule({ student: profile._id, term: term._id, scheduleType: studentType, status: 'Processed',
      courses, lastUpdatedBy: advisor._id }).save({ session });
  }
}

async function saveSetup(term, omar, advisor, period, restore, session) {
  await lockTerms([term._id], session);
  const codes = [...draftCodes, ...existingExamCodes];
  const catalogue = await Course.find({ courseCode: { $in: codes } }).session(session).lean();
  const coursesById = new Map(catalogue.map(course => [id(course), course]));
  const existing = await CourseOffering.find({ term: term._id, course: { $in: catalogue.map(course => course._id) } })
    .session(session);
  const offerings = new Map(existing.map(offering => [coursesById.get(id(offering.course)).courseCode, offering]));
  if (catalogue.length !== codes.length || existingExamCodes.some(code => !offerings.get(code)?.isPublished)) {
    throw new Error('Expected W2026 catalogue courses and published offerings are missing.');
  }
  for (const course of catalogue.filter(course => draftCodes.includes(course.courseCode))) {
    const code = course.courseCode;
    const offeringId = fixtureId(`offering-${code}`);
    const existingOffering = offerings.get(code);
    if (existingOffering) {
      if (id(existingOffering) !== id(offeringId) || !existingOffering.isPublished) {
        throw new Error(`Review the existing ${code} offering before applying the presentation dataset.`);
      }
      continue;
    }
    const eligibleGroups = ['CS', 'DMET'].map(major => ({ major, semester: course.recommendedSemester }));
    const offering = new CourseOffering({ _id: offeringId, term: term._id, course: course._id, section: '1',
      isPublished: true, eligibleGroups, slots: makeSlots(code) });
    await offering.save({ session });
    offerings.set(code, offering);
  }

  const savedPreferences = await SchedulingPreference.findOne({ student: omar._id, term: term._id }).session(session);
  const current = savedPreferences || new SchedulingPreference({ student: omar._id, term: term._id });
  if (!savedPreferences || restore) {
    current.set({ preferences, note, lastUpdatedAt: new Date() });
    await current.save({ session });
  }
  const baseline = scheduleEntries(draftCodes, 1, offerings);
  checkMeetings(baseline, offerings);
  await seedRegistrations(term, advisor, offerings, session);
  const preparation = await loadExamRegistrationData(id(period), session);
  const expected = new Set(codes);
  if (preparation.courses.length !== expected.size || preparation.courses.some(course => !expected.has(course.courseCode))) {
    throw new Error(`Review exam exemptions. The W2026 final would require ${preparation.courses.length} exams.`);
  }
  return { baseline, examTotals: preparation.totals };
}

function historicalAppointment(time, durationMinutes, fields) {
  const start = Temporal.PlainDateTime.from(time).toZonedDateTime(ADVISOR_TIME_ZONE).toInstant();
  return { ...fields, startAt: new Date(start.epochMilliseconds),
    endAt: new Date(start.add({ minutes: durationMinutes }).epochMilliseconds), durationMinutes };
}

async function seedAppointments(omar, advisor, refresh, session) {
  const profileLock = await StudentProfile.updateOne({ _id: omar._id, assignedAdvisor: advisor._id },
    { $inc: { appointmentBookingRevision: 1 } }, { session, timestamps: false });
  if (!profileLock.matchedCount) throw new Error('Omar’s assigned advisor changed.');
  const availability = await AdvisorAvailability.findOneAndUpdate({ advisor: advisor._id },
    { $inc: { bookingRevision: 1 } }, { session, returnDocument: 'after', timestamps: false }).lean();
  if (!availability) throw new Error('Set up the assigned advisor’s availability before adding the demo appointments.');

  const context = { student: omar._id, advisor: advisor._id, timeZoneAtBooking: ADVISOR_TIME_ZONE,
    policySnapshot: { version: appointmentPolicy.version, minimumBookingNoticeMinutes: appointmentPolicy.minimumBookingNoticeMinutes },
    calendarSync: { status: 'NotConnected' } };
  const pastAppointments = [
    historicalAppointment('2026-12-07T13:00', 15, { _id: fixtureId('appointment-completed'),
      purpose: 'Schedule Review', status: APPOINTMENT_STATUSES.COMPLETED, bookedAt: new Date('2026-12-05T11:20:00Z'),
      outcomeRecordedAt: new Date('2026-12-07T11:18:00Z'), outcomeRecordedBy: advisor._id,
      privateNotes: 'Reviewed prerequisite completion and the 23-credit advising limit. Compare alternate lab times at the next meeting.',
      publishedSummary: 'We agreed to compare a 22-credit plan with alternate lab timings. Bring a plan that keeps Thursday free if possible.' }),
    historicalAppointment('2026-12-14T12:00', 15, { _id: fixtureId('appointment-cancelled'),
      purpose: 'Schedule Review', status: APPOINTMENT_STATUSES.CANCELLED, bookedAt: new Date('2026-12-08T09:30:00Z'),
      cancelledAt: new Date('2026-12-10T10:00:00Z'), cancelledBy: omar.user })
  ];
  for (const entry of pastAppointments) {
    if (!await Appointment.exists({ _id: entry._id }).session(session)) {
      await new Appointment({ ...context, ...entry }).save({ session });
    }
  }

  const firstId = fixtureId('appointment-booked');
  const first = await Appointment.findById(firstId).session(session).lean();
  if (first && !refresh) return;
  const now = Temporal.Now.instant();
  const from = now.add({ hours: 24 });
  const to = from.add({ hours: 14 * 24 });
  const bookings = await Appointment.find({ $or: [{ advisor: advisor._id }, { student: omar._id }],
    status: { $in: BLOCKING_APPOINTMENT_STATUSES }, endAt: { $gt: new Date(now.epochMilliseconds) },
    startAt: { $lt: new Date(to.epochMilliseconds) } }).session(session).lean();
  if (bookings.some(booking => id(booking.student) === id(omar))) return;
  const slots = generateCandidates({ availability, from, to, now });
  const slot = slots.find(candidate => candidate.localStart.slice(11) >= '12:30' && candidate.localStart.slice(11) < '15:00' &&
    !bookings.some(booking => candidate.startAt < booking.endAt && booking.startAt < candidate.endAt));
  if (!slot) throw new Error('No free daytime appointment is available over the next two weeks.');
  await new Appointment({ ...context, _id: first ? undefined : firstId, purpose: 'Schedule Review',
    status: APPOINTMENT_STATUSES.BOOKED, startAt: slot.startAt, endAt: slot.endAt,
    durationMinutes: availability.appointmentDurationMinutes }).save({ session });
}

async function saveAndCheckDraft(term, omar, advisor, baseline, restore) {
  let schedule = await Schedule.findOne({ student: omar._id, term: term._id }).lean();
  const fields = ['course', 'offering', ...components.map(([field]) => field)];
  const matchesBaseline = schedule?.courses.length === baseline.length && baseline.every(entry =>
    schedule.courses.some(saved => fields.every(field => String(saved[field]) === String(entry[field]))));
  if (restore && !['Draft', 'Reopened', undefined].includes(schedule?.status)) {
    throw new Error(`Omar’s schedule is ${schedule.status}. Reopen it through the portal before restoring the fixture draft.`);
  }
  if ((!schedule || schedule.status === 'Draft' && !schedule.courses.length || restore) && !matchesBaseline) {
    const body = { courses: baseline, ...(schedule ? { expectedVersion: schedule.version } : {}) };
    const saved = await saveAdvisingDraft({ studentId: id(omar), userId: advisor._id, body });
    schedule = saved.toObject();
  }

  const rules = await loadRules(omar, term, schedule);
  const offerings = await CourseOffering.find({ term: term._id, isPublished: true }).lean();
  const context = { student: omar, term, schedule, rules, offerings };
  const { issues } = await collectValidation({ ...context, courses: baseline, availableOfferings: offerings });
  if (issues.length) throw new Error(issues.join('\n'));
  const pref = await SchedulingPreference.findOne({ student: omar._id, term: term._id }).lean();
  const { plans } = findCandidates(context, [...pref.preferences].sort((a, b) => a.priority - b.priority), defaultConstraints);
  const alternatives = plans.filter(plan => plan.courses.length === draftCodes.length);
  if (alternatives.length < 3) throw new Error('Expected at least three feasible six-course alternatives.');
  console.log({ availableDraftCourses: draftCodes, savedDraftCourseCount: schedule.courses.length,
    creditLimit: rules.allowed, sixCourseAlternatives: alternatives.length, draftVersion: schedule.version });
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.some(flag => !['--restore-draft', '--refresh-appointment'].includes(flag))) {
    throw new Error('Usage: node server/scripts/seed-presentation-data.js [--restore-draft] [--refresh-appointment]');
  }
  require('dotenv').config({ path: resolve(__dirname, '../.env'), quiet: true });
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  const term = await AcademicTerm.findOne({ termCode, isCurrent: true }).lean();
  if (!term) throw new Error(`Use the database with ${termCode} as the current term.`);
  const omar = await StudentProfile.findOne({ studentId: omarStudentId, studentType: 'Advising' }).lean();
  const omarAccount = await User.findOne({ _id: omar?.user, fullName: 'Omar Sameh' }).lean();
  const advisor = await User.findOne({ _id: omar?.assignedAdvisor, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true }).lean();
  if (!omarAccount || !advisor) throw new Error('The Omar Sameh advising account and its active assigned advisor are required.');
  const period = await ExamPeriod.findOne({ term: term._id, type: 'Final', startDate: '2027-01-01' }).lean();
  if (!period) throw new Error('The W2026 January final examination period is required.');

  const restore = flags.includes('--restore-draft');
  const { baseline, examTotals } = await transaction(session => saveSetup(term, omar, advisor, period, restore, session));
  await saveAndCheckDraft(term, omar, advisor, baseline, restore);
  await transaction(session => seedAppointments(omar, advisor, flags.includes('--refresh-appointment'), session));
  console.log({ examPeriodId: id(period), ...examTotals });
}

main().catch(error => {
  console.error(error.message.replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[database connection]'));
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
