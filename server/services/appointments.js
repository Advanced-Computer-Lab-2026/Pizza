const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');
const Appointment = require('../models/Appointment');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { APPOINTMENT_STATUSES, APPOINTMENT_PURPOSES, BLOCKING_APPOINTMENT_STATUSES } = require('../models/appointmentContract');
const transaction = require('./transactions');

const PURPOSES = APPOINTMENT_PURPOSES;
const BLOCKING_STATUSES = BLOCKING_APPOINTMENT_STATUSES;
const SLOT_CADENCE_MINUTES = 15;
const MAX_SLOT_SEARCH_CALENDAR_DAYS = 31;
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };
const idOf = value => String(value?._id || value);

function parseInstant(value, field) {
  if (typeof value !== 'string' || !UTC_ISO.test(value)) fail(`${field} must be a canonical UTC ISO timestamp.`, 400);
  try {
    const instant = Temporal.Instant.from(value);
    if (instant.toString({ fractionalSecondDigits: 3 }) !== value) fail(`${field} must be a canonical UTC ISO timestamp.`, 400);
    return instant;
  } catch {
    fail(`${field} must be a canonical UTC ISO timestamp.`, 400);
  }
}

function validateSlotQuery(fromAt, toAt) {
  const from = parseInstant(fromAt, 'fromAt');
  const to = parseInstant(toAt, 'toAt');
  if (Temporal.Instant.compare(to, from) <= 0) fail('toAt must be later than fromAt.', 400);
  const fromDate = from.toZonedDateTimeISO('UTC').toPlainDate();
  const toDateTime = to.toZonedDateTimeISO('UTC');
  const toDate = toDateTime.toPlainDate();
  const endsAtMidnight = toDateTime.toPlainTime().equals(Temporal.PlainTime.from('00:00'));
  const calendarDays = toDate.since(fromDate).days + (endsAtMidnight ? 0 : 1);
  if (calendarDays > MAX_SLOT_SEARCH_CALENDAR_DAYS) {
    fail(`Date range cannot span more than ${MAX_SLOT_SEARCH_CALENDAR_DAYS} UTC calendar days.`, 400);
  }
  return { from, to };
}

function localBoundary(date, time, timeZone) {
  const plain = Temporal.PlainDateTime.from(`${date.toString()}T${time}:00`);
  // Reject DST gaps and folds instead of silently shifting or choosing one offset.
  return plain.toZonedDateTime(timeZone, { disambiguation: 'reject' }).toInstant();
}

