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
  timeZone: 'Africa/Cairo',
  appointmentDurationMinutes: 30,
  weeklyWindows: [
    { weekday: 1, startTime: '09:00', endTime: '12:00' },
    { weekday: 3, startTime: '13:00', endTime: '16:00' }
  ],
  blockedPeriods: [{ startAt: '2027-01-11T08:00:00.000Z', endAt: '2027-01-11T10:00:00.000Z' }]
};

async function endpoint(t, { role = 'Advisor', loggedIn = true, record = null } = {}) {
  let current = record;
  let capturedFilter;
  let capturedUpdate;
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: work => work({}), endSession: async () => {} }));
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: advisorId, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: advisorId, email: role === 'Student' ? 'student@student.guc.edu.eg' : 'advisor@guc.edu.eg',
    role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true
  }) }));
  t.mock.method(AdvisorAvailability, 'findOne', filter => {
    assert.equal(String(filter.advisor), advisorId);
    return { lean: async () => current };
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
  t.mock.method(Appointment, 'exists', () => ({ session: async () => null }));

  const app = createApp({ secret: 'advisor-availability-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    get current() { return current; },
    get capturedFilter() { return capturedFilter; },
    get capturedUpdate() { return capturedUpdate; },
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

test('timezone validation accepts IANA zones and rejects unknown names', () => {
  const { isValidTimeZone } = require('../services/advisorAvailability');
  assert.equal(isValidTimeZone('Africa/Cairo'), true);
  assert.equal(isValidTimeZone('US/Eastern'), true, 'supported IANA aliases remain valid');
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
  assert.equal(isValidTimeZone('+05:00'), false);
  assert.equal(isValidTimeZone('-04:00'), false);
});

test('canonical UTC ISO timestamps are accepted and noncanonical forms rejected', () => {
  const { isCanonicalUtcIso } = require('../services/advisorAvailability');
  assert.equal(isCanonicalUtcIso('2027-01-11T08:00:00.000Z'), true);
  assert.equal(isCanonicalUtcIso('2027-01-11T08:00:00Z'), false);
  assert.equal(isCanonicalUtcIso('2027-01-11T08:00:00.00Z'), false);
  assert.equal(isCanonicalUtcIso('2027-02-30T08:00:00.000Z'), false);
  assert.equal(isCanonicalUtcIso('Jan 11 2027 08:00:00 GMT Z'), false);
  assert.equal(isCanonicalUtcIso('2027-01-11T08:00:00.000+00:00'), false);
});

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

test('availability validation accepts local weekly windows and UTC blocked instants', () => {
  const { validateAvailability } = require('../services/advisorAvailability');
  assert.equal(validateAvailability(base), null);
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
  assert.match(validateAvailability({ ...base, blockedPeriods: [{ startAt: '2027-01-11', endAt: '2027-01-12' }] }), /canonical UTC ISO/);
  assert.match(validateAvailability({ ...base, blockedPeriods: [{ startAt: '2027-01-11T08:00:00.000Z', endAt: '2027-01-11T08:00:00.000Z' }] }), /endAt after/);
  assert.equal(validateAvailability({ ...base, blockedPeriods: [{ startAt: '2027-01-11T08:00:00.000Z', endAt: '2027-01-11T09:00:00.000Z' }] }), null);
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
  assert.equal(saved.body.availability.weeklyWindows[0].startTime, '09:00');
  assert.equal(saved.body.availability.blockedPeriods[0].startAt, '2027-01-11T08:00:00.000Z');
});

test('Advisor updates require matching version and keep times and block instants unchanged', async t => {
  const existing = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: advisorId, version: 2, ...base,
    weeklyWindows: base.weeklyWindows, blockedPeriods: base.blockedPeriods.map(period => ({ ...period, _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', startAt: new Date(period.startAt), endAt: new Date(period.endAt) })) };
  const api = await endpoint(t, { record: existing });
  const stale = await api.request('PUT', { ...base, expectedVersion: 1 });
  assert.equal(stale.status, 409);
  const saved = await api.request('PUT', { ...base, expectedVersion: 2, timeZone: 'Europe/Berlin' });
  assert.equal(saved.status, 200);
  assert.deepEqual(api.capturedFilter, { advisor: advisorId, version: 2 });
  assert.equal(api.capturedUpdate.$set.timeZone, 'Europe/Berlin');
  assert.equal(api.capturedUpdate.$inc.bookingRevision, 1);
  assert.equal(api.capturedUpdate.$set.blockedPeriods[0].startAt.toISOString(), '2027-01-11T08:00:00.000Z');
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
