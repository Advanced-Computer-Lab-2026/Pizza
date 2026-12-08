const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { Temporal } = require('@js-temporal/polyfill');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const StudentProfile = require('../models/StudentProfile');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Appointment = require('../models/Appointment');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const Notification = require('../models/Notification');
const CalendarIntegration = require('../models/CalendarIntegration');
const createApp = require('../app');
const service = require('../services/appointments');

const studentUserId = '111111111111111111111111';
const studentProfileId = '121212121212121212121212';
const advisorId = '222222222222222222222222';
const availability = {
  _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: advisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
  weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: []
};

function makeAvailability({ date, timeZone, weekday, startTime, endTime, duration = 30, blockedPeriods = [] }) {
  return { timeZone, appointmentDurationMinutes: duration, weeklyWindows: [{ weekday, startTime, endTime }], blockedPeriods };
}

function endpoint(t, { role = 'Student', loggedIn = true, studentType = 'Advising', profile = true, assigned = advisorId,
  slotsAvailability = availability, bookings = [], accountAdvisor = null, appointmentRecord = null,
  calendarIntegration = { providerAccountId: 'test-account' } } = {}) {
  let savedAppointment = null;
  t.mock.method(Notification, 'create', async rows => rows);
  t.mock.method(AppointmentDelivery, 'create', async rows => rows);
  t.mock.method(AppointmentDelivery, 'updateOne', async () => ({}));
  t.mock.method(CalendarIntegration, 'findOne', () => ({ lean: async () => calendarIntegration }));
  let availabilityFilter;
  let bookingFilter;
  let ownedAppointmentFilter;
  const appointmentWrites = [];
  const advisor = accountAdvisor || { _id: advisorId, fullName: 'Assigned Advisor', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true };
  const student = profile ? { _id: studentProfileId, user: studentUserId, studentType, assignedAdvisor: assigned } : null;

  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? ({ user: studentUserId, authVersion: 0 }) : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: studentUserId, email: role === 'Student' ? 'student@student.guc.edu.eg' : 'coordinator@guc.edu.eg', role, accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0 }) }));
  t.mock.method(User, 'findOne', () => ({
    select() { return this; }, session() { return this; }, async lean() { return advisor; }
  }));
  t.mock.method(StudentProfile, 'findOne', filter => {
    assert.deepEqual(filter, { user: studentUserId, studentType: 'Advising' });
    return { session() { return this; }, async lean() { return student?.studentType === 'Advising' ? student : null; } };
  });
  t.mock.method(StudentProfile, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(AdvisorAvailability, 'findOne', filter => {
    availabilityFilter = filter;
    return { session() { return this; }, async lean() { return slotsAvailability; } };
  });
  t.mock.method(AdvisorAvailability, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Appointment, 'find', filter => {
    bookingFilter = filter;
    return { select() { return this; }, populate() { return this; }, sort() { return this; }, async lean() { return bookings; } };
  });
  t.mock.method(Appointment, 'findOne', filter => {
    ownedAppointmentFilter = filter;
    return { session: async () => appointmentRecord };
  });
  t.mock.method(Appointment, 'updateOne', async (...args) => { appointmentWrites.push(args); return { matchedCount: 1 }; });
  t.mock.method(Appointment, 'exists', filter => {
    bookingFilter = filter;
    return { async session() { return null; } };
  });
  t.mock.method(Appointment.prototype, 'save', async function() { savedAppointment = this; return this; });
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: work => work({}), endSession: async () => {} }));

  const app = createApp({ secret: 'appointments-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  return once(server, 'listening').then(() => {
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    return {
      get saved() { return savedAppointment; },
      get availabilityFilter() { return availabilityFilter; },
    get bookingFilter() { return bookingFilter; },
      get ownedAppointmentFilter() { return ownedAppointmentFilter; },
      get appointmentWrites() { return appointmentWrites; },
      async request(path, { method = 'GET', body } = {}) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
          method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: `guc_session=${'a'.repeat(64)}` },
          ...(body === undefined ? {} : { body: JSON.stringify(body) })
        });
        const json = response.status === 204 ? null : await response.json();
        return { status: response.status, body: json };
      }
    };
  });
}

test('REQ150 calendar retry endpoint rejects unauthenticated users, other roles and normal students', async t => {
  for (const options of [{ loggedIn: false }, { role: 'Advisor' }, { role: 'Coordinator' }, { studentType: 'Normal' }]) {
    const api = await endpoint(t, options);
    assert.equal((await api.request('/api/appointments/calendar-sync', { method: 'POST' })).status,
      options.loggedIn === false ? 401 : 403);
  }
});