function intersects(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function generateCandidates({ availability, from, to, now, policy, durationMinutes = availability?.appointmentDurationMinutes }) {
  if (!availability?.weeklyWindows?.length) return [];
  const timeZone = availability.timeZone;
  const localFrom = from.toZonedDateTimeISO(timeZone).toPlainDate().subtract({ days: 1 });
  const localTo = to.toZonedDateTimeISO(timeZone).toPlainDate().add({ days: 1 });
  const minimumStart = now.add({ minutes: policy.bookingNotice.minimumLeadTimeMinutes });
  const candidates = [];

  for (let date = localFrom; Temporal.PlainDate.compare(date, localTo) <= 0; date = date.add({ days: 1 })) {
    const weekday = date.dayOfWeek;
    for (const window of availability.weeklyWindows) {
      if (window.weekday !== weekday) continue;
      let start;
      let end;
      try {
        start = localBoundary(date, window.startTime, timeZone);
        end = localBoundary(date, window.endTime, timeZone);
      } catch {
        // A nonexistent or repeated local boundary produces no slots for that window/date.
        continue;
      }
      const durationNs = BigInt(durationMinutes) * 60_000_000_000n;
      const cadenceNs = BigInt(SLOT_CADENCE_MINUTES) * 60_000_000_000n;
      // Starts use a 15-minute grid from the local window boundary; appointments
      // may overlap on this grid, so the transaction lock remains authoritative.
      for (let epochNs = start.epochNanoseconds; epochNs + durationNs <= end.epochNanoseconds; epochNs += cadenceNs) {
        const slotStart = Temporal.Instant.fromEpochNanoseconds(epochNs);
        const slotEnd = Temporal.Instant.fromEpochNanoseconds(epochNs + durationNs);
        if (Temporal.Instant.compare(slotStart, from) < 0 || Temporal.Instant.compare(slotEnd, to) > 0 ||
            Temporal.Instant.compare(slotStart, minimumStart) < 0) continue;
        const startAt = new Date(Number(slotStart.epochMilliseconds));
        const endAt = new Date(Number(slotEnd.epochMilliseconds));
        if ((availability.blockedPeriods || []).some(period => intersects(startAt, endAt, period.startAt, period.endAt))) continue;
        const localSlotStart = slotStart.toZonedDateTimeISO(timeZone);
        candidates.push({
          startAt,
          endAt,
          timeZone,
          localStart: localSlotStart.toPlainDateTime().toString({ smallestUnit: 'minute' }),
          localOffset: localSlotStart.offset
        });
      }
    }
  }
  return candidates;
}

async function assignedStudent(userId, session = null) {
  const query = StudentProfile.findOne({ user: userId, studentType: 'Advising' });
  if (session) query.session(session);
  const student = await query.lean();
  if (!student) fail('Only an advising student with a configured student profile may use appointment booking.', 403);
  if (!student.assignedAdvisor) fail('No Advisor is assigned to your profile.', 409);
  const advisorQuery = User.findOne({ _id: student.assignedAdvisor, role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true }).select('_id fullName');
  if (session) advisorQuery.session(session);
  const advisor = await advisorQuery.lean();
  if (!advisor) fail('Your assigned Advisor is not available in the advising system.', 409);
  return { student, advisor };
}

async function readPolicy(session = null) {
  const query = AppointmentPolicy.findOne({ scope: 'global' });
  if (session) query.session(session);
  const policy = await query.lean();
  if (!policy) fail('Appointment actions are unavailable until an Administrator or Coordinator configures the appointment policy.', 409);
  return policy;
}

function serializeSlot(slot) {
  return {
    startAt: slot.startAt.toISOString(),
    endAt: slot.endAt.toISOString(),
    timeZone: slot.timeZone,
    localStart: slot.localStart,
    localOffset: slot.localOffset
  };
}

async function listAvailableSlots(userId, query) {
  if (!query || Object.keys(query).some(key => !['fromAt', 'toAt'].includes(key))) fail('Only fromAt and toAt are supported.', 400);
  const { from, to } = validateSlotQuery(query.fromAt, query.toAt);
  const { advisor } = await assignedStudent(userId);
  const [availability, policy] = await Promise.all([
    AdvisorAvailability.findOne({ advisor: advisor._id }).lean(),
    readPolicy()
  ]);
  if (!availability) return { advisor: { id: idOf(advisor), name: advisor.fullName, timeZone: null }, slots: [] };
  if (!availability.weeklyWindows?.length) {
    return { advisor: { id: idOf(advisor), name: advisor.fullName, timeZone: availability.timeZone }, slots: [] };
  }
  const appointments = await Appointment.find({
    advisor: advisor._id,
    status: { $in: BLOCKING_STATUSES },
    startAt: { $lt: new Date(Number(to.epochMilliseconds)) },
    endAt: { $gt: new Date(Number(from.epochMilliseconds)) }
  }).select('startAt endAt').lean();
  const slots = generateCandidates({ availability, from, to, now: Temporal.Now.instant(), policy })
    .filter(slot => !appointments.some(appointment => intersects(slot.startAt, slot.endAt, appointment.startAt, appointment.endAt)))
    .map(serializeSlot);
  return { advisor: { id: idOf(advisor), name: advisor.fullName, timeZone: availability.timeZone }, slots };
}

async function listRescheduleSlots(userId, appointmentId, query) {
  validateAppointmentId(appointmentId);
  if (!query || Object.keys(query).some(key => !['fromAt', 'toAt'].includes(key))) fail('Only fromAt and toAt are supported.', 400);
  const { from, to } = validateSlotQuery(query.fromAt, query.toAt);
  const student = await studentProfileForUser(userId);
  const appointment = await Appointment.findOne({ _id: appointmentId, student: student._id }).lean();
  if (!appointment) fail('Appointment not found.', 404);
  if (appointment.status !== APPOINTMENT_STATUSES.BOOKED) fail('This appointment can no longer be rescheduled.', 409);

  const [advisor, availability, policy] = await Promise.all([
    User.findById(appointment.advisor).select('_id fullName').lean(),
    AdvisorAvailability.findOne({ advisor: appointment.advisor }).lean(),
    readPolicy()
  ]);
  const advisorSummary = { id: idOf(appointment.advisor), name: advisor?.fullName || 'Advisor unavailable', timeZone: availability?.timeZone || null };
  if (!availability || !availability.weeklyWindows?.length) return { advisor: advisorSummary, durationMinutes: appointment.durationMinutes, slots: [] };
  const appointments = await Appointment.find({
    advisor: appointment.advisor,
    status: { $in: BLOCKING_STATUSES },
    _id: { $ne: appointment._id },
    startAt: { $lt: new Date(Number(to.epochMilliseconds)) },
    endAt: { $gt: new Date(Number(from.epochMilliseconds)) }
  }).select('startAt endAt').lean();
  const slots = generateCandidates({
    availability, from, to, now: Temporal.Now.instant(), policy, durationMinutes: appointment.durationMinutes
  }).filter(slot => !appointments.some(item => intersects(slot.startAt, slot.endAt, item.startAt, item.endAt)))
    .map(serializeSlot);
  return { advisor: advisorSummary, durationMinutes: appointment.durationMinutes, slots };
}

function validateBookingBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Request body must be an object.', 400);
  if (Object.keys(body).some(key => !['startAt', 'purpose'].includes(key))) fail('Request contains unsupported fields.', 400);
  parseInstant(body.startAt, 'startAt');
  if (!PURPOSES.includes(body.purpose)) fail('Choose a valid appointment purpose.', 400);
}

