const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Appointment = require('../models/Appointment');
const createApp = require('../app');

const advisorId = '222222222222222222222222';
const base = {
  expectedVersion: 0,
  appointmentDurationMinutes: 30,
  weeklyWindows: [
    { weekday: 1, startTime: '09:00', endTime: '12:00' },
    { weekday: 3, startTime: '13:00', endTime: '16:00' }
  ],
  blockedPeriods: [{ startDate: '2027-01-11', endDate: '2027-01-12' }]
};

async function endpoint(t, { role = 'Advisor', loggedIn = true, record = null, bookingConflict = false } = {}) {
  let current = record;
  let capturedFilter;
  let capturedUpdate;
  let bookingFilter;
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: work => work({}), endSession: async () => {} }));
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: advisorId, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: advisorId, email: role === 'Student' ? 'student@student.guc.edu.eg' : 'advisor@guc.edu.eg',
    role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true
  }) }));
  t.mock.method(AdvisorAvailability, 'findOne', filter => {
    assert.equal(String(filter.advisor), advisorId);
    return { session() { return this; }, lean: async () => current };
  });
  t.mock.method(AdvisorAvailability, 'create', async ([data]) => {
    current = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', ...data,
      blockedPeriods: data.blockedPeriods.map(period => ({ _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', ...period })),
      updatedAt: new Date('2026-12-05T12:00:00.000Z') };
    return [current];
  });
  t.mock.method(AdvisorAvailability, 'findOneAndUpdate', async (filter, update) => {
    capturedFilter = filter;
    capturedUpdate = update;
    if (!current || current.version !== filter.version) return null;
    current = { ...current, ...update.$set, version: current.version + update.$inc.version,
      updatedAt: new Date('2026-12-05T12:00:00.000Z') };
    return current;
  });
  t.mock.method(AdvisorAvailability, 'exists', filter => ({ session: async () => current && String(current.advisor) === String(filter.advisor) }));
  t.mock.method(Appointment, 'exists', filter => {
    bookingFilter = filter;
    return { session: async () => bookingConflict ? { _id: 'cccccccccccccccccccccccc' } : null };
  });

  const app = createApp({ secret: 'advisor-availability-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    get current() { return current; },
    get capturedFilter() { return capturedFilter; },
    get capturedUpdate() { return capturedUpdate; },
    get bookingFilter() { return bookingFilter; },
    async request(method = 'GET', body, cookie = true) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/advisor-availability/me`, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', ...(cookie ? { Cookie: 'guc_session=' + 'a'.repeat(64) } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('Mongoose schema validation runs without a database connection', async () => {
  const doc = new AdvisorAvailability({
    advisor: advisorId,
    timeZone: 'Africa/Cairo',
    appointmentDurationMinutes: 30,
    weeklyWindows: [{ weekday: 8, startTime: '09:00', endTime: '10:00' }],
    blockedPeriods: []
  });
  await assert.rejects(doc.validate(), error => error.errors['weeklyWindows.0.weekday']?.kind === 'max');
});

test('availability accepts weekly times and inclusive date-only blocks', () => {
  const { validateAvailability } = require('../services/advisorAvailability');
  assert.equal(validateAvailability(base), null);
  assert.equal(validateAvailability({ ...base, blockedPeriods: [{ startDate: '2027-04-30', endDate: '2027-04-30' }] }), null);
  assert.match(validateAvailability({ ...base, timeZone: 'Europe/Berlin' }), /unsupported field/);
});

test('availability validation rejects invalid times, overlap, duration, and blocked ranges', () => {
  const { validateAvailability } = require('../services/advisorAvailability');
  assert.match(validateAvailability({ ...base, weeklyWindows: [{ weekday: 8, startTime: '09:00', endTime: '10:00' }] }), /weekday/);
  assert.match(validateAvailability({ ...base, weeklyWindows: [{ weekday: 1, startTime: '9:00', endTime: '10:00' }] }), /HH:mm/);
  assert.match(validateAvailability({ ...base, weeklyWindows: [
    { weekday: 1, startTime: '09:00', endTime: '11:00' }, { weekday: 1, startTime: '10:00', endTime: '12:00' }
  ] }), /overlaps/);
  assert.match(validateAvailability({ ...base, appointmentDurationMinutes: 0 }), /positive whole number/);
  assert.match(validateAvailability({ ...base, weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '09:15' }] }), /shorter than/);
  assert.match(validateAvailability({ ...base, blockedPeriods: [{ startDate: '2027-01-11T08:00:00Z', endDate: '2027-01-12' }] }), /valid dates/);
  assert.match(validateAvailability({ ...base, blockedPeriods: [{ startDate: '2027-02-30', endDate: '2027-03-02' }] }), /valid dates/);
  assert.match(validateAvailability({ ...base, blockedPeriods: [{ startDate: '2027-01-12', endDate: '2027-01-11' }] }), /last date/);
});

test('Advisor can read own availability and first save uses authenticated identity', async t => {
  const api = await endpoint(t);
  const empty = await api.request();
  assert.equal(empty.status, 200);
  assert.equal(empty.body.availability, null);

  const saved = await api.request('PUT', base);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.availability.version, 1);
  assert.equal(String(api.current.advisor), advisorId);
  assert.equal(api.current.timeZone, 'Africa/Cairo');
  assert.equal(saved.body.availability.weeklyWindows[0].startTime, '09:00');
  assert.deepEqual(saved.body.availability.blockedPeriods[0], {
    id: 'bbbbbbbbbbbbbbbbbbbbbbbb', startDate: '2027-01-11', endDate: '2027-01-12', partialDay: false
  });
  assert.equal(api.current.blockedPeriods[0].startAt.toISOString(), '2027-01-10T22:00:00.000Z');
  assert.equal(api.current.blockedPeriods[0].endAt.toISOString(), '2027-01-12T22:00:00.000Z');
});

test('an unchanged legacy partial-day block keeps its exact instants when availability is edited', async t => {
  const id = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const existing = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: advisorId, version: 2, timeZone: 'Europe/Berlin',
    appointmentDurationMinutes: 30, weeklyWindows: base.weeklyWindows,
    blockedPeriods: [{ _id: id, startAt: new Date('2027-01-11T08:00Z'), endAt: new Date('2027-01-11T10:00Z') }] };
  const api = await endpoint(t, { record: existing });
  const stale = await api.request('PUT', { ...base, expectedVersion: 1 });
  assert.equal(stale.status, 409);
  const read = await api.request();
  assert.equal(read.body.availability.timeZone, 'Africa/Cairo');
  assert.deepEqual(read.body.availability.blockedPeriods[0], {
    id, startDate: '2027-01-11', endDate: '2027-01-11', partialDay: true
  });
  const saved = await api.request('PUT', { ...base, expectedVersion: 2,
    blockedPeriods: [{ id, startDate: '2027-01-11', endDate: '2027-01-11' }] });
  assert.equal(saved.status, 200);
  assert.deepEqual(api.capturedFilter, { advisor: advisorId, version: 2 });
  assert.equal(api.capturedUpdate.$set.timeZone, 'Africa/Cairo');
  assert.equal(api.capturedUpdate.$inc.bookingRevision, 1);
  assert.equal(api.capturedUpdate.$set.blockedPeriods[0].startAt.toISOString(), '2027-01-11T08:00:00.000Z');
  assert.equal(api.capturedUpdate.$set.blockedPeriods[0].endAt.toISOString(), '2027-01-11T10:00:00.000Z');
});

test('a blocked Cairo DST date checks the correct full-day interval for existing bookings', async t => {
  const api = await endpoint(t, {
    record: { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: advisorId, version: 1, ...base, blockedPeriods: [] },
    bookingConflict: true
  });
  const saved = await api.request('PUT', { ...base, expectedVersion: 1,
    blockedPeriods: [{ startDate: '2027-04-30', endDate: '2027-04-30' }] });
  assert.equal(saved.status, 409);
  assert.match(saved.body.message, /overlaps a booked appointment/);
  assert.deepEqual(api.bookingFilter.$or, [{
    startAt: { $lt: new Date('2027-04-30T21:00:00.000Z') },
    endAt: { $gt: new Date('2027-04-29T22:00:00.000Z') }
  }]);
});

test('an authenticated Advisor can save availability and unauthenticated callers are denied', async t => {
  const api = await endpoint(t);
  assert.equal((await api.request('PUT', base)).status, 200);
  assert.equal((await api.request('GET', undefined, false)).status, 401);
});

test('the request cannot choose or spoof another availability owner', async t => {
  const api = await endpoint(t);
  const result = await api.request('PUT', { ...base, advisor: '333333333333333333333333' });
  assert.equal(result.status, 400);
  assert.equal(api.current, null);
});

test('non-Advisors are denied availability access', async t => {
  const api = await endpoint(t, { role: 'Coordinator' });
  assert.equal((await api.request()).status, 403);
  assert.equal((await api.request('PUT', base)).status, 403);
});