test('REQ150 calendar retry endpoint rejects user IDs and requires an existing connection', async t => {
  const api = await endpoint(t, { calendarIntegration: null });
  assert.equal((await api.request('/api/appointments/calendar-sync', {
    method: 'POST', body: { userId: 'someone-else' }
  })).status, 400);
  assert.equal((await api.request('/api/appointments/calendar-sync', { method: 'POST', body: [] })).status, 400);
  assert.equal((await api.request('/api/appointments/calendar-sync', { method: 'POST' })).status, 409);
});

test('REQ150 calendar retry endpoint acknowledges queued work without claiming sync success', async t => {
  const api = await endpoint(t, { bookings: [{ _id: '333333333333333333333333', status: 'Booked' }] });
  const response = await api.request('/api/appointments/calendar-sync', { method: 'POST' });
  assert.equal(response.status, 202);
  assert.equal(response.body.queued, 1);
  assert.match(response.body.message, /queued/);
  assert.equal(api.bookingFilter.student, studentProfileId);
});

test('slot generation expands local recurring windows and removes blocked intervals', () => {
  const windows = makeAvailability({ date: '2027-01-11', timeZone: 'Africa/Cairo', weekday: 1, startTime: '09:00', endTime: '10:30',
    blockedPeriods: [{ startAt: new Date('2027-01-11T07:15:00.000Z'), endAt: new Date('2027-01-11T07:45:00.000Z') }] });
  const candidates = service.generateCandidates({ availability: windows,
    from: Temporal.Instant.from('2027-01-11T00:00:00.000Z'), to: Temporal.Instant.from('2027-01-12T00:00:00.000Z'),
    now: Temporal.Instant.from('2027-01-10T00:00:00.000Z') });
  assert.deepEqual(candidates.map(slot => slot.startAt.toISOString()), ['2027-01-11T07:45:00.000Z', '2027-01-11T08:00:00.000Z']);
  assert.equal(candidates[0].localStart, '2027-01-11T09:45');
  assert.equal(candidates[0].localOffset, '+02:00');
});

test('empty availability returns immediately without expanding dates', () => {
  assert.deepEqual(service.generateCandidates({
    availability: { timeZone: 'not-a-timezone', weeklyWindows: [], blockedPeriods: [] },
    from: Temporal.Instant.from('2027-01-01T00:00:00.000Z'),
    to: Temporal.Instant.from('2027-01-31T00:00:00.000Z'),
    now: Temporal.Instant.from('2026-12-01T00:00:00.000Z')
  }), []);
});

test('empty weekly availability returns no slots without querying appointments', async t => {
  const emptyAvailability = makeAvailability({ timeZone: 'Africa/Cairo', weekday: 1, startTime: '09:00', endTime: '10:00' });
  emptyAvailability.weeklyWindows = [];
  const api = await endpoint(t, { slotsAvailability: emptyAvailability });
  const response = await api.request('/api/appointments/my-advisor/slots?fromAt=2027-01-01T00:00:00.000Z&toAt=2027-01-31T00:00:00.000Z');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.slots, []);
  assert.equal(api.bookingFilter, undefined);
});

test('live slot results remove overlapping Booked appointments while allowing adjacent slots', async t => {
  const api = await endpoint(t, { slotsAvailability: makeAvailability({ date: '2027-01-11', timeZone: 'Africa/Cairo', weekday: 1,
    startTime: '09:00', endTime: '10:30' }), bookings: [{ startAt: new Date('2027-01-11T07:30:00.000Z'), endAt: new Date('2027-01-11T08:00:00.000Z') }] });
  const response = await api.request('/api/appointments/my-advisor/slots?fromAt=2027-01-11T00:00:00.000Z&toAt=2027-01-12T00:00:00.000Z');
  assert.deepEqual(response.body.slots.map(slot => slot.startAt), ['2027-01-11T07:00:00.000Z', '2027-01-11T08:00:00.000Z']);
});

test('DST gaps and folds skip that recurring window date instead of shifting local boundaries', () => {
  const spring = service.generateCandidates({ availability: makeAvailability({ weekday: 5, startTime: '00:00', endTime: '02:00' }),
    from: Temporal.Instant.from('2027-04-29T00:00:00.000Z'), to: Temporal.Instant.from('2027-05-01T00:00:00.000Z'),
    now: Temporal.Instant.from('2027-04-01T00:00:00.000Z') });
  const fall = service.generateCandidates({ availability: makeAvailability({ weekday: 4, startTime: '22:00', endTime: '23:30' }),
    from: Temporal.Instant.from('2027-10-27T00:00:00.000Z'), to: Temporal.Instant.from('2027-10-29T00:00:00.000Z'),
    now: Temporal.Instant.from('2027-10-01T00:00:00.000Z') });
  assert.deepEqual(spring, []);
  assert.deepEqual(fall, []);
});

