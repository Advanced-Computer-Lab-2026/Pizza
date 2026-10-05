const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const createApp = require('../app');

const ids = {
  term: '222222222222222222222222',
  course1: '111111111111111111111111',
  course2: '444444444444444444444444',
  offering1: '555555555555555555555555',
  offering2: '666666666666666666666666',
  user: '333333333333333333333333'
};

const session = {
  withTransaction: async work => work(session),
  endSession: async () => {}
};

function chain(value) {
  return { session: async () => value };
}

function offering({ id, course, start = 8 }) {
  return new CourseOffering({
    _id: id,
    course,
    term: ids.term,
    section: '01',
    isPublished: true,
    eligibleGroups: [{ major: 'CS', semester: 5 }],
    slots: [{
      slotId: `L-${id.slice(-4)}`,
      type: 'Lecture',
      groupNumber: 1,
      maxCapacity: 30,
      meetings: [{
        day: 'Saturday',
        startTime: `${String(start).padStart(2, '0')}:00`,
        endTime: `${String(start + 2).padStart(2, '0')}:00`,
        room: 'C7.301'
      }]
    }]
  });
}

function payload() {
  return {
    term: ids.term,
    major: 'CS',
    semester: 5,
    groupNumber: 1,
    courses: [{
      course: ids.course1,
      offering: ids.offering1,
      lectureSlotId: `L-${ids.offering1.slice(-4)}`
    }]
  };
}

async function endpoint(t, {
  role = 'Coordinator',
  loggedIn = true,
  duplicate = false,
  offeringPublished = true,
  eligible = true,
  conflict = false
} = {}) {
  const saved = [];

  t.mock.method(mongoose, 'startSession', async () => session);

  t.mock.method(AcademicTerm, 'findById', () => chain({
    _id: ids.term
  }));

  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(String(filter._id), ids.term);
    assert.equal(update.$inc.schedulingRevision, 1);
    assert.equal(options.session, session);
    return { matchedCount: 1 };
  });

  t.mock.method(AuthSession, 'findOne', async () =>
    loggedIn ? { user: ids.user, authVersion: 0 } : null
  );

  t.mock.method(User, 'findById', () => ({
    select: async () => ({
      _id: ids.user,
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role,
      accountStatus: 'Active',
      authVersion: 0,
      inAdvisingSystem: true
    })
  }));

  t.mock.method(ScheduleTemplate, 'findOne', () => chain(
    duplicate ? { _id: '777777777777777777777777' } : null
  ));

  const first = offering({
    id: ids.offering1,
    course: ids.course1,
    start: 8
  });

  first.isPublished = offeringPublished;

  if (!eligible) {
    first.eligibleGroups = [{ major: 'DMET', semester: 5 }];
  }

  const offerings = conflict
    ? [
        first,
        offering({ id: ids.offering2, course: ids.course2, start: 9 })
      ]
    : [first];

  t.mock.method(CourseOffering, 'find', () => chain(offerings));

  t.mock.method(ScheduleTemplate.prototype, 'save', async function() {
    this._id = this._id || new mongoose.Types.ObjectId();
    saved.push(this);
    return this;
  });

  const app = createApp({
    secret: 'schedule-template-test-secret-at-least-32-characters',
    rateLimit: false
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return {
    saved,
    async request(body) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/schedule-templates`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'GUC-Portal',
            Cookie: 'guc_session=' + 'a'.repeat(64)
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

test('coordinator creates a published standard schedule template', async t => {
  const api = await endpoint(t);
  const result = await api.request(payload());

  assert.equal(result.status, 201);
  assert.equal(result.body.template.term, ids.term);
  assert.equal(result.body.template.major, 'CS');
  assert.equal(result.body.template.semester, 5);
  assert.equal(result.body.template.groupNumber, 1);
  assert.equal(result.body.template.status, 'Published');
  assert.equal(result.body.template.courses.length, 1);
  assert.equal(result.body.template.courses[0].offering, ids.offering1);
  assert.equal(api.saved.length, 1);
});

for (const role of ['Student', 'Advisor', 'Administrator']) {
  test(`${role} cannot create a standard schedule template`, async t => {
    const api = await endpoint(t, { role });
    assert.equal((await api.request(payload())).status, 403);
    assert.equal(api.saved.length, 0);
  });
}

test('anonymous users cannot create a standard schedule template', async t => {
  const api = await endpoint(t, { loggedIn: false });
  assert.equal((await api.request(payload())).status, 401);
  assert.equal(api.saved.length, 0);
});

test('duplicate major, semester and group is rejected', async t => {
  const api = await endpoint(t, { duplicate: true });
  const result = await api.request(payload());

  assert.equal(result.status, 409);
  assert.match(result.body.message, /already exists/i);
  assert.equal(api.saved.length, 0);
});

test('unpublished course offerings cannot be used', async t => {
  const api = await endpoint(t, { offeringPublished: false });
  const result = await api.request(payload());

  assert.equal(result.status, 409);
  assert.match(result.body.message, /only published course offerings/i);
  assert.equal(api.saved.length, 0);
});

test('ineligible course offerings cannot be used', async t => {
  const api = await endpoint(t, { eligible: false });
  const result = await api.request(payload());

  assert.equal(result.status, 409);
  assert.match(result.body.message, /not eligible/i);
  assert.equal(api.saved.length, 0);
});

test('conflicting selected timetable slots are rejected', async t => {
  const api = await endpoint(t, { conflict: true });
  const input = payload();

  input.courses.push({
    course: ids.course2,
    offering: ids.offering2,
    lectureSlotId: `L-${ids.offering2.slice(-4)}`
  });

  const result = await api.request(input);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /timetable conflict/i);
  assert.equal(api.saved.length, 0);
});

test('unsupported fields are rejected', async t => {
  const api = await endpoint(t);
  const input = payload();
  input.status = 'Published';

  const result = await api.request(input);

  assert.equal(result.status, 400);
  assert.match(result.body.message, /unsupported fields/i);
  assert.equal(api.saved.length, 0);
});
