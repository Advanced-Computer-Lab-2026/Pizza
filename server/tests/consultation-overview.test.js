const assert = require('node:assert/strict');
const { test } = require('node:test');
const Appointment = require('../models/Appointment');
const ConsultationAction = require('../models/ConsultationAction');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const User = require('../models/User');
const { overviewRange, availabilityMinutes, metricsFor, consultationOverview, subtractIntervals } = require('../services/consultationOverview');

const advisorId = '111111111111111111111111';
const chain = value => ({ select() { return this; }, sort() { return this; }, lean: async () => value });

test('REQ155 inclusive Cairo date ranges include the entire final day and have bounded validation', () => {
  const range = overviewRange({ fromDate: '2026-12-01', toDate: '2026-12-07' });
  assert.equal(range.startAt.toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(range.endAt.toISOString(), '2026-12-07T22:00:00.000Z');
  const current = overviewRange({}, new Date('2026-12-06T22:30:00Z'));
  assert.equal(current.fromDate, '2026-12-01');
  assert.equal(current.toDate, '2026-12-31');
  for (const query of [
    { fromDate: '2026-12-08', toDate: '2026-12-07' }, { fromDate: '2026-12-01' },
    { fromDate: '2026-02-30', toDate: '2026-03-01' }, { fromDate: '2026-01-01', toDate: '2027-12-01' },
    { student: 'forged' }, { advisor: 'invalid' }
  ]) assert.throws(() => overviewRange(query), error => error.status === 400);
});

test('REQ155 capacity subtracts blocked intervals once and clips partial windows', () => {
  const range = overviewRange({ fromDate: '2030-01-07', toDate: '2030-01-07' });
  const availability = { timeZone: 'Africa/Cairo', weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
    blockedPeriods: [
      { startAt: new Date('2030-01-07T07:15:00Z'), endAt: new Date('2030-01-07T07:45:00Z') },
      { startAt: new Date('2030-01-07T07:30:00Z'), endAt: new Date('2030-01-07T08:00:00Z') }
    ] };
  assert.equal(availabilityMinutes(availability, range), 75);
  assert.equal(availabilityMinutes(null, range), null);
  assert.deepEqual(subtractIntervals([[0, 120]], [[-10, 10], [20, 30], [25, 40], [110, 130]]), [[10, 20], [40, 110]]);
});

test('REQ155 DST gap/fold windows are excluded consistently with booking slot generation', () => {
  for (const [date, weekday, startTime, endTime] of [
    ['2027-04-30', 5, '00:00', '02:00'],
    ['2027-10-28', 4, '22:00', '23:30']
  ]) {
    assert.equal(availabilityMinutes({
      weeklyWindows: [{ weekday, startTime, endTime }], blockedPeriods: []
    }, overviewRange({ fromDate: date, toDate: date })), 0);
  }
});

test('REQ155 utilization excludes cancelled/rescheduled bookings and avoids double-counting overlapping intervals', () => {
  const range = overviewRange({ fromDate: '2030-01-07', toDate: '2030-01-07' });
  const make = (status, startAt, endAt) => ({ status, startAt, endAt });
  const metrics = metricsFor([
    make('Completed', '2030-01-07T07:00:00Z', '2030-01-07T07:30:00Z'),
    make('Booked', '2030-01-07T07:15:00Z', '2030-01-07T07:45:00Z'),
    make('NoShow', '2030-01-07T08:00:00Z', '2030-01-07T08:30:00Z'),
    make('Cancelled', '2030-01-07T09:00:00Z', '2030-01-07T10:00:00Z'),
    make('Rescheduled', '2030-01-07T11:00:00Z', '2030-01-07T12:00:00Z')
  ], [
    { _id: { status: 'Pending' }, count: 1, overdue: 1 },
    { _id: { status: 'Completed' }, count: 1, overdue: 0 },
    { _id: { status: 'Closed' }, count: 2, overdue: 0 }
  ], 150, range);
  assert.equal(metrics.bookings, 5);
  assert.equal(metrics.occupiedMinutes, 75);
  assert.equal(metrics.utilizationPercent, 50);
  assert.equal(metrics.attendancePercent, 50);
  assert.equal(metrics.followUps.total, 4);
  assert.equal(metrics.followUps.completionPercent, 75);
  assert.equal(metrics.followUps.closurePercent, 50);
  assert.equal(metrics.followUps.overdue, 1);
});

test('REQ155 empty denominators show unavailable rates rather than invented percentages', () => {
  const metrics = metricsFor([], [], 0, overviewRange({}));
  assert.equal(metrics.utilizationPercent, null);
  assert.equal(metrics.attendancePercent, null);
  assert.equal(metrics.followUps.completionPercent, null);
});

test('REQ155 overview loads aggregate metadata only and never returns notes, student records or action text', async t => {
  const projections = [];
  t.mock.method(Appointment, 'find', filter => {
    assert.equal(filter.advisor, advisorId);
    return { select(fields) { projections.push(fields); return chain([{
      _id: '222222222222222222222222', advisor: advisorId, status: 'Completed',
      startAt: new Date('2030-01-07T07:00:00Z'), endAt: new Date('2030-01-07T07:30:00Z'),
      privateNotes: 'PRIVATE-NOTE', publishedSummary: 'PRIVATE-SUMMARY', student: 'PRIVATE-STUDENT'
    }]); } };
  });
  t.mock.method(AdvisorAvailability, 'find', () => chain([{ advisor: advisorId, timeZone: 'Africa/Cairo',
    weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: [] }]));
  t.mock.method(User, 'find', () => chain([{ _id: advisorId, fullName: 'Test Advisor' }]));
  t.mock.method(ConsultationAction, 'aggregate', async pipeline => {
    assert.deepEqual(pipeline[0].$match.appointment.$in, ['222222222222222222222222']);
    assert.equal(JSON.stringify(pipeline).includes('progressNote'), false);
    return [{ _id: { advisor: advisorId, status: 'Closed' }, count: 1, overdue: 0 }];
  });
  for (const role of ['Coordinator', 'Administrator']) {
    const result = await consultationOverview({ role }, { fromDate: '2030-01-07', toDate: '2030-01-07', advisor: advisorId });
    assert.equal(result.totals.utilizationPercent, 50);
    assert.equal(result.byAdvisor[0].followUps.closurePercent, 100);
    assert.equal(JSON.stringify(result).includes('PRIVATE-'), false);
  }
  assert.deepEqual(projections, ['_id advisor status startAt endAt', '_id advisor status startAt endAt']);
});

test('REQ155 students and Advisors cannot run staff aggregate queries', async () => {
  for (const role of ['Student', 'Advisor']) await assert.rejects(consultationOverview({ role }), error => error.status === 403);
});