test('slot search uses Cairo on legacy records and removes every slot on a blocked Cairo date', async t => {
  const api = await endpoint(t, { slotsAvailability: makeAvailability({
    timeZone: 'Europe/Berlin', weekday: 1, startTime: '09:00', endTime: '10:00',
    blockedPeriods: [{ startAt: new Date('2027-01-10T22:00:00Z'), endAt: new Date('2027-01-11T22:00:00Z') }]
  }) });
  const response = await api.request('/api/appointments/my-advisor/slots?fromAt=2027-01-11T00:00:00.000Z&toAt=2027-01-19T00:00:00.000Z');
  assert.equal(response.status, 200);
  assert.equal(response.body.advisor.timeZone, 'Africa/Cairo');
  assert.deepEqual(response.body.slots.map(slot => slot.startAt), [
    '2027-01-18T07:00:00.000Z', '2027-01-18T07:15:00.000Z', '2027-01-18T07:30:00.000Z'
  ]);
});

test('calendar searches include a full 31-day Cairo month and its first local morning', async t => {
  const api = await endpoint(t, { slotsAvailability: makeAvailability({
    weekday: 6, startTime: '00:30', endTime: '01:00'
  }) });
  const month = await api.request('/api/appointments/my-advisor/slots?fromDate=2027-05-01&throughDate=2027-05-31');
  assert.equal(month.status, 200);
  assert.equal(month.body.slots.length, 5);
  assert.equal(month.body.slots[0].localStart, '2027-05-01T00:30');
  assert.equal(month.body.slots[0].startAt, '2027-04-30T21:30:00.000Z');

  const day = await api.request('/api/appointments/my-advisor/slots?fromDate=2027-05-01&throughDate=2027-05-01');
  assert.equal(day.status, 200);
  assert.deepEqual(day.body.slots, [month.body.slots[0]]);

  for (const query of [
    'fromDate=2027-05-01&throughDate=2027-06-01',
    'fromDate=2027-05-02&throughDate=2027-05-01',
    'fromDate=2027-02-30&throughDate=2027-03-02',
    'fromDate=2027-05-01&toAt=2027-05-02T00:00:00.000Z'
  ]) {
    assert.equal((await api.request(`/api/appointments/my-advisor/slots?${query}`)).status, 400);
  }
});

test('slot query rejects reversed, equal, and over-31-calendar-day ranges', () => {
  assert.throws(() => service.validateSlotQuery('2027-01-02T00:00:00.000Z', '2027-01-01T00:00:00.000Z'), /later than fromAt/);
  assert.throws(() => service.validateSlotQuery('2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'), /later than fromAt/);
  assert.throws(() => service.validateSlotQuery('2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.001Z'), /31 UTC calendar days/);
  assert.equal(service.validateSlotQuery('2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z').to.toString(), '2027-02-01T00:00:00Z');
});

test('slot endpoint returns a clear 400 for a range exceeding 31 UTC calendar dates', async t => {
  const api = await endpoint(t);
  const response = await api.request('/api/appointments/my-advisor/slots?fromAt=2027-01-01T00:00:00.000Z&toAt=2027-02-01T00:00:00.001Z');
  assert.equal(response.status, 400);
  assert.match(response.body.message, /31 UTC calendar days/);
});

test('booking notice filters candidates and adjacent windows produce valid non-overlap boundaries', () => {
  const candidates = service.generateCandidates({ availability: makeAvailability({ date: '2027-01-11', timeZone: 'Africa/Cairo', weekday: 1, startTime: '09:00', endTime: '10:00' }),
    from: Temporal.Instant.from('2027-01-11T00:00:00.000Z'), to: Temporal.Instant.from('2027-01-12T00:00:00.000Z'),
    now: Temporal.Instant.from('2027-01-11T07:00:00.000Z') });
  assert.deepEqual(candidates.map(slot => slot.startAt.toISOString()), ['2027-01-11T07:30:00.000Z']);
  assert.equal(service.generateCandidates({ availability: makeAvailability({ date: '2027-01-11', timeZone: 'Africa/Cairo', weekday: 1, startTime: '09:00', endTime: '09:30' }),
    from: Temporal.Instant.from('2027-01-11T00:00:00.000Z'), to: Temporal.Instant.from('2027-01-12T00:00:00.000Z'),
    now: Temporal.Instant.from('2027-01-10T00:00:00.000Z') }).length, 1);
});

