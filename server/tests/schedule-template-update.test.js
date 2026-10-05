const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const Schedule = require('../models/Schedule');
const createApp = require('../app');

const ids = {
  term: '222222222222222222222222',
  course1: '111111111111111111111111',
  course2: '444444444444444444444444',
  offering1: '555555555555555555555555',
  offering2: '666666666666666666666666',
  template: '777777777777777777777777',
  user: '333333333333333333333333'
};

const session = {
  withTransaction: async work => work(session),
  endSession: async () => {}
};

function chain(value) {
  return {
    session: async () => value
  };
}

function offering({ id, course, start = 8, published = true }) {
  return new CourseOffering({
    _id: id,
    course,
    term: ids.term,
    section: '01',
    isPublished: published,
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

function courses() {
  return [{
    course: ids.course1,
    offering: ids.offering1,
    lectureSlotId: `L-${ids.offering1.slice(-4)}`
  }];
}

function payload(overrides = {}) {
  return {
    term: ids.term,
    major: 'CS',
    semester: 5,
    groupNumber: 1,
    courses: courses(),
    ...overrides
  };
}

async function endpoint(t, {
  role = 'Coordinator',
  loggedIn = true,
  duplicate = false,
  offeringPublished = true,
  eligible = true,
  conflict = false,
  activeSchedule = false,
  templateStatus = 'Published'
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

  t.mock.method(ScheduleTemplate, 'findById', () => chain(
    new ScheduleTemplate({
      _id: ids.template,
      term: ids.term,
      major: 'CS',
      semester: 5,
      groupNumber: 1,
      courses: courses(),
      status: templateStatus
    })
  ));

  t.mock.method(ScheduleTemplate, 'findOne', () => chain(
    duplicate ? { _id: '888888888888888888888888' } : null
  ));

  const first = offering({
    id: ids.offering1,
    course: ids.course1,
    start: 8,
    published: offeringPublished
  });

  if (!eligible) {
    first.eligibleGroups = [{ major: 'DMET', semester: 5 }];
  }

  const offerings = conflict
    ? [
        first,
        offering({
          id: ids.offering2,
          course: ids.course2,
          start: 9
        })
      ]
    : [first];

  t.mock.method(CourseOffering, 'find', () => chain(offerings));

  t.mock.method(Schedule, 'find', () => chain(
    activeSchedule
      ? [{
          courses: courses(),
          status: 'Processed'
        }]
      : []
  ));

  t.mock.method(ScheduleTemplate.prototype, 'save', async function() {
    saved.push(this);
    return this;
  });

  const app = createApp({
    secret: 'schedule-template-update-test-secret-at-least-32-characters',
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
    async request(body, id = ids.template) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/schedule-templates/${id}`,
        {
          method: 'PATCH',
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

test('coordinator updates a standard schedule template', async t => {
  const api = await endpoint(t);
  const input = payload({
    groupNumber: 2,
    courses: [{
      course: ids.course1,
      offering: ids.offering1,
      lectureSlotId: `L-${ids.offering1.slice(-4)}`
    }]
  });

  const result = await api.request(input);

  assert.equal(result.status, 200);
  assert.equal(result.body.template.major, 'CS');
  assert.equal(result.body.template.semester, 5);
  assert.equal(result.body.template.groupNumber, 2);
  assert.equal(result.body.template.status, 'Published');
  assert.equal(api.saved.length, 1);
});

for (const role of ['Student', 'Advisor', 'Administrator']) {
  test(`${role} cannot update a standard schedule template`, async t => {
    const api = await endpoint(t, { role });
    const result = await api.request(payload({ groupNumber: 2 }));

    assert.equal(result.status, 403);
    assert.equal(api.saved.length, 0);
  });
}

test('anonymous users cannot update a standard schedule template', async t => {
  const api = await endpoint(t, { loggedIn: false });
  const result = await api.request(payload({ groupNumber: 2 }));

  assert.equal(result.status, 401);
  assert.equal(api.saved.length, 0);
});

test('duplicate major, semester and group is rejected', async t => {
  const api = await endpoint(t, { duplicate: true });
  const result = await api.request(payload({ groupNumber: 2 }));

  assert.equal(result.status, 409);
  assert.match(result.body.message, /already exists/i);
  assert.equal(api.saved.length, 0);
});

test('unpublished course offerings cannot be used', async t => {
  const api = await endpoint(t, { offeringPublished: false });
  const result = await api.request(payload({ groupNumber: 2 }));

  assert.equal(result.status, 409);
  assert.match(result.body.message, /only published course offerings/i);
  assert.equal(api.saved.length, 0);
});

test('ineligible course offerings cannot be used', async t => {
  const api = await endpoint(t, { eligible: false });
  const result = await api.request(payload({ groupNumber: 2 }));

  assert.equal(result.status, 409);
  assert.match(result.body.message, /not eligible/i);
  assert.equal(api.saved.length, 0);
});

test('conflicting selected timetable slots are rejected', async t => {
  const api = await endpoint(t, { conflict: true });

  const input = payload({
    groupNumber: 2,
    courses: [
      ...courses(),
      {
        course: ids.course2,
        offering: ids.offering2,
        lectureSlotId: `L-${ids.offering2.slice(-4)}`
      }
    ]
  });

  const result = await api.request(input);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /timetable conflict/i);
  assert.equal(api.saved.length, 0);
});

test('active processed schedules cannot be changed by updating the template', async t => {
  const api = await endpoint(t, { activeSchedule: true, conflict: true });

  const input = payload({
    groupNumber: 2,
    courses: [{
      course: ids.course2,
      offering: ids.offering2,
      lectureSlotId: `L-${ids.offering2.slice(-4)}`
    }]
  });

  const result = await api.request(input);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /active or processed student schedule/i);
  assert.equal(api.saved.length, 0);
});

test('unsupported fields are rejected', async t => {
  const api = await endpoint(t);
  const input = payload({ groupNumber: 2 });
  input.unknown = true;

  const result = await api.request(input);

  assert.equal(result.status, 400);
  assert.match(result.body.message, /unsupported fields/i);
  assert.equal(api.saved.length, 0);
});
