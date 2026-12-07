const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const ConsultationAction = require('../models/ConsultationAction');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const actions = require('../services/consultationActions');
const createApp = require('../app');

const ids = { advisor: '111111111111111111111111', student: '222222222222222222222222',
  profile: '333333333333333333333333', appointment: '444444444444444444444444',
  action: '555555555555555555555555', stranger: '666666666666666666666666' };
const actor = (role = 'Advisor', id = role === 'Advisor' ? ids.advisor : ids.student) => ({ _id: id, role });
const appointment = { _id: ids.appointment, advisor: ids.advisor, student: ids.profile, status: 'Completed',
  startAt: new Date('2026-12-07T08:00:00Z'), endAt: new Date('2026-12-07T08:30:00Z'), purpose: 'Schedule Review' };
const row = overrides => ({ _id: ids.action, appointment: ids.appointment, student: ids.profile, advisor: ids.advisor,
  owner: ids.student, ownerRole: 'Student', title: 'Confirm lab slots', description: 'Agree on alternatives.',
  dueDate: '2026-12-09', status: 'Pending', progressNote: '', version: 1, history: [], ...overrides });
const chain = value => ({ select() { return this; }, populate() { return this; }, sort() { return this; },
  skip() { return this; }, limit() { return this; }, lean: async () => value });

function fixtures(t, { status = 'Completed', action = row(), concurrent = false, normal = false } = {}) {
  const writes = { created: [], updated: [], appointmentFilters: [] };
  t.mock.method(StudentProfile, 'findOne', filter => chain(normal ? null :
    filter.user && String(filter.user) !== ids.student ? null : { _id: ids.profile, user: ids.student }));
  t.mock.method(Appointment, 'findOne', filter => {
    writes.appointmentFilters.push(filter);
    return { select(fields) {
      assert.equal(fields.includes('privateNotes'), false);
      return chain(String(filter._id) === ids.appointment &&
        (!filter.advisor || String(filter.advisor) === ids.advisor) &&
        (!filter.student || String(filter.student) === ids.profile) ? { ...appointment, status } : null);
    } };
  });
  t.mock.method(ConsultationAction, 'findOne', filter => chain(String(filter._id) === ids.action ? action : null));
  t.mock.method(ConsultationAction, 'create', async values => {
    writes.created.push(values); return { _id: ids.action, ...values };
  });
  t.mock.method(ConsultationAction, 'findOneAndUpdate', (filter, update, options) => {
    writes.updated.push({ filter, update, options });
    return chain(concurrent ? null : { ...action, ...update.$set, version: action.version + 1,
      history: [...action.history, update.$push.history] });
  });
  t.mock.method(ConsultationAction, 'find', filter => {
    assert.equal(String(filter.appointment), ids.appointment); return chain([action]);
  });
  return writes;
}

const body = { title: 'Confirm preferred lab slots', description: 'Bring alternatives.', ownerRole: 'Student', dueDate: '2026-12-09' };

test('REQ153 Advisor creates a linked item with server-derived Student ownership and due date', async t => {
  const writes = fixtures(t);
  const result = await actions.createAction(actor(), ids.appointment, body);
  assert.equal(writes.created[0].owner, ids.student);
  assert.equal(writes.created[0].student, ids.profile);
  assert.equal(writes.created[0].advisor, ids.advisor);
  assert.equal(writes.created[0].appointment, ids.appointment);
  assert.equal(result.status, 'Pending');
  assert.equal(result.dueDate, body.dueDate);
  assert.equal(result.canUpdate, false);
  assert.equal(result.history[0].event, 'Created');
  assert.equal(writes.appointmentFilters[0].advisor, ids.advisor);
});

test('REQ153 Advisor ownership resolves to the consultation Advisor', async t => {
  const writes = fixtures(t);
  const result = await actions.createAction(actor(), ids.appointment, { ...body, ownerRole: 'Advisor' });
  assert.equal(writes.created[0].owner, ids.advisor);
  assert.equal(result.canUpdate, true);
});

test('REQ153 unauthorized roles and another Advisor cannot create actions', async t => {
  const writes = fixtures(t);
  for (const role of ['Student', 'Coordinator', 'Administrator']) {
    await assert.rejects(actions.createAction(actor(role), ids.appointment, body), error => error.status === 403);
  }
  await assert.rejects(actions.createAction(actor('Advisor', ids.stranger), ids.appointment, body), error => error.status === 404);
  assert.equal(writes.created.length, 0);
});