async function bookingContext(userId, startAt, purpose) {
  return transaction(async session => {
    const { student, advisor } = await assignedStudent(userId, session);
    const studentLock = await StudentProfile.updateOne(
      { _id: student._id, assignedAdvisor: advisor._id, studentType: 'Advising' },
      { $inc: { appointmentBookingRevision: 1 } },
      { session, timestamps: false }
    );
    if (!studentLock.matchedCount) fail('Your Advisor assignment changed. Reload available appointments and try again.', 409);
    // The existing availability row is the per-advisor lock. Every booking and
    // every availability edit increments bookingRevision in its transaction.
    const locked = await AdvisorAvailability.updateOne({ advisor: advisor._id }, { $inc: { bookingRevision: 1 } }, { session });
    if (!locked.matchedCount) fail('The assigned Advisor has not configured availability.', 409);
    // Keep all operations on a MongoDB transaction session sequential.
    const availability = await AdvisorAvailability.findOne({ advisor: advisor._id }).session(session).lean();
    const policy = await readPolicy(session);
    const start = Temporal.Instant.from(startAt);
    const end = start.add({ minutes: availability.appointmentDurationMinutes });
    const startDate = new Date(Number(start.epochMilliseconds));
    const endDate = new Date(Number(end.epochMilliseconds));
    const now = Temporal.Now.instant();
    if (Temporal.Instant.compare(start, now.add({ minutes: policy.bookingNotice.minimumLeadTimeMinutes })) < 0) {
      fail('This slot is inside the configured minimum booking notice period.', 409);
    }
    const localDate = start.toZonedDateTimeISO(availability.timeZone).toPlainDate();
    const windowFits = availability.weeklyWindows.some(window => {
      if (window.weekday !== localDate.dayOfWeek) return false;
      try {
        const open = localBoundary(localDate, window.startTime, availability.timeZone);
        const close = localBoundary(localDate, window.endTime, availability.timeZone);
        const cadenceNs = BigInt(SLOT_CADENCE_MINUTES) * 60_000_000_000n;
        const offset = start.epochNanoseconds - open.epochNanoseconds;
        return offset >= 0n && offset % cadenceNs === 0n &&
          Temporal.Instant.compare(start, open) >= 0 && Temporal.Instant.compare(end, close) <= 0;
      } catch { return false; }
    });
    if (!windowFits) fail('This slot is no longer within the Advisor’s availability.', 409);
    if ((availability.blockedPeriods || []).some(period => intersects(startDate, endDate, period.startAt, period.endAt))) {
      fail('This slot is blocked by the Advisor.', 409);
    }
    const overlap = await Appointment.exists({
      advisor: advisor._id, status: { $in: BLOCKING_STATUSES },
      startAt: { $lt: endDate }, endAt: { $gt: startDate }
    }).session(session);
    if (overlap) fail('This slot is no longer available. Choose another slot.', 409);
    const appointment = new Appointment({
      student: student._id, advisor: advisor._id, startAt: startDate, endAt: endDate,
      durationMinutes: availability.appointmentDurationMinutes, timeZoneAtBooking: availability.timeZone,
      purpose, status: APPOINTMENT_STATUSES.BOOKED, bookedAt: new Date(Number(now.epochMilliseconds)),
      policySnapshot: { version: policy.version, minimumBookingNoticeMinutes: policy.bookingNotice.minimumLeadTimeMinutes }
    });
    await appointment.save({ session });
    return appointment;
  });
}

