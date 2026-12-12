const { Temporal } = require('@js-temporal/polyfill');
const { isObjectIdOrHexString } = require('mongoose');
const Appointment = require('../models/Appointment');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const { ADVISOR_TIME_ZONE, APPOINTMENT_STATUSES } = require('../models/appointmentContract');
const User = require('../models/User');

const STATUSES = Object.values(APPOINTMENT_STATUSES);
const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const idOf = value => String(value?._id || value || '');
const percent = (numerator, denominator) => denominator ? Math.round(numerator / denominator * 1000) / 10 : null;

function validateDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('Enter a valid date in YYYY-MM-DD format.');
  try {
    return Temporal.PlainDate.from(value, { overflow: 'reject' });
  } catch {
    fail('Enter a valid calendar date.');
  }
}

function overviewRange(query = {}, now = new Date()) {
  if (Object.keys(query).some(key => !['fromDate', 'toDate', 'advisor'].includes(key))) fail('Unsupported overview filter.');
  if (Boolean(query.fromDate) !== Boolean(query.toDate)) fail('Choose both a start and end date.');
  const today = Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO(ADVISOR_TIME_ZONE).toPlainDate();
  const first = query.fromDate ? validateDate(query.fromDate) : today.with({ day: 1 });
  const last = query.toDate ? validateDate(query.toDate) : first.with({ day: first.daysInMonth });
  const days = last.since(first).days;
  if (days < 0 || days > 365) fail('Choose an ordered date range of at most 366 days.');
  if (query.advisor && !isObjectIdOrHexString(query.advisor)) fail('Invalid Advisor.');
  const from = first.toZonedDateTime(ADVISOR_TIME_ZONE).toInstant();
  const to = last.add({ days: 1 }).toZonedDateTime(ADVISOR_TIME_ZONE).toInstant();
  return { fromDate: first.toString(), toDate: last.toString(),
    startAt: new Date(Number(from.epochMilliseconds)), endAt: new Date(Number(to.epochMilliseconds)) };
}

