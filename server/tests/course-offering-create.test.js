const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const createApp = require('../app');

const ids = { course: '111111111111111111111111', term: '222222222222222222222222', instructor: '333333333333333333333333' };
function payload() {
  return {
    course: ids.course, term: ids.term, instructors: [ids.instructor],
    eligibleGroups: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }],
    slots: ['Lecture', 'Tutorial', 'Lab'].map((type, index) => ({
      type, groupNumber: 1, maxCapacity: 30,
      meetings: [{ day: 'Saturday', startTime: `${8 + index * 2}`.padStart(2, '0') + ':00', endTime: `${10 + index * 2}`.padStart(2, '0') + ':00', room: 'C7.301' }]
    }))
  };
}

// HTTP tests exercise authorization, reference checks and real Mongoose validation.
// Only persistence and authentication queries use doubles; no existing DB is touched.
async function endpoint(t, { role = 'Administrator', loggedIn = true, courseExists = true, recommendedSemester = 5, termExists = true, instructors = [{ _id: ids.instructor, email: 'teacher@guc.edu.eg' }], duplicate = false, duplicateOnSave = false,
  origin = 'http://localhost:5173', requestOrigin } = {}) {
  const saved = [];
  const session = { withTransaction: async work => work(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter._id, ids.term);
    assert.equal(update.$inc.schedulingRevision, 1);
    return { matchedCount: termExists ? 1 : 0 };
  });
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.instructor, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: ids.instructor, email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
    role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true
  }) }));
  t.mock.method(Course, 'findById', id => ({ select: () => ({ lean: async () => {
    assert.equal(String(id), ids.course);
    return courseExists ? { _id: ids.course, courseCode: 'CSEN501', recommendedSemester } : null;
  } }) }));
  t.mock.method(AcademicTerm, 'exists', async () => termExists ? { _id: ids.term } : null);
  t.mock.method(User, 'find', () => ({ select: () => {
    const result = Promise.resolve(instructors);
    result.sort = async () => instructors;
    return result;
  } }));
  t.mock.method(CourseOffering, 'exists', async () => duplicate ? { _id: '444444444444444444444444' } : null);
  t.mock.method(CourseOffering, 'create', async input => {
    if (duplicateOnSave) throw Object.assign(new Error('duplicate key'), { code: 11000 });
    const doc = new CourseOffering(Array.isArray(input) ? input[0] : input);
    await doc.validate();
    saved.push(doc);
    return Array.isArray(input) ? [doc] : doc;
  });
  const app = createApp({ secret: 'course-offering-test-secret-at-least-32-characters', rateLimit: false, origin });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    saved,
    async request(body, path = '', method = 'POST') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/course-offerings${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64),
          ...(requestOrigin ? { Origin: requestOrigin } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {})
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('administrator creates lecture/tutorial/lab groups with system-owned counts, IDs and publication', async t => {
  const api = await endpoint(t);
  const input = payload();
  input.isPublished = true;
  input.slots[0].assignedCount = 29;
  input.slots[0].remainingCapacity = 1;
  input.slots[0].slotId = 'client-controlled';
  input.slots[0].meetings.push({ day: 'Monday', startTime: '08:00', endTime: '10:00', room: 'C7.301' });
  const { status, body } = await api.request(input);
  assert.equal(status, 201);
  assert.equal(body.offering.isPublished, false);
  assert.equal(body.offering.course, ids.course);
  assert.equal(body.offering.term, ids.term);
  assert.equal(body.offering.slots[0].meetings.length, 2);
  assert.deepEqual(body.offering.eligibleGroups.map(group => group.major), ['CS', 'DMET']);
  assert.equal(new Set(body.offering.slots.map(slot => slot.slotId)).size, 3);
  for (const slot of body.offering.slots) {
    assert.equal(slot.assignedCount, 0);
    assert.equal(slot.remainingCapacity, 30);
    assert.notEqual(slot.slotId, 'client-controlled');
  }
  assert.equal(api.saved.length, 1);
});

