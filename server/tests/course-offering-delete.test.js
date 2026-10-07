const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const createApp = require('../app');

const ids = { offering: '111111111111111111111111', course: '222222222222222222222222', term: '333333333333333333333333', user: '444444444444444444444444' };
const json = value => JSON.parse(JSON.stringify(value));
function fixture() {
  return new CourseOffering({ _id: ids.offering, course: ids.course, term: ids.term, section: '1', __v: 0,
    isPublished: false, instructors: [ids.user], eligibleGroups: [{ major: 'MET', semester: 3 }],
    slots: ['Lecture', 'Tutorial', 'Lab'].map((type, i) => ({ slotId: type.toLowerCase(), type, groupNumber: 1,
      maxCapacity: 30, assignedCount: 0,
      meetings: [{ day: ['Saturday', 'Sunday', 'Monday'][i], startTime: '08:00', endTime: '10:00', room: String(i) }]
    })) });
}

async function endpoint(t, settings = {}) {
  const state = { stored: (settings.offering || fixture()).toObject(), saves: 0, deletes: 0, locks: 0, ends: 0, queries: [] };
  const session = { async withTransaction(work) {
    if (settings.transactionError) throw settings.transactionError;
    if (settings.retry) {
      try { await work(); } catch (e) { if (!e.retryTransaction) throw e; }
      state.stored.slots[0].assignedCount = 1;
    }
    return work();
  }, async endSession() { state.ends++; } };
  const query = value => ({ session: async s => { assert.equal(s, session); value?.$session?.(s); return value; } });
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => settings.loggedIn === false ? null : { user: ids.user, authVersion: 0 });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ _id: ids.user,
    role: settings.role || 'Administrator', accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true,
    email: settings.role === 'Student' ? 's@student.guc.edu.eg' : 'staff@guc.edu.eg' }) }));
  t.mock.method(CourseOffering, 'findById', () => query(settings.missing || !state.stored ? null : new CourseOffering(state.stored)));
  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session); assert.equal(String(filter._id), ids.term);
    assert.equal(update.$inc.schedulingRevision, 1); state.locks++;
    return { matchedCount: settings.missingTerm ? 0 : 1 };
  });
  for (const [model, label] of [[Schedule, 'schedule'], [ScheduleTemplate, 'template']]) {
    t.mock.method(model, 'exists', filter => {
      state.queries.push({ label, filter });
      return query(settings[label] ? { _id: ids.user } : null);
    });
  }
  t.mock.method(CourseOffering.prototype, 'save', async function(options) {
    assert.equal(options.session, session);
    if (settings.retry) throw Object.assign(new Error('Retry'), { retryTransaction: true });
    if (settings.saveError) throw settings.saveError;
    await this.validate(); this.__v = (this.__v || 0) + 1;
    state.stored = this.toObject(); state.saves++; return this;
  });
  t.mock.method(CourseOffering, 'deleteOne', async (filter, options) => {
    assert.equal(options.session, session); assert.equal(String(filter._id), ids.offering);
    assert.deepEqual(filter.__v, state.stored.__v === undefined ? { $exists: false } : state.stored.__v);
    if (settings.retry) throw Object.assign(new Error('Retry'), { retryTransaction: true });
    if (settings.noDelete) return { deletedCount: 0 };
    state.stored = null; state.deletes++; return { deletedCount: 1 };
  });
  t.mock.method(CourseOffering.prototype, 'populate', async function() {
    assert.equal(this.$session(), null, 'Response population must not reuse the ended session'); return this;
  });
  const app = createApp({ secret: 'offering-delete-tests-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, async remove(body = { expectedVersion: 0 }, slotId, id = ids.offering, headers = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/course-offerings/${id}${slotId === undefined ? '' : '/slots/' + slotId}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64), ...headers },
      ...(body === null ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: await response.json() };
  } };
}

test('deletes an unused offering in a transaction without touching catalogue records', async t => {
  const api = await endpoint(t); const r = await api.remove();
  assert.equal(r.status, 200, r.body.message); assert.equal(api.state.stored, null);
  assert.equal(api.state.deletes, 1); assert.equal(api.state.saves, 0);
  assert.equal(api.state.locks, 1); assert.equal(api.state.ends, 1);
  assert.deepEqual(api.state.queries.map(q => q.label), ['schedule', 'template']);
  for (const q of api.state.queries) assert.equal(String(q.filter['courses.offering']), ids.offering);
});

test('deletes one group with all its meetings, preserving other groups and metadata', async t => {
  const offering = fixture(); offering.slots[0].meetings.push({ day: 'Thursday', startTime: '08:00', endTime: '10:00', room: 'A' });
  offering.slots[1].assignedCount = 5; offering.isPublished = true;
  const api = await endpoint(t, { offering }); const before = json(api.state.stored);
  const r = await api.remove({ expectedVersion: 0 }, 'lecture');
  assert.equal(r.status, 200, r.body.message); assert.equal(r.body.offering.slots.length, 2);
  assert.equal(r.body.offering.__v, 1); assert.equal(r.body.offering.isPublished, true);
  assert.deepEqual(json(api.state.stored.slots), before.slots.slice(1));
  assert.deepEqual(json(api.state.stored.eligibleGroups), before.eligibleGroups);
  assert.equal(api.state.deletes, 0); assert.equal(api.state.saves, 1);
  for (const q of api.state.queries) {
    const entry = q.filter.courses.$elemMatch;
    assert.equal(String(entry.offering), ids.offering);
    assert.deepEqual(entry.$or, [{ lectureSlotId: 'lecture' }, { tutorialSlotId: 'lecture' }, { labSlotId: 'lecture' }]);
  }
});