async function bookAppointment(userId, body) {
  validateBookingBody(body);
  return bookingContext(userId, body.startAt, body.purpose);
}

async function studentProfileForUser(userId, session) {
  const query = StudentProfile.findOne({ user: userId, studentType: 'Advising' });
  if (session) query.session(session);
  const student = await query.lean();
  if (!student) fail('Only an advising student with a configured student profile may manage appointments.', 403);
  return student;
}

async function listMyAppointments(userId) {
  const student = await studentProfileForUser(userId);
  const appointments = await Appointment.find({ student: student._id })
    .populate('advisor', 'fullName')
    .sort({ startAt: 1, _id: 1 })
    .lean();
  return appointments.map(appointment => ({
    id: idOf(appointment),
    advisor: appointment.advisor ? { id: idOf(appointment.advisor), name: appointment.advisor.fullName } : null,
    startAt: new Date(appointment.startAt).toISOString(),
    endAt: new Date(appointment.endAt).toISOString(),
    durationMinutes: appointment.durationMinutes,
    timeZoneAtBooking: appointment.timeZoneAtBooking,
    purpose: appointment.purpose,
    status: appointment.status,
    bookedAt: appointment.bookedAt ? new Date(appointment.bookedAt).toISOString() : null,
    cancelledAt: appointment.cancelledAt ? new Date(appointment.cancelledAt).toISOString() : null,
    rescheduledAt: appointment.rescheduledAt ? new Date(appointment.rescheduledAt).toISOString() : null,
    rescheduledTo: appointment.rescheduledTo ? idOf(appointment.rescheduledTo) : null,
    rescheduledFrom: appointment.rescheduledFrom ? idOf(appointment.rescheduledFrom) : null
  }));
}

function validateAppointmentId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) fail('Invalid appointment.', 400);
}

function validateTransitionBody(body, allowedFields = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('Request body must be an object.', 400);
  if (Object.keys(body).some(key => !allowedFields.includes(key))) fail('Request contains unsupported fields.', 400);
}

