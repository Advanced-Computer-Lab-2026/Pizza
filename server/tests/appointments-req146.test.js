const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const StudentProfile = require('../models/StudentProfile');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const User = require('../models/User');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const Notification = require('../models/Notification');
const service = require('../services/appointments');

const userId = '111111111111111111111111';
const studentId = '121212121212121212121212';
const advisorId = '222222222222222222222222';
const appointmentId = '333333333333333333333333';

function transactionMocks(t, appointment, { policyMinutes = 60, overlap = false, policyMissing = false } = {}) {
  t.mock.method(Notification, 'create', async rows => rows);
  t.mock.method(AppointmentDelivery, 'create', async rows => rows);
  const session = {};
  const calls = { appointmentFilter: null, writes: [], advisorLock: null, studentLock: null };
  t.mock.method(mongoose, 'startSession', async () => ({
    withTransaction: work => work(session), endSession: async () => {}
  }));
  t.mock.method(StudentProfile, 'findOne', filter => {
    assert.deepEqual(filter, { user: userId, studentType: 'Advising' });
    return { session() { return this; }, lean: async () => ({ _id: studentId, studentType: 'Advising' }) };
  });
  t.mock.method(StudentProfile, 'updateOne', async (...args) => { calls.studentLock = args; return { matchedCount: 1 }; });
  t.mock.method(AdvisorAvailability, 'updateOne', async (...args) => { calls.advisorLock = args; return { matchedCount: 1 }; });
  t.mock.method(AdvisorAvailability, 'findOne', filter => ({
    session() { return this; }, lean: async () => ({
      advisor: filter.advisor, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }], blockedPeriods: []
    })
  }));
  t.mock.method(AppointmentPolicy, 'findOne', () => ({
    session() { return this; }, lean: async () => policyMissing ? null : ({ scope: 'global', version: 7,
      bookingNotice: { minimumLeadTimeMinutes: 0 }, cancellationNotice: { minimumLeadTimeMinutes: policyMinutes } })
  }));
  t.mock.method(Appointment, 'findOne', filter => {
    calls.appointmentFilter = filter;
    return { session() { return Promise.resolve(appointment); } };
  });
  t.mock.method(Appointment, 'exists', filter => {
    calls.overlapFilter = filter;
    return { session: async () => overlap ? { _id: '444444444444444444444444' } : null };
  });
  t.mock.method(Appointment, 'updateOne', async (...args) => { calls.writes.push(args); return { matchedCount: 1 }; });
  t.mock.method(Appointment.prototype, 'save', async function() { calls.created = this; return this; });
  return calls;
}

test('my appointments query is scoped only to the authenticated student profile', async t => {
  let profileQuery;
  let appointmentQuery;
  t.mock.method(StudentProfile, 'findOne', filter => {
    profileQuery = filter;
    return { lean: async () => ({ _id: studentId, studentType: 'Advising' }) };
  });
  const record = {
    _id: appointmentId, advisor: { _id: advisorId, fullName: 'Advisor' },
    startAt: new Date('2030-01-07T07:00:00.000Z'), endAt: new Date('2030-01-07T07:30:00.000Z'),
    durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Other', status: 'Booked'
  };
  t.mock.method(Appointment, 'find', filter => {
    appointmentQuery = filter;
    return { populate() { return this; }, sort() { return this; }, lean: async () => [record] };
  });

  const rows = await service.listMyAppointments(userId);
  assert.deepEqual(profileQuery, { user: userId, studentType: 'Advising' });
  assert.deepEqual(appointmentQuery, { student: studentId });
  assert.equal(rows[0].advisor.name, 'Advisor');
  assert.equal(rows[0].status, 'Booked');
});

test('cancellation writes only an owned Booked appointment', async t => {
  const startAt = new Date(Date.now() + 600_000);
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', startAt };
  const calls = transactionMocks(t, appointment, { policyMinutes: 2 });
  const result = await service.cancelAppointment(userId, appointmentId, {});
  assert.deepEqual(calls.appointmentFilter, { _id: appointmentId, student: studentId });
  assert.deepEqual(calls.writes[0][0], { _id: appointmentId, student: studentId, status: 'Booked' });
  assert.equal(calls.writes[0][1].$set.status, 'Cancelled');
  assert.equal(String(calls.writes[0][1].$set.cancelledBy), userId);
  assert.equal(result.status, 'Cancelled');
});

test('cancellation allows exactly the configured notice boundary', () => {
  const now = new Date('2030-01-01T00:00:00.000Z');
  const appointment = { startAt: new Date('2030-01-01T01:00:00.000Z') };
  assert.doesNotThrow(() => service.enforceCancellationNotice(appointment,
    { cancellationNotice: { minimumLeadTimeMinutes: 60 } }, now));
});

