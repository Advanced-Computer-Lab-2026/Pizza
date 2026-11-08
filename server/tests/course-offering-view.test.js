const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const mongoose = require('mongoose');
const Schedule = require('../models/Schedule');
const createApp = require('../app');

const ids = {
  course: '111111111111111111111111', term: '222222222222222222222222',
  instructor: '333333333333333333333333', offering: '444444444444444444444444',
  otherTerm: '555555555555555555555555', published: '666666666666666666666666'
};

function document({ term = ids.term, published = false, legacy = false } = {}) {
  const offering = new CourseOffering({
    _id: published ? ids.published : ids.offering,
    course: ids.course, term, section: '1', isPublished: published,
    eligibleGroups: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }],
    slots: ['Lecture', 'Tutorial', 'Lab'].map(type => ({
      slotId: type.toLowerCase(), type, groupNumber: 1, maxCapacity: 30, assignedCount: 5,
      ...(legacy ? { day: 'Saturday', startTime: '08:00', endTime: '10:00', room: 'C7.301' } : {
        meetings: [
          { day: 'Saturday', startTime: '08:00', endTime: '10:00', room: 'C7.301' },
          { day: 'Monday', startTime: '08:00', endTime: '10:00', room: 'C7.302' }
        ]
      })
    }))
  });
  // Real Mongoose documents simulate populated references and preserve virtuals.
  offering.course = new Course({ _id: ids.course, courseCode: 'CSEN 501', title: 'Data Base I', credits: 6, courseType: 'Core' });
  offering.term = new AcademicTerm({ _id: term, year: 2026, season: 'Winter', termCode: 'WIN2026' });
  const staff = new User({ _id: ids.instructor, fullName: 'Dr. Teacher', email: 'teacher@guc.edu.eg', role: 'Advisor' });
  offering.instructors = [staff];
  offering.slots[0].instructor = staff;
  if (!legacy) offering.slots[0].meetings[0].instructor = staff;
  return offering;
}

// Database operations are isolated doubles. Serialization uses real schemas.
async function endpoint(t, { role = 'Administrator', loggedIn = true, missingTerm = false, documents = [document(), document({ published: true, term: ids.otherTerm })] } = {}) {
  const filters = [];
  const populations = [];
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.instructor, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: ids.instructor, role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true,
    email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg'
  }) }));
  t.mock.method(AcademicTerm, 'exists', async () => missingTerm ? null : { _id: ids.term });
  t.mock.method(CourseOffering, 'find', filter => {
    filters.push(filter);
    return { populate: fields => {
      populations.push(fields);
      return { sort: async () => documents.filter(doc => String(doc.term._id) === filter.term) };
    } };
  });
  t.mock.method(CourseOffering, 'findOne', filter => {
    filters.push(filter);
    return { populate: async fields => {
      populations.push(fields);
      return documents.find(doc => String(doc._id) === filter._id && (!filter.term || String(doc.term._id) === filter.term)) || null;
    } };
  });
  const app = createApp({ secret: 'course-offering-read-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    filters, populations,
    async get(path) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/course-offerings${path}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('lists only offerings in the selected term with publication status and calculated seats', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.get('?term=' + ids.term);
  assert.equal(status, 200);
  assert.deepEqual(api.filters, [{ term: ids.term }]);
  assert.equal(body.offerings.length, 1);
  const offering = body.offerings[0];
  assert.equal(offering._id, ids.offering);
  assert.equal(offering.course.courseCode, 'CSEN 501');
  assert.equal(offering.term.year, 2026);
  assert.equal(offering.term.season, 'Winter');
  assert.equal(offering.isPublished, false);
  assert.equal(offering.slots[0].assignedCount, 5);
  assert.equal(offering.slots[0].remainingCapacity, 25);
});

test('list and details never rewrite seat counts, even with a connected database', async t => {
  const api = await endpoint(t);
  const original = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  t.after(() => { if (original) Object.defineProperty(mongoose.connection, 'readyState', original); else delete mongoose.connection.readyState; });
  const queries = t.mock.method(Schedule, 'find', () => ({ lean: async () => [] }));
  const writes = t.mock.method(CourseOffering, 'updateOne', async () => ({ modifiedCount: 1 }));
  const list = await api.get('?term=' + ids.term); const details = await api.get('/' + ids.offering);
  assert.equal(list.status, 200); assert.equal(details.status, 200);
  assert.equal(list.body.offerings[0].slots[0].assignedCount, 5);
  assert.equal(details.body.offering.slots[0].assignedCount, 5);
  assert.equal(queries.mock.callCount(), 0); assert.equal(writes.mock.callCount(), 0);
});

test('both drafts and published offerings are visible to the Administrator', async t => {
  const api = await endpoint(t, { documents: [document(), document({ published: true })] });
  const { status, body } = await api.get('?term=' + ids.term);
  assert.equal(status, 200);
  assert.deepEqual(body.offerings.map(item => item.isPublished), [false, true]);
});

test('valid empty term returns an empty list', async t => {
  const api = await endpoint(t, { documents: [] });
  const { status, body } = await api.get('?term=' + ids.term);
  assert.equal(status, 200);
  assert.deepEqual(body.offerings, []);
});

test('detail response includes all group components, meetings, instructors and capacities', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.get('/' + ids.offering + '?term=' + ids.term);
  assert.equal(status, 200);
  assert.deepEqual(api.filters, [{ _id: ids.offering, term: ids.term }]);
  assert.equal(body.offering.course.title, 'Data Base I');
  assert.equal(body.offering.instructors[0].fullName, 'Dr. Teacher');
  assert.deepEqual(body.offering.eligibleGroups.map(group => group.major), ['CS', 'DMET']);
  assert.deepEqual(body.offering.slots.map(slot => slot.type), ['Lecture', 'Tutorial', 'Lab']);
  for (const slot of body.offering.slots) {
    assert.equal(slot.groupNumber, 1);
    assert.equal(slot.meetings.length, 2);
    assert.equal(slot.meetings[0].day, 'Saturday');
    assert.equal(slot.meetings[0].startTime, '08:00');
    assert.equal(slot.meetings[0].endTime, '10:00');
    assert.equal(slot.meetings[0].room, 'C7.301');
    assert.equal(slot.maxCapacity, 30);
    assert.equal(slot.assignedCount, 5);
    assert.equal(slot.remainingCapacity, 25);
  }
  assert.equal(body.offering.slots[0].instructor.email, 'teacher@guc.edu.eg');
  assert.equal(body.offering.slots[0].meetings[0].instructor.fullName, 'Dr. Teacher');
  for (const field of api.populations[0].filter(field => field.path.includes('instructor'))) {
    assert.equal(field.select, 'fullName email');
  }
});