test('REQ153 Booked, cancelled, rescheduled and no-show appointments cannot create agreed follow-ups', async t => {
  for (const status of ['Booked', 'Cancelled', 'Rescheduled', 'NoShow']) {
    const writes = fixtures(t, { status });
    await assert.rejects(actions.createAction(actor(), ids.appointment, body), error => error.status === 409);
    assert.equal(writes.created.length, 0);
  }
});

test('REQ153 rejects malformed dates, blank text and forged owners or consultation IDs', async t => {
  const writes = fixtures(t);
  for (const invalid of [
    { ...body, dueDate: '2026-02-30' }, { ...body, dueDate: 'tomorrow' }, { ...body, title: '   ' },
    { ...body, title: 'x'.repeat(201) }, { ...body, ownerRole: 'Coordinator' },
    { ...body, owner: ids.stranger }, { ...body, appointment: ids.stranger }
  ]) await assert.rejects(actions.createAction(actor(), ids.appointment, invalid), error => error.status === 400);
  assert.equal(writes.created.length, 0);
  assert.doesNotThrow(() => actions.validateDate('2028-02-29'));
});

test('REQ154 students see their own actions with safe fields and update permissions', async t => {
  fixtures(t, { action: row({ privateNotes: 'never expose', history: [{ actor: ids.advisor, actorRole: 'Advisor', event: 'Created', status: 'Pending', note: 'Agreed task', at: new Date() }] }) });
  const result = await actions.listActions(actor('Student'), ids.appointment);
  assert.equal(result.canCreate, false);
  assert.equal(result.actions[0].canUpdate, true);
  assert.equal(result.actions[0].canClose, false);
  assert.equal(JSON.stringify(result).includes('never expose'), false);
  assert.equal(result.actions[0].history[0].actor, undefined);
});

test('REQ154 normal students and unrelated students cannot read consultation action items', async t => {
  fixtures(t, { normal: true });
  await assert.rejects(actions.listActions(actor('Student'), ids.appointment), error => error.status === 403);
  fixtures(t);
  await assert.rejects(actions.listActions(actor('Student', ids.stranger), ids.appointment), error => error.status === 403);
  await assert.rejects(actions.listActions(actor('Student'), ids.stranger), error => error.status === 404);
});

test('REQ154 updating progress uses optimistic locking and appends rather than replaces history', async t => {
  const oldHistory = { actorRole: 'Advisor', event: 'Created', status: 'Pending', at: new Date() };
  const writes = fixtures(t, { action: row({ history: [oldHistory] }) });
  const result = await actions.updateAction(actor('Student'), ids.appointment, ids.action, {
    expectedVersion: 1, status: 'InProgress', progressNote: 'Contacted the lab coordinator.'
  });
  assert.equal(result.version, 2);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[1].note, 'Contacted the lab coordinator.');
  assert.equal(writes.updated[0].filter.version, 1);
  assert.equal(writes.updated[0].options.returnDocument, 'after');
  assert.equal(writes.updated[0].update.$set.history, undefined);
});

test('REQ154 student cannot update an Advisor-owned item or close a completed item', async t => {
  fixtures(t, { action: row({ owner: ids.advisor, ownerRole: 'Advisor' }) });
  await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, {
    expectedVersion: 1, status: 'Completed'
  }), error => error.status === 403);
  fixtures(t, { action: row({ status: 'Completed' }) });
  await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, {
    expectedVersion: 1, status: 'Closed'
  }), error => error.status === 403);
});

test('REQ153 Advisor reviews and closes completed items without overwriting the owner progress note', async t => {
  const writes = fixtures(t, { action: row({ status: 'Completed', progressNote: 'Student finished the task.' }) });
  const result = await actions.updateAction(actor(), ids.appointment, ids.action, { expectedVersion: 1, status: 'Closed' });
  assert.equal(result.status, 'Closed');
  assert.equal(result.progressNote, 'Student finished the task.');
  assert.equal(result.canUpdate, false);
  assert.equal(writes.updated[0].update.$set.closedBy, ids.advisor);
  assert.ok(writes.updated[0].update.$set.closedAt instanceof Date);
});