function enforceCancellationNotice(appointment, policy, now) {
  const minimumMinutes = policy.cancellationNotice.minimumLeadTimeMinutes;
  const remainingMilliseconds = appointment.startAt.getTime() - now.getTime();
  // The exact notice boundary is allowed: cancellation is rejected only when
  // less than the configured number of minutes remain.
  if (remainingMilliseconds < minimumMinutes * 60_000) {
    fail('This appointment is inside the configured minimum cancellation notice period.', 409);
  }
}

async function lockStudentAndAdvisor(student, advisorId, session) {
  const studentLock = await StudentProfile.updateOne(
    { _id: student._id, studentType: 'Advising' },
    { $inc: { appointmentBookingRevision: 1 } },
    { session, timestamps: false }
  );
  if (!studentLock.matchedCount) fail('Your student profile changed. Reload and try again.', 409);
  const advisorLock = await AdvisorAvailability.updateOne(
    { advisor: advisorId }, { $inc: { bookingRevision: 1 } }, { session }
  );
  if (!advisorLock.matchedCount) fail('The Advisor availability is unavailable. Please contact your Advisor.', 409);
}

async function cancelAppointment(userId, appointmentId, body = {}) {
  validateAppointmentId(appointmentId);
  validateTransitionBody(body);
  return transaction(async session => {
    const student = await studentProfileForUser(userId, session);
    const appointment = await Appointment.findOne({ _id: appointmentId, student: student._id }).session(session);
    if (!appointment) fail('Appointment not found.', 404);
    if (appointment.status !== APPOINTMENT_STATUSES.BOOKED) fail('This appointment is no longer cancellable.', 409);
    await lockStudentAndAdvisor(student, appointment.advisor, session);
    const policy = await readPolicy(session);
    const now = new Date();
    enforceCancellationNotice(appointment, policy, now);
    const result = await Appointment.updateOne(
      { _id: appointment._id, student: student._id, status: APPOINTMENT_STATUSES.BOOKED },
      { $set: { status: APPOINTMENT_STATUSES.CANCELLED, cancelledAt: now, cancelledBy: userId }, $inc: { __v: 1 } },
      { session }
    );
    if (!result.matchedCount) fail('This appointment is no longer cancellable.', 409);
    appointment.status = APPOINTMENT_STATUSES.CANCELLED;
    appointment.cancelledAt = now;
    appointment.cancelledBy = userId;
    return appointment;
  });
}

function validateRescheduleBody(body) {
  validateTransitionBody(body, ['startAt']);
  parseInstant(body.startAt, 'startAt');
}

function validateRescheduleSlot({ startAt, durationMinutes, availability, policy, now }) {
  const start = Temporal.Instant.from(startAt);
  const end = start.add({ minutes: durationMinutes });
  const startDate = new Date(Number(start.epochMilliseconds));
  const endDate = new Date(Number(end.epochMilliseconds));
  if (Temporal.Instant.compare(start, now.add({ minutes: policy.bookingNotice.minimumLeadTimeMinutes })) < 0) {
    fail('The replacement slot is inside the configured minimum booking notice period.', 409);
  }
  const localDate = start.toZonedDateTimeISO(availability.timeZone).toPlainDate();
  const cadenceNs = BigInt(SLOT_CADENCE_MINUTES) * 60_000_000_000n;
  const windowFits = availability.weeklyWindows.some(window => {
    if (window.weekday !== localDate.dayOfWeek) return false;
    try {
      const open = localBoundary(localDate, window.startTime, availability.timeZone);
      const close = localBoundary(localDate, window.endTime, availability.timeZone);
      const offset = start.epochNanoseconds - open.epochNanoseconds;
      return offset >= 0n && offset % cadenceNs === 0n &&
        Temporal.Instant.compare(start, open) >= 0 && Temporal.Instant.compare(end, close) <= 0;
    } catch { return false; }
  });
  if (!windowFits) fail('The replacement slot is no longer within the Advisor’s availability.', 409);
  if ((availability.blockedPeriods || []).some(period => intersects(startDate, endDate, period.startAt, period.endAt))) {
    fail('The replacement slot is blocked by the Advisor.', 409);
  }
  return { startDate, endDate };
}

