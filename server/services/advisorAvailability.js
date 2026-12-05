const mongoose = require('mongoose');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Appointment = require('../models/Appointment');
const { BLOCKING_APPOINTMENT_STATUSES } = require('../models/appointmentContract');
const transaction = require('./transactions');

const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isValidTimeZone(value) {
  // Intl also accepts fixed UTC offsets, which are not IANA timezone IDs.
  if (typeof value !== 'string' || !value.trim() || /^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function isCanonicalUtcIso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString() === value;
}

function minutes(value) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function validateAvailability(body) {
  if (!isPlainObject(body)) return 'Request body must be an object.';
  const allowed = ['expectedVersion', 'timeZone', 'appointmentDurationMinutes', 'weeklyWindows', 'blockedPeriods'];
  if (Object.keys(body).some(key => !allowed.includes(key))) return 'Request contains an unsupported field.';
  if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
    return 'expectedVersion must be a non-negative integer.';
  }
  if (!isValidTimeZone(body.timeZone)) return 'Enter a valid IANA timezone identifier.';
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
    if (!isPlainObject(period) || Object.keys(period).some(key => !['startAt', 'endAt', 'reason'].includes(key)) ||
        !isCanonicalUtcIso(period.startAt) || !isCanonicalUtcIso(period.endAt) ||
        new Date(period.endAt) <= new Date(period.startAt)) {
      return `Blocked period ${index + 1} must use canonical UTC ISO timestamps with endAt after startAt.`;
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
    timeZone: document.timeZone,
    appointmentDurationMinutes: document.appointmentDurationMinutes,
    weeklyWindows: (document.weeklyWindows || []).map(({ weekday, startTime, endTime }) => ({ weekday, startTime, endTime })),
    blockedPeriods: (document.blockedPeriods || []).map(period => ({
      id: String(period._id), startAt: new Date(period.startAt).toISOString(), endAt: new Date(period.endAt).toISOString(),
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
  const { expectedVersion, timeZone, appointmentDurationMinutes, weeklyWindows, blockedPeriods } = body;
  const values = {
    timeZone,
    appointmentDurationMinutes,
    weeklyWindows,
    blockedPeriods: blockedPeriods.map(period => ({
      startAt: new Date(period.startAt), endAt: new Date(period.endAt),
      ...(period.reason !== undefined && { reason: period.reason })
    }))
  };

  if (expectedVersion === 0) {
    try {
      const [created] = await AdvisorAvailability.create([{ advisor: advisorId, ...values, version: 1 }]);
      return serialize(created);
    } catch (error) {
      if (error.code === 11000) throw Object.assign(new Error('Availability changed in another session. Reload before saving.'), { status: 409 });
      throw error;
    }
  }

  return transaction(async session => {
    const updated = await AdvisorAvailability.findOneAndUpdate(
      { advisor: advisorId, version: expectedVersion },
      { $set: values, $inc: { version: 1, bookingRevision: 1 } },
      { new: true, runValidators: true, session }
    );
    if (!updated) {
      const exists = await AdvisorAvailability.exists({ advisor: advisorId }).session(session);
      if (!exists) throw Object.assign(new Error('Availability does not exist. Reload before saving.'), { status: 409 });
      throw Object.assign(new Error('Availability changed in another session. Reload before saving.'), { status: 409 });
    }

    if (blockedPeriods.length) {
      const conflicts = await Appointment.exists({
        advisor: advisorId,
        status: { $in: BLOCKING_APPOINTMENT_STATUSES },
        $or: blockedPeriods.map(period => ({ startAt: { $lt: new Date(period.endAt) }, endAt: { $gt: new Date(period.startAt) } }))
      }).session(session);
      if (conflicts) throw Object.assign(new Error('A blocked period overlaps a booked appointment. Existing appointments were preserved; adjust the blocked period and try again.'), { status: 409 });
    }
    return serialize(updated);
  });
}

module.exports = { getAvailability, saveAvailability, validateAvailability, isValidTimeZone, isCanonicalUtcIso, serialize };