for (const role of ['Student', 'Advisor', 'Coordinator']) {
  test(`${role} cannot create an offering or load its form choices`, async t => {
    const api = await endpoint(t, { role });
    assert.equal((await api.request(payload())).status, 403);
    assert.equal((await api.request(null, '/options', 'GET')).status, 403);
    assert.equal(api.saved.length, 0);
  });
}

test('anonymous users cannot create offerings', async t => {
  const api = await endpoint(t, { loggedIn: false });
  assert.equal((await api.request(payload())).status, 401);
  assert.equal(api.saved.length, 0);
});

test('browser creation succeeds when frontend origin matches backend configuration', async t => {
  const api = await endpoint(t, { requestOrigin: 'http://localhost:5173' });
  assert.equal((await api.request(payload())).status, 201);
});

test('a frontend on another port is rejected before saving, while read-only choices remain accessible', async t => {
  const api = await endpoint(t, { requestOrigin: 'http://localhost:5174' });
  const result = await api.request(payload());
  assert.equal(result.status, 403);
  assert.equal(result.body.message, 'Request origin could not be verified.');
  assert.equal(api.saved.length, 0);
  t.mock.method(Course, 'find', () => ({ select: () => ({ sort: async () => [] }) }));
  t.mock.method(AcademicTerm, 'find', () => ({ sort: async () => [] }));
  assert.equal((await api.request(null, '/options', 'GET')).status, 200);
});

test('a configured custom frontend origin is accepted when the request matches it', async t => {
  const api = await endpoint(t, { origin: 'http://localhost:5174', requestOrigin: 'http://localhost:5174' });
  assert.equal((await api.request(payload())).status, 201);
});

for (const [name, settings] of [
  ['missing catalogue course', { courseExists: false }],
  ['missing academic term', { termExists: false }],
  ['existing offering', { duplicate: true }],
  ['concurrent duplicate creation', { duplicateOnSave: true }],
  ['ineligible instructor', { instructors: [] }]
]) {
  test(`rejects ${name}`, async t => {
    const api = await endpoint(t, settings);
    const expected = name.includes('duplicate') || name === 'existing offering' ? 409 : name.includes('missing') ? 404 : 400;
    assert.equal((await api.request(payload())).status, expected);
    assert.equal(api.saved.length, 0);
  });
}

const invalid = [
  ['malformed course ID', input => { input.course = 'nope'; }],
  ['empty instructors', input => { input.instructors = []; }],
  ['empty eligible groups', input => { input.eligibleGroups = []; }],
  ['blank major', input => { input.eligibleGroups[0].major = ' '; }],
  ['fractional semester', input => { input.eligibleGroups[0].semester = 1.5; }],
  ['duplicate eligible groups', input => { input.eligibleGroups.push({ major: 'cs', semester: 5 }); }],
  ['empty slots', input => { input.slots = []; }],
  ['invalid slot type', input => { input.slots[0].type = 'Seminar'; }],
  ['fractional group number', input => { input.slots[0].groupNumber = 1.5; }],
  ['negative capacity', input => { input.slots[0].maxCapacity = -1; }],
  ['fractional capacity', input => { input.slots[0].maxCapacity = 3.5; }],
  ['empty capacity', input => { input.slots[0].maxCapacity = ''; }],
  ['duplicate component group', input => { input.slots.push(structuredClone(input.slots[0])); }],
  ['empty meetings', input => { input.slots[0].meetings = []; }],
  ['invalid day', input => { input.slots[0].meetings[0].day = 'Someday'; }],
  ['invalid time', input => { input.slots[0].meetings[0].startTime = '25:00'; }],
  ['reversed times', input => { input.slots[0].meetings[0].endTime = '07:00'; }],
  ['blank room', input => { input.slots[0].meetings[0].room = ' '; }],
  ['overlapping meetings within a group', input => { input.slots[0].meetings.push({ day: 'Saturday', startTime: '09:00', endTime: '11:00', room: 'C7.302' }); }],
  ['unassigned group instructor', input => { input.slots[0].instructor = '555555555555555555555555'; }]
];
for (const [name, mutate] of invalid) {
  test(`rejects ${name} without saving`, async t => {
    const api = await endpoint(t);
    const input = payload();
    mutate(input);
    const result = await api.request(input);
    assert.equal(result.status, 400, result.body.message);
    assert.equal(api.saved.length, 0);
  });
}