test('REQ153 Advisor cannot close unfinished items or overwrite Student progress', async t => {
  fixtures(t);
  await assert.rejects(actions.updateAction(actor(), ids.appointment, ids.action, { expectedVersion: 1, status: 'Closed' }), error => error.status === 409);
  await assert.rejects(actions.updateAction(actor(), ids.appointment, ids.action, { expectedVersion: 1, status: 'InProgress' }), error => error.status === 403);
});

test('REQ154 closed items and stale concurrent updates preserve progress', async t => {
  fixtures(t, { action: row({ status: 'Closed' }) });
  await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, { expectedVersion: 1, status: 'Pending' }), error => error.status === 409);
  fixtures(t, { action: row({ version: 2 }) });
  await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, { expectedVersion: 1, status: 'Completed' }), error => error.status === 409);
  fixtures(t, { concurrent: true });
  await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, { expectedVersion: 1, status: 'Completed' }), error => error.status === 409);
});

test('REQ154 update payload cannot change owner, date, consultation or history', async t => {
  fixtures(t);
  for (const field of ['owner', 'dueDate', 'appointment', 'history', 'advisor']) {
    await assert.rejects(actions.updateAction(actor('Student'), ids.appointment, ids.action, {
      expectedVersion: 1, status: 'Completed', [field]: 'forged'
    }), error => error.status === 400);
  }
});

test('REQ153–154 overdue uses the Cairo calendar day and excludes completed items', () => {
  const now = new Date('2026-12-08T22:01:00Z');
  assert.equal(actions.serializeAction(row({ dueDate: '2026-12-08' }), actor('Student'), now).overdue, true);
  assert.equal(actions.serializeAction(row({ dueDate: '2026-12-09' }), actor('Student'), now).overdue, false);
  assert.equal(actions.serializeAction(row({ dueDate: '2026-12-08', status: 'Completed' }), actor('Student'), now).overdue, false);
});

test('REQ153 action schema validates real calendar dates and terminal statuses', async () => {
  const doc = new ConsultationAction({ ...row(), history: [{ actor: ids.advisor, actorRole: 'Advisor', event: 'Created', status: 'Pending' }] });
  await doc.validate();
  doc.dueDate = '2026-02-30';
  await assert.rejects(doc.validate());
  doc.dueDate = '2026-12-09'; doc.status = 'Approved';
  await assert.rejects(doc.validate());
});

async function endpoint(t, role = 'Student', loggedIn = true) {
  fixtures(t);
  const identity = actor(role);
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: identity._id, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({ ...identity, email: role === 'Student' ? 'test@student.guc.edu.eg' : 'test@guc.edu.eg',
    accountStatus: 'Active', inAdvisingSystem: true, authVersion: 0 }) }));
  const server = createApp({ secret: 'consultation-test-secret-at-least-32-characters', rateLimit: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return async (path, method = 'GET', body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method,
      headers: { Cookie: `guc_session=${'a'.repeat(64)}`, 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal' },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
}

test('REQ153–155 routes require authentication and keep staff out of participant and private appointment APIs', async t => {
  const signedOut = await endpoint(t, 'Student', false);
  assert.equal((await signedOut(`/consultations/${ids.appointment}/actions`)).status, 401);
  for (const role of ['Coordinator', 'Administrator']) {
    const request = await endpoint(t, role);
    assert.equal((await request(`/consultations/${ids.appointment}/actions`)).status, 403);
    assert.equal((await request('/consultations')).status, 403);
    assert.equal((await request(`/appointments/${ids.appointment}/preparation`)).status, 403);
  }
  for (const role of ['Student', 'Advisor']) {
    const request = await endpoint(t, role);
    assert.equal((await request('/consultations/overview')).status, 403);
  }
});

test('REQ153–154 endpoints reject Student creation and support authorized versioned updates', async t => {
  const request = await endpoint(t);
  assert.equal((await request(`/consultations/${ids.appointment}/actions`, 'POST', body)).status, 403);
  const result = await request(`/consultations/${ids.appointment}/actions/${ids.action}`, 'PATCH', {
    expectedVersion: 1, status: 'Completed', progressNote: 'Done'
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.action.status, 'Completed');
});
