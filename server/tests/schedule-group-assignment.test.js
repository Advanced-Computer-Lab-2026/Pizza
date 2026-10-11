const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const Schedule = require('../models/Schedule');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const createApp = require('../app');

const ids = {
  term: '222222222222222222222222',
  student: '999999999999999999999999',
  template: '777777777777777777777777',
  course: '111111111111111111111111',
  offering: '555555555555555555555555',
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

function template({ status = 'Published' } = {}) {
  return new ScheduleTemplate({
    _id: ids.template,
    term: ids.term,
    major: 'CS',
    semester: 5,
    groupNumber: 1,
    status,
    courses: [{
      course: ids.course,
      offering: ids.offering,
      lectureSlotId: 'lecture-1'
    }]
  });
}

async function endpoint(t, {
  role = 'Coordinator',
  loggedIn = true,
  studentType = 'Normal',
  templateExists = true,
  templateStatus = 'Published'
} = {}) {
  let assignedSchedule = null;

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
      email: role === 'Student'
        ? 'student@student.guc.edu.eg'
        : 'staff@guc.edu.eg',
      role,
      accountStatus: 'Active',
      authVersion: 0,
      inAdvisingSystem: true
    })
  }));

  t.mock.method(StudentProfile, 'findById', () => chain({
    _id: ids.student,
    studentType,
    major: 'CS',
    currentSemester: 5
  }));

  t.mock.method(ScheduleTemplate, 'findOne', filter => {
    if (!templateExists) return chain(null);
    if (filter.status === 'Published' && templateStatus !== 'Published') {
      return chain(null);
    }
    return chain(template({
      status: templateStatus
    }));
  });

  t.mock.method(Course, 'find', () => chain([{
    _id: ids.course,
    courseType: 'Core'
  }]));

  t.mock.method(Schedule, 'findOne', () => chain(null));

  t.mock.method(CourseOffering, 'find', () => chain([{
    _id: ids.offering,
    slots: [{
      slotId: 'lecture-1',
      type: 'Lecture',
      maxCapacity: 30,
      assignedCount: 0
    }],
    save: async () => {}
  }]));

  t.mock.method(Schedule, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(String(filter.student), ids.student);
    assert.equal(String(filter.term), ids.term);
    assert.equal(options.session, session);
    assert.equal(options.new, true);
    assert.equal(options.upsert, true);
    assert.equal(options.runValidators, true);

    assignedSchedule = {
      _id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      ...update
    };

    return assignedSchedule;
  });

  const app = createApp({
    secret: 'schedule-group-assignment-test-secret-at-least-32-characters',
    rateLimit: false
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return {
    get assignedSchedule() {
      return assignedSchedule;
    },
    async request(body) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/schedule-templates/assign-student`,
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

const payload = {
  studentId: ids.student,
  term: ids.term,
  groupNumber: 1
};

test('coordinator assigns a normal student to a published standard schedule group', async t => {
  const api = await endpoint(t);

  const result = await api.request(payload);

  assert.equal(result.status, 200);
  assert.equal(result.body.schedule.status, 'Processed');
  assert.equal(result.body.schedule.scheduleType, 'Normal');
  assert.equal(String(result.body.schedule.scheduleTemplate), ids.template);
  assert.equal(result.body.schedule.groupNumber, 1);
  assert.equal(result.body.schedule.courses.length, 1);
  assert.equal(result.body.schedule.courses[0].category, 'Mandatory');
  assert.equal(String(result.body.schedule.courses[0].course), ids.course);
  assert.equal(String(result.body.schedule.courses[0].offering), ids.offering);
});

test('student cannot assign a standard schedule group', async t => {
  const api = await endpoint(t, { role: 'Student' });

  const result = await api.request(payload);

  assert.equal(result.status, 403);
});

test('advisor cannot assign a standard schedule group', async t => {
  const api = await endpoint(t, { role: 'Advisor' });

  const result = await api.request(payload);

  assert.equal(result.status, 403);
});

test('administrator cannot assign a standard schedule group', async t => {
  const api = await endpoint(t, { role: 'Administrator' });

  const result = await api.request(payload);

  assert.equal(result.status, 403);
});

test('anonymous users cannot assign a standard schedule group', async t => {
  const api = await endpoint(t, { loggedIn: false });

  const result = await api.request(payload);

  assert.equal(result.status, 401);
});

test('advising students cannot be assigned to a standard schedule group', async t => {
  const api = await endpoint(t, { studentType: 'Advising' });

  const result = await api.request(payload);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /only normal students/i);
});

test('assignment requires a published standard schedule template', async t => {
  const api = await endpoint(t, { templateExists: false });

  const result = await api.request(payload);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /no published standard schedule template/i);
});

test('draft standard schedule templates cannot be assigned', async t => {
  const api = await endpoint(t, { templateStatus: 'Draft' });

  const result = await api.request(payload);

  assert.equal(result.status, 409);
  assert.match(result.body.message, /no published standard schedule template/i);
});

test('unsupported assignment fields are rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request({
    ...payload,
    unexpected: true
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /unsupported fields/i);
});

test('invalid study group number is rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request({
    ...payload,
    groupNumber: 0
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /study group number/i);
});