function mergeIntervals(intervals) {
  const merged = [];
  for (const interval of intervals.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && interval[0] <= previous[1]) previous[1] = Math.max(previous[1], interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}

function subtractIntervals(windows, blocked) {
  const result = [];
  const blocks = mergeIntervals(blocked);
  for (const [start, end] of mergeIntervals(windows)) {
    let cursor = start;
    for (const [blockStart, blockEnd] of blocks) {
      if (blockEnd <= cursor || blockStart >= end) continue;
      if (blockStart > cursor) result.push([cursor, blockStart]);
      cursor = Math.max(cursor, blockEnd);
      if (cursor >= end) break;
    }
    if (cursor < end) result.push([cursor, end]);
  }
  return result;
}

function availabilityMinutes(availability, range) {
  if (!availability) return null;
  const from = Temporal.Instant.fromEpochMilliseconds(range.startAt.getTime());
  const to = Temporal.Instant.fromEpochMilliseconds(range.endAt.getTime());
  const first = from.toZonedDateTimeISO(ADVISOR_TIME_ZONE).toPlainDate();
  const last = to.toZonedDateTimeISO(ADVISOR_TIME_ZONE).toPlainDate();
  const windows = [];
  for (let date = first; Temporal.PlainDate.compare(date, last) <= 0; date = date.add({ days: 1 })) {
    for (const window of availability.weeklyWindows || []) {
      if (window.weekday !== date.dayOfWeek) continue;
      try {
        const boundary = time => Temporal.PlainDateTime.from(`${date}T${time}`)
          .toZonedDateTime(ADVISOR_TIME_ZONE, { disambiguation: 'reject' }).epochMilliseconds;
        windows.push([Math.max(Number(boundary(window.startTime)), range.startAt.getTime()),
          Math.min(Number(boundary(window.endTime)), range.endAt.getTime())]);
      } catch {
        // Use the same DST gap/fold treatment as the existing slot engine.
      }
    }
  }
  return subtractIntervals(windows, (availability.blockedPeriods || []).map(period =>
    [new Date(period.startAt).getTime(), new Date(period.endAt).getTime()]))
    .reduce((sum, [start, end]) => sum + (end - start) / 60_000, 0);
}

function metricsFor(appointments, availableMinutes, range) {
  const counts = Object.fromEntries(STATUSES.map(status => [status, 0]));
  const occupied = [];
  for (const row of appointments) {
    if (Object.hasOwn(counts, row.status)) counts[row.status]++;
    if (['Booked', 'Completed', 'NoShow'].includes(row.status)) occupied.push([
      Math.max(new Date(row.startAt).getTime(), range.startAt.getTime()),
      Math.min(new Date(row.endAt).getTime(), range.endAt.getTime())
    ]);
  }
  const occupiedMinutes = mergeIntervals(occupied).reduce((sum, [start, end]) => sum + (end - start) / 60_000, 0);
  return { bookings: appointments.length, statuses: counts, occupiedMinutes, availableMinutes,
    utilizationPercent: availableMinutes === null ? null : percent(occupiedMinutes, availableMinutes),
    attendancePercent: percent(counts.Completed, counts.Completed + counts.NoShow) };
}

async function consultationOverview(actor, query = {}, now = new Date()) {
  if (actor?.role !== 'Administrator') {
    throw Object.assign(new Error('You are not allowed to use this consultation feature.'), { status: 403 });
  }
  const range = overviewRange(query, now);
  const filter = { startAt: { $gte: range.startAt, $lt: range.endAt }, ...(query.advisor ? { advisor: query.advisor } : {}) };
  const [appointments, availability, advisors] = await Promise.all([
    // Select only the fields needed for aggregate appointment reporting.
    Appointment.find(filter).select('_id advisor status startAt endAt').lean(),
    AdvisorAvailability.find(query.advisor ? { advisor: query.advisor } : {})
      .select('advisor weeklyWindows blockedPeriods.startAt blockedPeriods.endAt').lean(),
    User.find({ role: 'Advisor' }).select('_id fullName').sort({ fullName: 1 }).lean()
  ]);
  const advisorNames = new Map(advisors.map(row => [idOf(row), row.fullName]));
  const availabilityById = new Map(availability.map(row => [idOf(row.advisor), row]));
  const advisorIds = new Set([...appointments.map(row => idOf(row.advisor)), ...availabilityById.keys()]);
  const byAdvisor = [...advisorIds].map(advisorId => {
    const rows = appointments.filter(row => idOf(row.advisor) === advisorId);
    return { advisor: { id: advisorId, name: advisorNames.get(advisorId) || 'Former Advisor' },
      ...metricsFor(rows, availabilityMinutes(availabilityById.get(advisorId), range), range) };
  }).sort((a, b) => a.advisor.name.localeCompare(b.advisor.name));
  // Sum occupancy per Advisor; simultaneous bookings for different Advisors
  // consume different capacity and must not be merged into one interval.
  const totals = metricsFor(appointments, null, range);
  totals.occupiedMinutes = byAdvisor.reduce((sum, row) => sum + row.occupiedMinutes, 0);
  totals.availableMinutes = byAdvisor.some(row => row.availableMinutes === null) ? null
    : byAdvisor.reduce((sum, row) => sum + row.availableMinutes, 0);
  totals.utilizationPercent = totals.availableMinutes === null ? null : percent(totals.occupiedMinutes, totals.availableMinutes);
  return { range: { fromDate: range.fromDate, toDate: range.toDate, timeZone: 'Africa/Cairo' },
    generatedAt: now, totals, byAdvisor, advisors: advisors.map(row => ({ id: idOf(row), name: row.fullName })),
    definitions: {
      utilization: 'Occupied consultation minutes (Booked, Completed and No-Show) divided by available minutes, excluding blocked periods. Uses the currently saved availability for the selected dates; historical availability changes are not versioned.'
    } };
}

module.exports = { consultationOverview, overviewRange, availabilityMinutes, mergeIntervals, subtractIntervals, metricsFor };
