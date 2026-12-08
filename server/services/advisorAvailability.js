const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Appointment = require('../models/Appointment');
const { ADVISOR_TIME_ZONE, BLOCKING_APPOINTMENT_STATUSES } = require('../models/appointmentContract');
const transaction = require('./transactions');

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    return Temporal.PlainDate.from(value).toString() === value;
  } catch {
    return false;
  }
}

function blockedDateBounds(startDate, endDate) {
  const start = Temporal.PlainDate.from(startDate).toZonedDateTime(ADVISOR_TIME_ZONE);
  const end = Temporal.PlainDate.from(endDate).add({ days: 1 }).toZonedDateTime(ADVISOR_TIME_ZONE);
  return { startAt: new Date(start.epochMilliseconds), endAt: new Date(end.epochMilliseconds) };
}

function blockedDates(period) {
  const start = Temporal.Instant.fromEpochMilliseconds(new Date(period.startAt).getTime());
  const end = Temporal.Instant.fromEpochMilliseconds(new Date(period.endAt).getTime());
  const startDate = start.toZonedDateTimeISO(ADVISOR_TIME_ZONE).toPlainDate().toString();
  const endDate = end.subtract({ milliseconds: 1 }).toZonedDateTimeISO(ADVISOR_TIME_ZONE).toPlainDate().toString();
  const bounds = blockedDateBounds(startDate, endDate);
  return {
    startDate, endDate,
    partialDay: start.epochMilliseconds !== bounds.startAt.getTime() || end.epochMilliseconds !== bounds.endAt.getTime()
  };
}

function blockedPeriodValues(periods, existing = []) {
  return periods.map(({ id, startDate, endDate, reason }) => {
    const previous = id && existing.find(period => String(period._id) === id);
    if (previous) {
      const dates = blockedDates(previous);
      // Keep the original instants when an older partial-day block is saved unchanged.
      if (dates.startDate === startDate && dates.endDate === endDate) {
        return { _id: previous._id, startAt: previous.startAt, endAt: previous.endAt, reason };
      }
    }
    return { ...blockedDateBounds(startDate, endDate), reason };
  });
}

function minutes(value) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function validateAvailability(body) {
  if (!isPlainObject(body)) return 'Request body must be an object.';
  const allowed = ['expectedVersion', 'appointmentDurationMinutes', 'weeklyWindows', 'blockedPeriods'];
  if (Object.keys(body).some(key => !allowed.includes(key))) return 'Request contains an unsupported field.';
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return 'expectedVersion must be a non-negative integer.';
  }
  if (!Number.isSafeInteger(body.appointmentDurationMinutes) || body.appointmentDurationMinutes <= 0) {
    return 'appointmentDurationMinutes must be a positive whole number.';
  }
  if (!Array.isArray(body.weeklyWindows)) return 'weeklyWindows must be an array.';
  if (!Array.isArray(body.blockedPeriods)) return 'blockedPeriods must be an array.';

  const byWeekday = new Map();
  for (const [index, window] of body.weeklyWindows.entries()) {
    if (!isPlainObject(window) || Object.keys(window).some(key => !['weekday', 'startTime', 'endTime'].includes(key)) ||
        !Number.isInteger(window.weekday) || window.weekday < 1 || window.weekday > 7 ||
        typeof window.startTime !== 'string' || !timePattern.test(window.startTime) ||
        typeof window.endTime !== 'string' || !timePattern.test(window.endTime)) {
      return `Weekly window ${index + 1} must have a weekday from 1 to 7 and valid HH:mm times.`;
    }
    const start = minutes(window.startTime);
    const end = minutes(window.endTime);
    if (end <= start) return `Weekly window ${index + 1} must end after it starts.`;
    const ranges = byWeekday.get(window.weekday) || [];
    if (ranges.some(range => start < range.end && range.start < end)) {
      return `Weekly window ${index + 1} overlaps another window on the same weekday.`;
    }
    ranges.push({ start, end });
    byWeekday.set(window.weekday, ranges);
    if (end - start < body.appointmentDurationMinutes) {
      return `Weekly window ${index + 1} is shorter than the appointment duration.`;
    }
  }

  for (const [index, period] of body.blockedPeriods.entries()) {
    if (!isPlainObject(period) || Object.keys(period).some(key => !['id', 'startDate', 'endDate', 'reason'].includes(key)) ||
        !isCalendarDate(period.startDate) || !isCalendarDate(period.endDate) || period.endDate < period.startDate) {
      return `Blocked period ${index + 1} needs valid dates in YYYY-MM-DD format. The last date must be on or after the first.`;
    }
    if (period.id !== undefined && (typeof period.id !== 'string' || !mongoose.isObjectIdOrHexString(period.id))) {
      return `Blocked period ${index + 1} has an invalid ID.`;
    }
    if (period.reason !== undefined && typeof period.reason !== 'string') {
      return `Blocked period ${index + 1} reason must be a string.`;
    }
  }
  return null;
}

