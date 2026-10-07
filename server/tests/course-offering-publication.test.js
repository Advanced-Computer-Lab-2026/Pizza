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

const ids = {
  offering: '111111111111111111111111',
  course: '222222222222222222222222',
  term: '333333333333333333333333',
  user: '444444444444444444444444'
};

function fixture() {
  return new CourseOffering({
    _id: ids.offering,
    course: ids.course,
    term: ids.term,
    section: '1',
    __v: 0,
    isPublished: false,
    instructors: [ids.user],
    eligibleGroups: [{ major: 'MET', semester: 3 }],
    slots: [{
      slotId: 'lecture',
      type: 'Lecture',
      groupNumber: 1,
      maxCapacity: 30,
      assignedCount: 0,
      meetings: [{
        day: 'Saturday',
        startTime: '08:00',
        endTime: '10:00',
        room: '1'
      }]
    }]
  });
}

async function endpoint(t, settings = {}) {
  const state = {
    stored: (settings.offering || fixture()).toObject(),
    saves: 0,
    locks: 0,
    ends: 0,
    scheduleQueries: [],
    templateQueries: []
  };

  const session = {
    async withTransaction(work) {
      if (settings.transactionError) throw settings.transactionError;
      return work();
    },
    async endSession() {
      state.ends++;
    }
  };

  const query = value => ({
    session: async s => {
      assert.equal(s, session);
      value?.$session?.(s);
      return value;
    }
  });

  t.mock.method(mongoose, 'startSession', async () => session);

  t.mock.method(AuthSession, 'findOne', async () =>
    settings.loggedIn === false ? null : {
      user: ids.user,
      authVersion: 0
    }
  );

  t.mock.method(User, 'findById', () => ({
    select: async () => ({
      _id: ids.user,
      role: settings.role || 'Administrator',
      accountStatus: 'Active',
      authVersion: 0,
      inAdvisingSystem: true,
      email: settings.role === 'Student'
        ? 's@student.guc.edu.eg'
        : 'staff@guc.edu.eg'
    })
  }));

  t.mock.method(CourseOffering, 'findById', () =>
    query(settings.missing ? null : new CourseOffering(state.stored))
  );

  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(String(filter._id), ids.term);
    assert.equal(update.$inc.schedulingRevision, 1);
    state.locks++;
    return { matchedCount: settings.missingTerm ? 0 : 1 };
  });

  t.mock.method(Schedule, 'findOne', filter => {
    state.scheduleQueries.push(filter);
    return query(settings.schedule ? { _id: ids.user } : null);
  });

  t.mock.method(ScheduleTemplate, 'findOne', filter => {
    state.templateQueries.push(filter);
    return query(settings.template ? { _id: ids.user } : null);
  });

  t.mock.method(CourseOffering.prototype, 'save', async function(options) {
    assert.equal(options.session, session);
    await this.validate();
    this.__v = (this.__v || 0) + 1;
    state.stored = this.toObject();
    state.saves++;
    return this;
  });

  t.mock.method(CourseOffering.prototype, 'populate', async function() {
    assert.equal(this.$session(), null, 'Response population must not reuse the ended session');
    return this;
  });

  const app = createApp({
    secret: 'offering-publication-tests-secret-at-least-32-characters',
    rateLimit: false
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return {
    state,
    async publish(body = { isPublished: true, expectedVersion: 0 }, id = ids.offering, headers = {}) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/course-offerings/${id}/publication`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'GUC-Portal',
            Cookie: 'guc_session=' + 'a'.repeat(64),
            ...headers
          },
          body: JSON.stringify(body)
        }
      );

      return {
        status: response.status,
        body: await response.json()
      };
    }
  };
}

test('publishes an unpublished offering in a transaction', async t => {
  const api = await endpoint(t);
  const r = await api.publish();

  assert.equal(r.status, 200, r.body.message);
  assert.equal(r.body.offering.isPublished, true);
  assert.equal(api.state.stored.isPublished, true);
  assert.equal(api.state.saves, 1);
  assert.equal(api.state.locks, 1);
  assert.equal(api.state.ends, 1);
  assert.equal(api.state.scheduleQueries.length, 0);
  assert.equal(api.state.templateQueries.length, 0);
});

test('unpublishes an offering when it has no blocking references', async t => {
  const offering = fixture();
  offering.isPublished = true;

  const api = await endpoint(t, { offering });
  const r = await api.publish({ isPublished: false, expectedVersion: 0 });

  assert.equal(r.status, 200, r.body.message);
  assert.equal(r.body.offering.isPublished, false);
  assert.equal(api.state.stored.isPublished, false);
  assert.equal(api.state.saves, 1);
  assert.equal(api.state.scheduleQueries.length, 1);
  assert.equal(api.state.templateQueries.length, 1);

  assert.deepEqual(
    api.state.scheduleQueries[0].status,
    { $in: ['Processed', 'ScheduleAssigned'] }
  );
  assert.equal(String(api.state.scheduleQueries[0]['courses.offering']), ids.offering);
  assert.equal(String(api.state.templateQueries[0]['courses.offering']), ids.offering);
  assert.deepEqual(api.state.templateQueries[0].status, 'Published');
});

for (const status of ['Processed', 'ScheduleAssigned']) {
  test(`cannot unpublish an offering referenced by a ${status} schedule`, async t => {
    const offering = fixture();
    offering.isPublished = true;

    const api = await endpoint(t, { offering, schedule: true });
    const r = await api.publish({
      isPublished: false,
      expectedVersion: 0
    });

    assert.equal(r.status, 409);
    assert.match(r.body.message, /active or processed student schedule/i);
    assert.equal(api.state.saves, 0);
    assert.equal(api.state.stored.isPublished, true);
  });
}

test('cannot unpublish an offering referenced by a published template', async t => {
  const offering = fixture();
  offering.isPublished = true;

  const api = await endpoint(t, { offering, template: true });
  const r = await api.publish({
    isPublished: false,
    expectedVersion: 0
  });

  assert.equal(r.status, 409);
  assert.match(r.body.message, /published standard schedule template/i);
  assert.equal(api.state.saves, 0);
  assert.equal(api.state.stored.isPublished, true);
});

test('stale publication update is rejected', async t => {
  const offering = fixture();
  offering.__v = 2;

  const api = await endpoint(t, { offering });
  const r = await api.publish({
    isPublished: true,
    expectedVersion: 1
  });

  assert.equal(r.status, 409);
  assert.match(r.body.message, /changed/i);
  assert.equal(api.state.saves, 0);
  assert.equal(api.state.locks, 0);
});

for (const body of [
  null,
  {},
  { isPublished: 'true', expectedVersion: 0 },
  { isPublished: true, expectedVersion: -1 },
  { isPublished: true, expectedVersion: 0.5 },
  { isPublished: true, expectedVersion: '0' },
  { isPublished: true, expectedVersion: 0, extra: true }
]) {
  test(`invalid publication body ${JSON.stringify(body)} is rejected`, async t => {
    const api = await endpoint(t);
    const r = await api.publish(body);

    assert.equal(r.status, 400);
    assert.equal(api.state.saves, 0);
    assert.equal(api.state.locks, 0);
  });
}

test('missing offering returns 404', async t => {
  const api = await endpoint(t, { missing: true });
  assert.equal((await api.publish()).status, 404);
});

test('missing academic term returns 404', async t => {
  const api = await endpoint(t, { missingTerm: true });
  const r = await api.publish();

  assert.equal(r.status, 404);
  assert.equal(api.state.saves, 0);
});

test('malformed offering ID returns 400', async t => {
  const api = await endpoint(t);
  const r = await api.publish(
    { isPublished: true, expectedVersion: 0 },
    'bad'
  );

  assert.equal(r.status, 400);
  assert.equal(api.state.saves, 0);
});

test('unauthenticated publication change returns 401', async t => {
  const api = await endpoint(t, { loggedIn: false });
  const r = await api.publish();

  assert.equal(r.status, 401);
  assert.equal(api.state.saves, 0);
});

for (const role of ['Student', 'Advisor', 'Coordinator']) {
  test(`${role} cannot change offering publication`, async t => {
    const api = await endpoint(t, { role });
    const r = await api.publish();

    assert.equal(r.status, 403);
    assert.equal(api.state.saves, 0);
  });
}

test('origin protection applies to publication changes', async t => {
  const api = await endpoint(t);
  const r = await api.publish(
    { isPublished: true, expectedVersion: 0 },
    ids.offering,
    { 'X-Requested-With': '' }
  );

  assert.equal(r.status, 403);
  assert.equal(api.state.saves, 0);
});

test('unsupported MongoDB transactions return a useful 503', async t => {
  const api = await endpoint(t, {
    transactionError: Object.assign(
      new Error('Transaction numbers require a replica set'),
      { code: 20 }
    )
  });

  const r = await api.publish();
  assert.equal(r.status, 503);
  assert.equal(api.state.ends, 1);
});