test('legacy single-meeting slots still expose their times, room and remaining seats', async t => {
  const api = await endpoint(t, { documents: [document({ legacy: true })] });
  const { status, body } = await api.get('/' + ids.offering);
  assert.equal(status, 200);
  assert.equal(body.offering.slots[0].day, 'Saturday');
  assert.equal(body.offering.slots[0].room, 'C7.301');
  assert.equal(body.offering.slots[0].remainingCapacity, 25);
});

for (const role of ['Student', 'Advisor', 'Coordinator']) {
  test(`${role} cannot list or read offering details`, async t => {
    const api = await endpoint(t, { role });
    assert.equal((await api.get('?term=' + ids.term)).status, 403);
    assert.equal((await api.get('/' + ids.offering)).status, 403);
    assert.equal(api.filters.length, 0);
  });
}

test('anonymous users cannot list or read offering details', async t => {
  const api = await endpoint(t, { loggedIn: false });
  assert.equal((await api.get('?term=' + ids.term)).status, 401);
  assert.equal((await api.get('/' + ids.offering)).status, 401);
  assert.equal(api.filters.length, 0);
});

for (const [name, path] of [
  ['missing term', ''],
  ['malformed term', '?term=invalid'],
  ['duplicate term parameter', '?term=' + ids.term + '&term=' + ids.otherTerm],
  ['malformed offering ID', '/invalid'],
  ['invalid term in detail request', '/' + ids.offering + '?term=invalid']
]) {
  test(`rejects ${name}`, async t => {
    const api = await endpoint(t);
    assert.equal((await api.get(path)).status, 400);
    assert.equal(api.filters.length, 0);
  });
}

test('missing academic term returns 404 rather than an empty successful list', async t => {
  const api = await endpoint(t, { missingTerm: true });
  assert.equal((await api.get('?term=' + ids.term)).status, 404);
  assert.equal(api.filters.length, 0);
});

test('missing offering returns 404', async t => {
  const api = await endpoint(t, { documents: [] });
  assert.equal((await api.get('/' + ids.offering)).status, 404);
});

test('an offering from another term cannot be opened in the selected term', async t => {
  const api = await endpoint(t);
  assert.equal((await api.get('/' + ids.offering + '?term=' + ids.otherTerm)).status, 404);
});