test('cancellation cutoff is inclusive immediately before, at, and after the threshold', () => {
  const now = new Date('2030-01-01T00:00:00.000Z');
  const policy = { cancellationNotice: { minimumLeadTimeMinutes: 60 } };
  assert.throws(() => service.enforceCancellationNotice({ startAt: new Date(now.getTime() + 3_599_999) }, policy, now), /cancellation notice/);
  assert.doesNotThrow(() => service.enforceCancellationNotice({ startAt: new Date(now.getTime() + 3_600_000) }, policy, now));
  assert.doesNotThrow(() => service.enforceCancellationNotice({ startAt: new Date(now.getTime() + 3_600_001) }, policy, now));
});

function mockRescheduleSlotReads(t, { appointment, studentId: ownerId = studentId, availability, overlaps = [] }) {
  t.mock.method(StudentProfile, 'findOne', () => ({ lean: async () => ({
    _id: ownerId, studentType: 'Advising', assignedAdvisor: '444444444444444444444444'
  }) }));
  t.mock.method(Appointment, 'findOne', filter => ({
    lean: async () => String(filter.student) === String(appointment.student) ? appointment : null
  }));
  t.mock.method(User, 'findById', id => {
    assert.equal(String(id), String(appointment.advisor));
    return { select() { return this; }, lean: async () => ({ _id: advisorId, fullName: 'Original Advisor' }) };
  });
  t.mock.method(AdvisorAvailability, 'findOne', filter => {
    assert.equal(String(filter.advisor), String(appointment.advisor));
    return { lean: async () => availability };
  });
  t.mock.method(AppointmentPolicy, 'findOne', () => ({ lean: async () => ({
    scope: 'global', version: 4, bookingNotice: { minimumLeadTimeMinutes: 0 }
  }) }));
  t.mock.method(Appointment, 'find', filter => ({
    select() { this.filter = filter; return this; },
    lean: async () => {
      assert.deepEqual(filter._id, { $ne: appointment._id });
      return overlaps;
    }
  }));
}

test('reschedule slot search uses the original Advisor and duration after reassignment and a duration change', async t => {
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', durationMinutes: 60 };
  mockRescheduleSlotReads(t, {
    appointment,
    availability: { advisor: '444444444444444444444444', timeZone: 'Africa/Cairo', appointmentDurationMinutes: 15,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }], blockedPeriods: [] }
  });
  const result = await service.listRescheduleSlots(userId, appointmentId, {
    fromAt: '2030-01-07T07:00:00.000Z', toAt: '2030-01-07T09:00:00.000Z'
  });
  assert.equal(result.advisor.id, advisorId);
  assert.equal(result.advisor.name, 'Original Advisor');
  assert.equal(result.durationMinutes, 60);
  assert.equal(result.slots[0].startAt, '2030-01-07T07:00:00.000Z');
  assert.equal(result.slots[0].endAt, '2030-01-07T08:00:00.000Z');
});

test('reschedule slot search excludes the original appointment from its own availability', async t => {
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', durationMinutes: 30 };
  mockRescheduleSlotReads(t, { appointment, availability: {
    timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
    weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '09:30' }], blockedPeriods: []
  } });
  const result = await service.listRescheduleSlots(userId, appointmentId, {
    fromAt: '2030-01-07T07:00:00.000Z', toAt: '2030-01-07T07:30:00.000Z'
  });
  assert.deepEqual(result.slots.map(slot => slot.startAt), ['2030-01-07T07:00:00.000Z']);
});

test('reschedule slot search filters other bookings and blocked periods', async t => {
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', durationMinutes: 30 };
  const otherBooking = { startAt: new Date('2030-01-07T07:30:00.000Z'), endAt: new Date('2030-01-07T07:45:00.000Z') };
  mockRescheduleSlotReads(t, { appointment, overlaps: [otherBooking], availability: {
    timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
    weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
    blockedPeriods: [{ startAt: new Date('2030-01-07T08:30:00.000Z'), endAt: new Date('2030-01-07T09:00:00.000Z') }]
  } });
  const result = await service.listRescheduleSlots(userId, appointmentId, {
    fromAt: '2030-01-07T07:00:00.000Z', toAt: '2030-01-07T09:00:00.000Z'
  });
  assert.deepEqual(result.slots.map(slot => slot.startAt), ['2030-01-07T07:00:00.000Z', '2030-01-07T07:45:00.000Z', '2030-01-07T08:00:00.000Z']);
});

test('another student cannot browse or book slots using a forged appointment ID', async t => {
  const appointment = { _id: appointmentId, student: '999999999999999999999999', advisor: advisorId, status: 'Booked', durationMinutes: 30 };
  mockRescheduleSlotReads(t, { appointment, studentId: studentId, availability: {} });
  await assert.rejects(service.listRescheduleSlots(userId, appointmentId, {
    fromAt: '2030-01-07T07:00:00.000Z', toAt: '2030-01-07T09:00:00.000Z'
  }), error => error.status === 404);
  assert.throws(() => service.validateBookingBody({ appointmentId, startAt: '2030-01-07T07:00:00.000Z', purpose: 'Other' }), /unsupported fields/);
});

