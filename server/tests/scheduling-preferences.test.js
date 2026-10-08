const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const SchedulingPreference = require('../models/SchedulingPreference');
const createApp = require('../app');

const ids = {
  term: '222222222222222222222222',
  student: '999999999999999999999999',
  user: '333333333333333333333333',
  preference: '888888888888888888888888'
};

function queryResult(value) {
  return {
    sort: async () => value,
    lean: async () => value
  };
}

async function endpoint(t, {
  role = 'Student',
  loggedIn = true,
  studentType = 'Advising',
  deadlinePassed = false,
  existingPreference = null
} = {}) {
  let savedPreference = existingPreference;

  const now = new Date();

  const term = {
    _id: ids.term,
    termCode: '2026-FALL',
    year: 2026,
    season: 'Winter',
    termStart: new Date(now.getTime() - 24 * 60 * 60 * 1000),
    termEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
    advisingDeadline: deadlinePassed
      ? new Date(now.getTime() - 60 * 60 * 1000)
      : new Date(now.getTime() + 60 * 60 * 1000),
    swapDeadline: new Date(now.getTime() + 24 * 60 * 60 * 1000)
  };

  t.mock.method(AuthSession, 'findOne', async () =>
    loggedIn
      ? { user: ids.user, authVersion: 0 }
      : null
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

  t.mock.method(StudentProfile, 'findOne', async filter => {
    assert.equal(String(filter.user), ids.user);
    assert.equal(filter.studentType, 'Advising');

    return studentType === 'Advising'
      ? {
          _id: ids.student,
          user: ids.user,
          studentId: '12-34567',
          studentType: 'Advising'
        }
      : null;
  });

  t.mock.method(AcademicTerm, 'findOne', () =>
    queryResult(term)
  );

  t.mock.method(SchedulingPreference, 'findOne', filter => {
    assert.equal(String(filter.student), ids.student);
    assert.equal(String(filter.term), ids.term);

    return queryResult(savedPreference);
  });

  t.mock.method(
    SchedulingPreference,
    'findOneAndUpdate',
    async (filter, update, options) => {
      assert.equal(String(filter.student), ids.student);
      assert.equal(String(filter.term), ids.term);
      assert.equal(options.new, true);
      assert.equal(options.upsert, true);
      assert.equal(options.runValidators, true);
      assert.equal(options.setDefaultsOnInsert, true);

      savedPreference = {
        _id: ids.preference,
        student: ids.student,
        term: ids.term,
        preferences: update.$set.preferences,
        note: update.$set.note,
        lastUpdatedAt: update.$set.lastUpdatedAt
      };

      return savedPreference;
    }
  );

  const app = createApp({
    secret: 'scheduling-preferences-test-secret-at-least-32-characters',
    rateLimit: false
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return {
    get savedPreference() {
      return savedPreference;
    },

    async request(method, body) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/scheduling-preferences`,
        {
          method,
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'GUC-Portal',
            Cookie: 'guc_session=' + 'a'.repeat(64)
          },
          body: body === undefined ? undefined : JSON.stringify(body)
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
  preferences: [
    {
      type: 'PreferredDay',
      day: 'Monday',
      priority: 1
    },
    {
      type: 'AvoidedDay',
      day: 'Friday',
      priority: 2
    },
    {
      type: 'PreferredTimeRange',
      startTime: '10:00',
      endTime: '14:00',
      priority: 1
    },
    {
      type: 'AvoidedTimeRange',
      startTime: '08:00',
      endTime: '10:00',
      priority: 3
    },
    {
      type: 'PreferredGroup',
      groupNumber: 2,
      priority: 1
    },
    {
      type: 'DesiredDayOff',
      day: 'Wednesday',
      priority: 2
    }
  ],
  note: 'Prefer a schedule with fewer early classes.'
};

test('advising student can submit scheduling preferences before the deadline', async t => {
  const api = await endpoint(t);

  const result = await api.request('PUT', payload);

  assert.equal(result.status, 200);
  assert.equal(
    result.body.message,
    'Scheduling preferences saved successfully.'
  );
  assert.equal(result.body.schedulingPreferences.preferences.length, 6);
  assert.equal(
    result.body.schedulingPreferences.note,
    payload.note
  );
});

test('advising student can update existing scheduling preferences', async t => {
  const existing = {
    _id: ids.preference,
    student: ids.student,
    term: ids.term,
    preferences: [
      {
        type: 'PreferredDay',
        day: 'Monday',
        priority: 1
      }
    ],
    note: 'Old note'
  };

  const api = await endpoint(t, { existingPreference: existing });

  const updatedPayload = {
    preferences: [
      {
        type: 'PreferredDay',
        day: 'Tuesday',
        priority: 1
      }
    ],
    note: 'Updated note'
  };

  const result = await api.request('PUT', updatedPayload);

  assert.equal(result.status, 200);
  assert.equal(
    result.body.schedulingPreferences.preferences[0].day,
    'Tuesday'
  );
  assert.equal(
    result.body.schedulingPreferences.note,
    'Updated note'
  );
});

test('normal students cannot manage scheduling preferences', async t => {
  const api = await endpoint(t, { studentType: 'Normal' });

  const result = await api.request('PUT', payload);

  assert.equal(result.status, 403);
});

test('non-student roles cannot manage scheduling preferences', async t => {
  for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
    const api = await endpoint(t, { role });

    const result = await api.request('PUT', payload);

    assert.equal(result.status, 403);
  }
});

test('unauthenticated users cannot manage scheduling preferences', async t => {
  const api = await endpoint(t, { loggedIn: false });

  const result = await api.request('PUT', payload);

  assert.equal(result.status, 401);
});

test('preferences cannot be submitted after the advising deadline', async t => {
  const api = await endpoint(t, { deadlinePassed: true });

  const result = await api.request('PUT', payload);

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /advising deadline has passed/i
  );
});

test('invalid preference type is rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request('PUT', {
    preferences: [
      {
        type: 'InvalidType',
        priority: 1
      }
    ]
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /invalid type/i);
});

test('invalid time range is rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request('PUT', {
    preferences: [
      {
        type: 'PreferredTimeRange',
        startTime: '15:00',
        endTime: '10:00',
        priority: 1
      }
    ]
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /endTime after startTime/i);
});

test('invalid group number is rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request('PUT', {
    preferences: [
      {
        type: 'PreferredGroup',
        groupNumber: 0,
        priority: 1
      }
    ]
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /positive groupNumber/i);
});

test('unsupported fields are rejected', async t => {
  const api = await endpoint(t);

  const result = await api.request('PUT', {
    ...payload,
    student: ids.student
  });

  assert.equal(result.status, 400);
  assert.match(result.body.message, /unsupported fields/i);
});