test('slot and booking payload validation reject malformed or untrusted values', () => {
  assert.throws(() => service.validateSlotQuery('2027-01-11', '2027-01-12T00:00:00.000Z'), /canonical UTC/);
  assert.throws(() => service.validateBookingBody({ startAt: '2027-01-11T07:00:00.000Z', purpose: 'Other', advisor: advisorId }), /unsupported fields/);
  assert.throws(() => service.validateBookingBody({ startAt: '2027-01-11T07:00:00.000Z', purpose: 'Consultation' }), /purpose/);
  assert.equal(service.validateBookingBody({ startAt: '2027-01-11T07:00:00.000Z', purpose: 'Graduation Plan' }), undefined);
  assert.deepEqual(service.BLOCKING_STATUSES, ['Booked']);
});

test('Appointment schema enforces purpose, status, and matching UTC duration', async () => {
  const doc = new Appointment({ student: studentProfileId, advisor: advisorId, startAt: '2027-01-11T07:00:00.000Z',
    endAt: '2027-01-11T07:30:00.000Z', durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Other',
    status: 'Booked', policySnapshot: { version: 1, minimumBookingNoticeMinutes: 0 } });
  await doc.validate();
  doc.purpose = 'Unrecognized';
  await assert.rejects(doc.validate(), error => error.errors.purpose?.kind === 'enum');
  doc.purpose = 'Other';
  doc.status = 'Pending';
  await assert.rejects(doc.validate(), error => error.errors.status?.kind === 'enum');
});