test('cancellation inside the configured notice period does not update the appointment', async t => {
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', startAt: new Date(Date.now() + 30_000) };
  const calls = transactionMocks(t, appointment, { policyMinutes: 2 });
  await assert.rejects(service.cancelAppointment(userId, appointmentId, {}), error => error.status === 409 && /cancellation notice/.test(error.message));
  assert.equal(calls.writes.length, 0);
});

test('cancellation requires a configured global policy', async t => {
  const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked', startAt: new Date(Date.now() + 600_000) };
  const calls = transactionMocks(t, appointment, { policyMissing: true });
  await assert.rejects(service.cancelAppointment(userId, appointmentId, {}), error => error.status === 409 && /policy/.test(error.message));
  assert.equal(calls.writes.length, 0);
});

test('cancellation refuses every non-Booked status', async t => {
  for (const status of ['Cancelled', 'Rescheduled', 'Completed', 'NoShow']) {
    await t.test(status, async testContext => {
      const appointment = { _id: appointmentId, student: studentId, advisor: advisorId, status, startAt: new Date(Date.now() + 600_000) };
      const calls = transactionMocks(testContext, appointment);
      await assert.rejects(service.cancelAppointment(userId, appointmentId, {}), error => error.status === 409);
      assert.equal(calls.writes.length, 0);
    });
  }
});

test('cancellation and reschedule payloads reject client-controlled appointment fields', () => {
  assert.throws(() => service.validateTransitionBody({ status: 'Cancelled', advisor: advisorId }), /unsupported fields/);
  assert.throws(() => service.validateRescheduleBody({ startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z' }), /unsupported fields/);
  assert.throws(() => service.validateRescheduleBody({ startAt: '2030-01-07T07:00:00Z' }), /canonical UTC/);
});

test('reschedule creates a linked Booked replacement and preserves the original as Rescheduled', async t => {
  const appointment = {
    _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked',
    startAt: new Date('2030-01-07T07:00:00.000Z'), endAt: new Date('2030-01-07T07:30:00.000Z'),
    durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Schedule Review'
  };
  const calls = transactionMocks(t, appointment);
  const result = await service.rescheduleAppointment(userId, appointmentId, { startAt: '2030-01-07T07:30:00.000Z' });
  assert.equal(result.appointment.status, 'Rescheduled');
  assert.equal(String(result.appointment.rescheduledTo), String(result.replacement._id));
  assert.equal(String(result.replacement.rescheduledFrom), appointmentId);
  assert.equal(result.replacement.status, 'Booked');
  assert.equal(result.replacement.endAt.toISOString(), '2030-01-07T08:00:00.000Z');
  assert.equal(calls.writes[0][1].$set.status, 'Rescheduled');
  assert.deepEqual(calls.overlapFilter._id, { $ne: appointmentId });
});

test('reschedule rejects an overlapping replacement and does not update the original', async t => {
  const appointment = {
    _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked',
    startAt: new Date('2030-01-07T07:00:00.000Z'), endAt: new Date('2030-01-07T07:30:00.000Z'),
    durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Other'
  };
  const calls = transactionMocks(t, appointment, { overlap: true });
  await assert.rejects(service.rescheduleAppointment(userId, appointmentId, { startAt: '2030-01-07T07:30:00.000Z' }), error => error.status === 409);
  assert.equal(calls.writes.length, 0);
  assert.equal(calls.created, undefined);
});

test('rescheduling enforces cancellation notice and blocks advisor blocked periods', async t => {
  const appointment = {
    _id: appointmentId, student: studentId, advisor: advisorId, status: 'Booked',
    startAt: new Date('2030-01-07T07:00:00.000Z'), endAt: new Date('2030-01-07T07:30:00.000Z'),
    durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Other'
  };
  const calls = transactionMocks(t, appointment, { policyMinutes: 2_000_000 });
  await assert.rejects(service.rescheduleAppointment(userId, appointmentId, { startAt: '2030-01-07T07:30:00.000Z' }), /cancellation notice/);
  assert.equal(calls.writes.length, 0);

  const availability = {
    timeZone: 'Africa/Cairo', weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
    blockedPeriods: [{ startAt: new Date('2030-01-07T07:30:00.000Z'), endAt: new Date('2030-01-07T08:00:00.000Z') }]
  };
  assert.throws(() => service.validateRescheduleSlot({
    startAt: '2030-01-07T07:30:00.000Z', durationMinutes: 30, availability,
    policy: { bookingNotice: { minimumLeadTimeMinutes: 0 } },
    now: require('@js-temporal/polyfill').Temporal.Instant.from('2029-01-01T00:00:00.000Z')
  }), /blocked by the Advisor/);
});