test('last unused group can be deleted without deleting its offering', async t => {
  const offering = fixture(); offering.slots = [offering.slots[0]];
  const api = await endpoint(t, { offering }); const r = await api.remove({ expectedVersion: 0 }, 'lecture');
  assert.equal(r.status, 200); assert.equal(r.body.offering.slots.length, 0); assert.equal(api.state.deletes, 0);
});

for (const slot of [undefined, 'lecture']) {
  const label = slot ? 'slot' : 'offering';
  test(`${label} with assigned students cannot be deleted`, async t => {
    const offering = fixture(); offering.slots[0].assignedCount = 1;
    const api = await endpoint(t, { offering }); const before = json(api.state.stored);
    const r = await api.remove({ expectedVersion: 0 }, slot);
    assert.equal(r.status, 409); assert.match(r.body.message, /assigned students/);
    assert.deepEqual(json(api.state.stored), before); assert.equal(api.state.deletes + api.state.saves, 0);
  });
  for (const reference of ['schedule', 'template']) {
    test(`${label} referenced by ${reference} is blocked even when its assigned count is zero`, async t => {
      const api = await endpoint(t, { [reference]: true }); const r = await api.remove({ expectedVersion: 0 }, slot);
      assert.equal(r.status, 409); assert.match(r.body.message, /referenced/); assert.equal(api.state.deletes + api.state.saves, 0);
    });
  }
  test(`stale ${label} delete is rejected`, async t => {
    const offering = fixture(); offering.__v = 2;
    const api = await endpoint(t, { offering }); const r = await api.remove({ expectedVersion: 1 }, slot);
    assert.equal(r.status, 409); assert.match(r.body.message, /changed/); assert.equal(api.state.deletes + api.state.saves, 0);
  });
  test(`${label} deletion retry rechecks a concurrent assignment`, async t => {
    const api = await endpoint(t, { retry: true }); const r = await api.remove({ expectedVersion: 0 }, slot);
    assert.equal(r.status, 409); assert.match(r.body.message, /assigned students/); assert.equal(api.state.deletes + api.state.saves, 0);
  });
}

for (const body of [null, {}, { expectedVersion: -1 }, { expectedVersion: 0.5 }, { expectedVersion: '0' }, { expectedVersion: 0, assignedCount: 0 }]) {
  test(`invalid deletion body ${JSON.stringify(body)} is rejected`, async t => {
    const api = await endpoint(t); const r = await api.remove(body);
    assert.equal(r.status, 400); assert.equal(api.state.deletes + api.state.saves, 0);
  });
}
test('missing offering returns 404', async t => {
  const api = await endpoint(t, { missing: true }); assert.equal((await api.remove()).status, 404);
});
test('unknown group returns 404', async t => {
  const api = await endpoint(t); assert.equal((await api.remove({ expectedVersion: 0 }, 'unknown')).status, 404);
});
test('malformed offering ID returns 400', async t => {
  const api = await endpoint(t); assert.equal((await api.remove({ expectedVersion: 0 }, undefined, 'bad')).status, 400);
});
test('missing academic term returns 404', async t => {
  const api = await endpoint(t, { missingTerm: true }); assert.equal((await api.remove()).status, 404);
});
test('a version-guarded delete that no longer matches returns 409', async t => {
  const api = await endpoint(t, { noDelete: true }); assert.equal((await api.remove()).status, 409); assert.ok(api.state.stored);
});
test('legacy offering without a version can be deleted using expectedVersion zero', async t => {
  const offering = fixture(); offering.__v = undefined;
  const api = await endpoint(t, { offering }); assert.equal((await api.remove()).status, 200);
});
test('second whole-offering delete returns 404', async t => {
  const api = await endpoint(t); assert.equal((await api.remove()).status, 200); assert.equal((await api.remove()).status, 404);
});
test('unauthenticated deletion returns 401', async t => {
  const api = await endpoint(t, { loggedIn: false }); assert.equal((await api.remove()).status, 401); assert.equal(api.state.deletes, 0);
});
for (const role of ['Student', 'Advisor', 'Coordinator']) {
  test(`${role} cannot delete offerings`, async t => {
    const api = await endpoint(t, { role }); assert.equal((await api.remove()).status, 403); assert.equal(api.state.deletes, 0);
  });
}
test('origin protection applies to DELETE', async t => {
  const api = await endpoint(t); const r = await api.remove({ expectedVersion: 0 }, undefined, ids.offering, { 'X-Requested-With': '' });
  assert.equal(r.status, 403); assert.equal(api.state.deletes, 0);
});
test('unsupported MongoDB transactions return a useful 503', async t => {
  const api = await endpoint(t, { transactionError: Object.assign(new Error('Transaction numbers require a replica set'), { code: 20 }) });
  assert.equal((await api.remove()).status, 503); assert.equal(api.state.ends, 1);
});
test('optimistic save conflict during group deletion returns 409', async t => {
  const api = await endpoint(t, { saveError: Object.assign(new Error('Version conflict'), { name: 'VersionError' }) });
  assert.equal((await api.remove({ expectedVersion: 0 }, 'lecture')).status, 409); assert.equal(api.state.saves, 0);
});