function serialize(document) {
  if (!document) return null;
  return {
    id: String(document._id),
    timeZone: ADVISOR_TIME_ZONE,
    appointmentDurationMinutes: document.appointmentDurationMinutes,
    weeklyWindows: (document.weeklyWindows || []).map(({ weekday, startTime, endTime }) => ({ weekday, startTime, endTime })),
    blockedPeriods: (document.blockedPeriods || []).map(period => ({
      id: String(period._id), ...blockedDates(period),
      ...(period.reason !== undefined && { reason: period.reason })
    })),
    version: document.version,
    updatedAt: document.updatedAt
  };
}

async function getAvailability(advisorId) {
  if (!mongoose.isObjectIdOrHexString(advisorId)) throw Object.assign(new Error('Invalid Advisor.'), { status: 400 });
  const record = await AdvisorAvailability.findOne({ advisor: advisorId }).lean();
  return serialize(record);
}

async function saveAvailability(advisorId, body) {
  if (!mongoose.isObjectIdOrHexString(advisorId)) throw Object.assign(new Error('Invalid Advisor.'), { status: 400 });
  const validationError = validateAvailability(body);
  if (validationError) throw Object.assign(new Error(validationError), { status: 400 });
  const { expectedVersion, appointmentDurationMinutes, weeklyWindows, blockedPeriods } = body;
  const values = {
    timeZone: ADVISOR_TIME_ZONE,
    appointmentDurationMinutes,
    weeklyWindows
  };

  if (expectedVersion === 0) {
    try {
      const [created] = await AdvisorAvailability.create([{
        advisor: advisorId, ...values, blockedPeriods: blockedPeriodValues(blockedPeriods), version: 1
      }]);
      return serialize(created);
    } catch (error) {
      if (error.code === 11000) throw Object.assign(new Error('Availability changed in another session. Reload before saving.'), { status: 409 });
      throw error;
    }
  }

  return transaction(async session => {
    const existing = blockedPeriods.some(period => period.id)
      ? await AdvisorAvailability.findOne({ advisor: advisorId, version: expectedVersion }).session(session).lean()
      : null;
    const blocks = blockedPeriodValues(blockedPeriods, existing?.blockedPeriods);
    const updated = await AdvisorAvailability.findOneAndUpdate(
      { advisor: advisorId, version: expectedVersion },
      { $set: { ...values, blockedPeriods: blocks }, $inc: { version: 1, bookingRevision: 1 } },
      { returnDocument: 'after', runValidators: true, session }
    );
    if (!updated) {
      const exists = await AdvisorAvailability.exists({ advisor: advisorId }).session(session);
      if (!exists) throw Object.assign(new Error('Availability does not exist. Reload before saving.'), { status: 409 });
      throw Object.assign(new Error('Availability changed in another session. Reload before saving.'), { status: 409 });
    }

    if (blocks.length) {
      const conflicts = await Appointment.exists({
        advisor: advisorId,
        status: { $in: BLOCKING_APPOINTMENT_STATUSES },
        $or: blocks.map(({ startAt, endAt }) => ({ startAt: { $lt: endAt }, endAt: { $gt: startAt } }))
      }).session(session);
      if (conflicts) throw Object.assign(new Error('A blocked date overlaps a booked appointment. Choose other dates or resolve the booking before saving.'), { status: 409 });
    }
    return serialize(updated);
  });
}

module.exports = { getAvailability, saveAvailability, validateAvailability, serialize };