test('adjacent meetings are valid and share one capacity count', async t => {
  const api = await endpoint(t);
  const input = payload();
  input.slots[0].maxCapacity = 0;
  input.slots[0].meetings.push({ day: 'Saturday', startTime: '10:00', endTime: '12:00', room: 'C7.301' });
  const { status, body } = await api.request(input);
  assert.equal(status, 201);
  assert.equal(body.offering.slots[0].remainingCapacity, 0);
});

test('existing single-meeting input remains supported', async t => {
  const api = await endpoint(t);
  const input = payload();
  for (const slot of input.slots) { Object.assign(slot, slot.meetings[0]); delete slot.meetings; }
  const { status, body } = await api.request(input);
  assert.equal(status, 201);
  assert.equal(body.offering.slots[0].meetings[0].day, 'Saturday');
});

test('form choices include courses, terms and safe instructor details', async t => {
  const api = await endpoint(t);
  t.mock.method(Course, 'find', () => ({ select: () => ({ sort: async () => [{ _id: ids.course, courseCode: 'CSEN 501', title: 'Data Base I' }] }) }));
  t.mock.method(AcademicTerm, 'find', () => ({ sort: async () => [{ _id: ids.term, year: 2026, season: 'Winter' }] }));
  const { status, body } = await api.request(null, '/options', 'GET');
  assert.equal(status, 200);
  assert.equal(body.courses[0].courseCode, 'CSEN 501');
  assert.equal(body.terms[0].year, 2026);
  assert.equal(body.instructors[0].password, undefined);
});

// REQ 22: the offering's eligible groups use the selected catalogue course's recommended semester.
test('eligible majors use the course recommended semester when no semester is entered', async t => {
  const api = await endpoint(t, { recommendedSemester: 3 });
  const input = payload();
  input.eligibleGroups = [{ major: 'CS' }, { major: 'DMET', semester: null }];
  const { status, body } = await api.request(input);
  assert.equal(status, 201, body.message);
  assert.deepEqual(body.offering.eligibleGroups.map(group => [group.major, group.semester]), [['CS', 3], ['DMET', 3]]);
  assert.deepEqual(api.saved[0].eligibleGroups.map(group => group.semester), [3, 3]);
});

test('a semester different from the course recommended semester is rejected without saving', async t => {
  const api = await endpoint(t, { recommendedSemester: 3 });
  const input = payload();
  input.eligibleGroups = [{ major: 'CS' }, { major: 'DMET', semester: 5 }];
  const result = await api.request(input);
  assert.equal(result.status, 400);
  assert.equal(result.body.message, 'Eligible group 2 semester must be 3, the recommended semester of CSEN501.');
  assert.equal(api.saved.length, 0);
});

test('a course without a recommended semester cannot be offered until the catalogue is updated', async t => {
  const api = await endpoint(t, { recommendedSemester: null });
  const input = payload();
  input.eligibleGroups = [{ major: 'CS' }];
  const result = await api.request(input);
  assert.equal(result.status, 400);
  assert.match(result.body.message, /CSEN501 has no recommended semester/);
  assert.equal(api.saved.length, 0);
});

test('duplicate majors are rejected once the semester comes from the course', async t => {
  const api = await endpoint(t);
  const input = payload();
  input.eligibleGroups = [{ major: 'CS' }, { major: 'cs' }];
  assert.equal((await api.request(input)).status, 400);
  assert.equal(api.saved.length, 0);
});

test('form choices include each course recommended semester', async t => {
  const api = await endpoint(t);
  let projection;
  t.mock.method(Course, 'find', () => ({ select: fields => { projection = fields; return { sort: async () =>
    [{ _id: ids.course, courseCode: 'CSEN 501', title: 'Data Base I', recommendedSemester: 5 }] }; } }));
  t.mock.method(AcademicTerm, 'find', () => ({ sort: async () => [] }));
  const { status, body } = await api.request(null, '/options', 'GET');
  assert.equal(status, 200);
  assert.ok(projection.split(' ').includes('recommendedSemester'));
  assert.equal(body.courses[0].recommendedSemester, 5);
});
