const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const createApp = require('../app');

const actorId = '222222222222222222222222';
const policyBody = {
  expectedVersion: 0,
  bookingNotice: { minimumLeadTimeMinutes: 120 },
  cancellationNotice: { minimumLeadTimeMinutes: 60 },
  reminders: [{ leadTimeMinutes: 1440 }, { leadTimeMinutes: 60 }]
};

async function endpoint(t, { role = 'Coordinator', loggedIn = true } = {}) {
  let current = null;
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: actorId, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: actorId,
    email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
    role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true
  }) }));
  t.mock.method(AppointmentPolicy, 'findOne', () => ({ lean: async () => current }));
  t.mock.method(AppointmentPolicy, 'create', async ([input]) => {
    current = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', ...input, updatedAt: new Date('2026-12-05T12:00:00.000Z'),
      reminders: input.reminders.map((item, index) => ({ _id: `bbbbbbbbbbbbbbbbbbbbbbbb${index}`.slice(0, 24), ...item })) };
    return [current];
  });
  t.mock.method(AppointmentPolicy, 'findOneAndUpdate', async (filter, update) => {
    if (!current || current.version !== filter.version) return null;
    current = { ...current, ...update.$set, version: current.version + update.$inc.version,
      updatedAt: new Date('2026-12-05T12:00:00.000Z') };
    return current;
  });

  const app = createApp({ secret: 'appointment-policy-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    async request(method = 'GET', body, cookie = true) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/appointment-policies/current`, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal',
          ...(cookie ? { Cookie: 'guc_session=' + 'a'.repeat(64) } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('appointment policy validation accepts configured minutes and rejects malformed values', () => {
  const { validatePolicy } = require('../services/appointmentPolicy');
  assert.equal(validatePolicy(policyBody), null);
  assert.match(validatePolicy({ ...policyBody, bookingNotice: { minimumLeadTimeMinutes: -1 } }), /non-negative whole number/);
  assert.match(validatePolicy({ ...policyBody, reminders: [{ leadTimeMinutes: 1.5 }] }), /non-negative whole number/);
  assert.match(validatePolicy({ ...policyBody, extra: true }), /unsupported field/);
});

test('AppointmentPolicy Mongoose validation works without a database connection', async () => {
  const uniqueScopeIndexes = AppointmentPolicy.schema.indexes().filter(([keys, options]) => keys.scope === 1 && options.unique);
  assert.equal(uniqueScopeIndexes.length, 1, 'scope must have exactly one unique index');
  const doc = new AppointmentPolicy({ scope: 'global', ...policyBody, version: 1, updatedBy: actorId });
  await doc.validate();
  doc.bookingNotice.minimumLeadTimeMinutes = -1;
  await assert.rejects(doc.validate(), error => Boolean(error.errors['bookingNotice.minimumLeadTimeMinutes']));
});

test('Coordinator can read and configure the global policy using authenticated identity', async t => {
  const api = await endpoint(t);
  assert.deepEqual((await api.request()).body, { policy: null });
  const saved = await api.request('PUT', policyBody);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.policy.version, 1);
  assert.equal(saved.body.policy.bookingNotice.minimumLeadTimeMinutes, 120);
  assert.equal(saved.body.policy.updatedBy, actorId);
  assert.equal(saved.body.policy.reminders.length, 2);
});

test('Administrator can configure policy; other roles and anonymous callers are denied', async t => {
  await t.test('Administrator can configure', async t => {
    const api = await endpoint(t, { role: 'Administrator' });
    assert.equal((await api.request('PUT', policyBody)).status, 200);
  });
  await t.test('Advisor is denied', async t => {
    const api = await endpoint(t, { role: 'Advisor' });
    assert.equal((await api.request()).status, 403);
  });
  await t.test('Student is denied', async t => {
    const api = await endpoint(t, { role: 'Student' });
    assert.equal((await api.request('PUT', policyBody)).status, 403);
  });
  await t.test('anonymous caller is denied', async t => {
    const api = await endpoint(t, { loggedIn: false });
    assert.equal((await api.request()).status, 401);
  });
});

test('invalid policy requests are rejected without saving', async t => {
  const api = await endpoint(t);
  const invalid = await api.request('PUT', { ...policyBody, expectedVersion: 0, cancellationNotice: { minimumLeadTimeMinutes: -2 } });
  assert.equal(invalid.status, 400);
  assert.match(invalid.body.message, /non-negative whole number/);
});