async function rescheduleAppointment(userId, appointmentId, body) {
  validateAppointmentId(appointmentId);
  validateRescheduleBody(body);
  return transaction(async session => {
    const student = await studentProfileForUser(userId, session);
    const appointment = await Appointment.findOne({ _id: appointmentId, student: student._id }).session(session);
    if (!appointment) fail('Appointment not found.', 404);
    if (appointment.status !== APPOINTMENT_STATUSES.BOOKED) fail('This appointment can no longer be rescheduled.', 409);
    await lockStudentAndAdvisor(student, appointment.advisor, session);

    const availability = await AdvisorAvailability.findOne({ advisor: appointment.advisor }).session(session).lean();
    if (!availability) fail('The Advisor availability is unavailable. Please contact your Advisor.', 409);
    const policy = await readPolicy(session);
    const now = new Date();
    enforceCancellationNotice(appointment, policy, now);
    const { startDate, endDate } = validateRescheduleSlot({
      startAt: body.startAt, durationMinutes: appointment.durationMinutes,
      availability, policy, now: Temporal.Instant.fromEpochMilliseconds(now.getTime())
    });
    if (appointment.startAt.getTime() === startDate.getTime()) fail('Choose a different time for rescheduling.', 400);

    const overlap = await Appointment.exists({
      advisor: appointment.advisor,
      status: { $in: BLOCKING_STATUSES },
      _id: { $ne: appointment._id },
      startAt: { $lt: endDate }, endAt: { $gt: startDate }
    }).session(session);
    if (overlap) fail('The replacement slot is no longer available. Choose another slot.', 409);

    const replacement = new Appointment({
      student: student._id,
      advisor: appointment.advisor,
      startAt: startDate,
      endAt: endDate,
      durationMinutes: appointment.durationMinutes,
      timeZoneAtBooking: availability.timeZone,
      purpose: appointment.purpose,
      status: APPOINTMENT_STATUSES.BOOKED,
      bookedAt: now,
      policySnapshot: { version: policy.version, minimumBookingNoticeMinutes: policy.bookingNotice.minimumLeadTimeMinutes },
      rescheduledFrom: appointment._id
    });
    await replacement.save({ session });

    const update = await Appointment.updateOne(
      { _id: appointment._id, student: student._id, status: APPOINTMENT_STATUSES.BOOKED },
      { $set: { status: APPOINTMENT_STATUSES.RESCHEDULED, rescheduledAt: now, rescheduledBy: userId, rescheduledTo: replacement._id }, $inc: { __v: 1 } },
      { session }
    );
    if (!update.matchedCount) fail('This appointment was changed by another request. Reload and try again.', 409);
    appointment.status = APPOINTMENT_STATUSES.RESCHEDULED;
    appointment.rescheduledAt = now;
    appointment.rescheduledBy = userId;
    appointment.rescheduledTo = replacement._id;
    return { appointment, replacement };
  });
}

module.exports = {
  PURPOSES,
  BLOCKING_STATUSES,
  SLOT_CADENCE_MINUTES,
  MAX_SLOT_SEARCH_CALENDAR_DAYS,
  validateSlotQuery,
  generateCandidates,
  listAvailableSlots,
  listRescheduleSlots,
  validateBookingBody,
  bookAppointment,
  listMyAppointments,
  cancelAppointment,
  rescheduleAppointment,
  validateTransitionBody,
  validateRescheduleBody,
  validateRescheduleSlot,
  enforceCancellationNotice
};