test('only an advising student with an assigned advisor can load their advisor slots', async t => {
  const api = await endpoint(t);
  const fromAt = '2027-01-11T00:00:00.000Z';
  const toAt = '2027-01-12T00:00:00.000Z';
  const response = await api.request(`/api/appointments/my-advisor/slots?fromAt=${fromAt}&toAt=${toAt}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.advisor.id, advisorId);
  assert.ok(response.body.slots.length > 0);
  assert.equal(String(api.availabilityFilter.advisor), advisorId);
  assert.equal(String(api.bookingFilter.advisor), advisorId);
});

test('normal students, missing profiles, and missing assignments cannot browse appointment slots', async t => {
  for (const options of [{ studentType: 'Normal' }, { profile: false }, { assigned: null }]) {
    const api = await endpoint(t, options);
    const response = await api.request('/api/appointments/my-advisor/slots?fromAt=2027-01-11T00:00:00.000Z&toAt=2027-01-12T00:00:00.000Z');
    assert.equal(response.status, options.profile === false || options.studentType === 'Normal' ? 403 : 409);
  }
});

test('appointment routes require an authenticated Student role', async t => {
  const coordinator = await endpoint(t, { role: 'Coordinator' });
  assert.equal((await coordinator.request('/api/appointments/my-advisor/slots?fromAt=2027-01-11T00:00:00.000Z&toAt=2027-01-12T00:00:00.000Z')).status, 403);
  const signedOut = await endpoint(t, { loggedIn: false });
  assert.equal((await signedOut.request('/api/appointments/my-advisor/slots?fromAt=2027-01-11T00:00:00.000Z&toAt=2027-01-12T00:00:00.000Z')).status, 401);
});

test('booking payload cannot override server-derived fields', async t => {
  const api = await endpoint(t);
  const response = await api.request('/api/appointments', { method: 'POST', body: {
    startAt: '2027-01-11T07:00:00.000Z', purpose: 'Schedule Review', advisor: '333333333333333333333333', durationMinutes: 999
  } });
  assert.equal(response.status, 400);
  assert.match(response.body.message, /unsupported fields/);
});

test('booking derives student, advisor, duration, end, timezone, status, and policy snapshot on the server', async t => {
  const api = await endpoint(t);
  const response = await api.request('/api/appointments', { method: 'POST', body: { startAt: '2027-01-11T07:00:00.000Z', purpose: 'Schedule Review' } });
  assert.equal(response.status, 201);
  assert.equal(response.body.appointment.student, studentProfileId);
  assert.equal(response.body.appointment.advisor, advisorId);
  assert.equal(response.body.appointment.startAt, '2027-01-11T07:00:00.000Z');
  assert.equal(response.body.appointment.endAt, '2027-01-11T07:30:00.000Z');
  assert.equal(response.body.appointment.durationMinutes, 30);
  assert.equal(response.body.appointment.timeZoneAtBooking, 'Africa/Cairo');
  assert.equal(response.body.appointment.status, 'Booked');
  assert.deepEqual(response.body.appointment.policySnapshot, { version: 1, minimumBookingNoticeMinutes: 30 });
  assert.equal(api.saved.policySnapshot.minimumBookingNoticeMinutes, 30);
});

test('booking endpoint refuses a slot inside the fixed 30-minute notice', async t => {
  t.mock.method(Temporal.Now, 'instant', () => Temporal.Instant.from('2027-01-11T06:30:00.001Z'));
  const api = await endpoint(t);
  const response = await api.request('/api/appointments', { method: 'POST', body: {
    startAt: '2027-01-11T07:00:00.000Z', purpose: 'Schedule Review'
  } });
  assert.equal(response.status, 409);
  assert.match(response.body.message, /30 minutes/);
  assert.equal(api.saved, null);
});

test('the former policy endpoint is unavailable to Coordinators and Administrators', async t => {
  for (const role of ['Coordinator', 'Administrator']) {
    await t.test(role, async context => {
      const api = await endpoint(context, { role });
      const path = '/api/appointment-policies/current';
      assert.equal((await api.request(path)).status, 404);
      assert.equal((await api.request(path, { method: 'PUT', body: {} })).status, 404);
    });
  }
});

test('the retired consultation follow-up endpoints are unavailable to Advisors and Students', async t => {
  const path = '/api/consultations/333333333333333333333333/actions';
  for (const role of ['Advisor', 'Student']) {
    await t.test(role, async context => {
      const api = await endpoint(context, { role });
      assert.equal((await api.request('/api/consultations')).status, 404);
      assert.equal((await api.request(path)).status, 404);
      assert.equal((await api.request(path, { method: 'POST', body: {} })).status, 404);
      assert.equal((await api.request(`${path}/444444444444444444444444`, { method: 'PATCH', body: {} })).status, 404);
      assert.equal((await api.request('/api/consultations/overview')).status, 403);
      assert.equal((await api.request(role === 'Advisor' ? '/api/appointments/advisor' : '/api/appointments/history')).status, 200);
    });
  }
});

test('only Administrators can load appointment statistics', async t => {
  await t.test('Coordinator', async context => {
    const api = await endpoint(context, { role: 'Coordinator' });
    assert.equal((await api.request('/api/consultations/overview')).status, 403);
  });
  await t.test('Administrator', async context => {
    const api = await endpoint(context, { role: 'Administrator' });
    context.mock.method(AdvisorAvailability, 'find', () => ({ select() { return this; }, lean: async () => [] }));
    context.mock.method(User, 'find', () => ({ select() { return this; }, sort() { return this; }, lean: async () => [] }));
    const response = await api.request('/api/consultations/overview');
    assert.equal(response.status, 200);
    assert.equal(response.body.totals.bookings, 0);
  });
});

test('GET my appointments derives the profile from the authenticated user and scopes the query', async t => {
  const record = {
    _id: '333333333333333333333333', advisor: { _id: advisorId, fullName: 'Assigned Advisor' },
    startAt: new Date('2027-01-11T07:00:00.000Z'), endAt: new Date('2027-01-11T07:30:00.000Z'),
    durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Other', status: 'Booked'
  };
  const api = await endpoint(t, { bookings: [record] });
  const response = await api.request('/api/appointments/mine');
  assert.equal(response.status, 200);
  assert.deepEqual(api.bookingFilter, { student: studentProfileId });
  assert.equal(response.body.appointments[0].advisor.name, 'Assigned Advisor');
  assert.equal(response.body.appointments[0].status, 'Booked');
});

test('cancellation returns not found for a non-owned appointment and cannot accept forged fields', async t => {
  const api = await endpoint(t);
  const missing = await api.request('/api/appointments/333333333333333333333333/cancel', { method: 'POST', body: {} });
  assert.equal(missing.status, 404);
  assert.deepEqual(api.ownedAppointmentFilter, { _id: '333333333333333333333333', student: studentProfileId });
  const forged = await api.request('/api/appointments/333333333333333333333333/cancel', {
    method: 'POST', body: { status: 'Cancelled', student: '444444444444444444444444' }
  });
  assert.equal(forged.status, 400);
  assert.equal(api.appointmentWrites.length, 0);
});
