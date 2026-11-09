const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const Course = require('../models/Course');
const AcademicTerm = require('../models/AcademicTerm');
const CourseOffering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const ScheduleTemplate = require('../models/ScheduleTemplate');
const StudentProfile = require('../models/StudentProfile');
const createApp = require('../app');

const ids = {
  course: '111111111111111111111111', term: '222222222222222222222222', instructor: '333333333333333333333333',
  offering: '444444444444444444444444', otherCourse: '555555555555555555555555', otherOffering: '666666666666666666666666',
  otherInstructor: '777777777777777777777777', otherTerm: '888888888888888888888888', student: '999999999999999999999999'
};
const meeting = (day = 'Saturday', startTime = '08:00', room = 'A', endTime = '10:00') => ({ day, startTime, endTime, room });
const patch = changes => ({ expectedVersion: 0, ...changes });

function base() {
  return new CourseOffering({
    _id: ids.offering, course: ids.course, term: ids.term, section: '1', isPublished: false, __v: 0,
    instructors: [ids.instructor], eligibleGroups: [{ major: 'CS', semester: 5 }],
    slots: ['Lecture', 'Tutorial', 'Lab'].map((type, index) => ({
      slotId: type.toLowerCase(), type, groupNumber: 1, maxCapacity: 30, assignedCount: 5,
      meetings: [meeting(['Saturday', 'Sunday', 'Monday'][index], '08:00', ['A', 'B', 'C'][index])]
    }))
  });
}

function other({ instructor = ids.otherInstructor, term = ids.term } = {}) {
  return new CourseOffering({
    _id: ids.otherOffering, course: ids.otherCourse, term, section: '1', isPublished: true, __v: 0,
    instructors: [instructor], eligibleGroups: [{ major: 'CS', semester: 5 }],
    slots: [{ slotId: 'other-lecture', type: 'Lecture', groupNumber: 1, maxCapacity: 30, assignedCount: 1,
      meetings: [meeting('Saturday', '12:00', 'Z', '14:00')] }]
  });
}

function record(template = false) {
  return {
    _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', term: ids.term, student: ids.student, major: 'CS', semester: 5,
    ...(template ? { status: 'Published' } : { status: 'Processed' }),
    courses: [
      { course: ids.course, offering: ids.offering, lectureSlotId: 'lecture' },
      { course: ids.otherCourse, offering: ids.otherOffering, lectureSlotId: 'other-lecture' }
    ]
  };
}

// Real Mongoose validators/serialization, with isolated persistence and transaction doubles.
async function endpoint(t, settings = {}) {
  const state = {
    stored: (settings.offering || base()).toObject(), saves: 0, locks: [], transactionCalls: 0, sessionEnds: 0,
    others: settings.others || [], schedules: settings.schedules || [], templates: settings.templates || []
  };
  const session = {
    async withTransaction(work) {
      state.transactionCalls++;
      if (settings.transactionError) throw settings.transactionError;
      if (settings.retry) {
        try { await work(); } catch (error) { if (!error.retryTransaction) throw error; }
        state.stored.__v = 1;
        state.stored.slots[0].assignedCount = 7;
      }
      return work();
    },
    async endSession() { state.sessionEnds++; }
  };
  const query = value => ({ session: async usedSession => {
    assert.equal(usedSession, session);
    for (const item of Array.isArray(value) ? value : [value]) item?.$session?.(session);
    return value;
  } });
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => settings.loggedIn === false ? null : { user: ids.instructor, authVersion: 0 });
  t.mock.method(User, 'findById', () => ({ select: async () => ({
    _id: ids.instructor, role: settings.role || 'Administrator', accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true,
    email: settings.role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg'
  }) }));
  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(update.$inc.schedulingRevision, 1);
    state.locks.push(String(filter._id));
    return { matchedCount: settings.missingTerm ? 0 : 1 };
  });
  t.mock.method(CourseOffering, 'findById', () => query(settings.missingOffering ? null : new CourseOffering(state.stored)));
  t.mock.method(Course, 'exists', () => query(settings.missingCourse ? null : { _id: ids.course }));
  t.mock.method(AcademicTerm, 'exists', () => query({ _id: ids.term }));
  t.mock.method(User, 'find', filter => ({ select: () => query(settings.invalidInstructor ? [] : filter._id.$in.map(id => ({ _id: id, email: 'teacher@guc.edu.eg' }))) }));
  t.mock.method(Schedule, 'find', filter => { assert.equal(String(filter['courses.offering']), ids.offering); return query(state.schedules); });
  t.mock.method(ScheduleTemplate, 'find', filter => { assert.equal(String(filter['courses.offering']), ids.offering); return query(state.templates); });
  t.mock.method(StudentProfile, 'find', () => query(settings.students || [{ _id: ids.student, major: 'CS', currentSemester: 5 }]));
  t.mock.method(CourseOffering, 'exists', () => query(settings.duplicate ? { _id: ids.otherOffering } : null));
  t.mock.method(CourseOffering, 'find', filter => {
    const values = filter._id.$in ? [new CourseOffering(state.stored), ...state.others].filter(doc => filter._id.$in.includes(String(doc._id))) :
      state.others.filter(doc => String(doc.term) === String(filter.term) && String(doc._id) !== String(filter._id.$ne));
    return query(values);
  });
  t.mock.method(CourseOffering.prototype, 'save', async function(options) {
    assert.equal(options.session, session);
    if (settings.retry) throw Object.assign(new Error('Transient write conflict'), { retryTransaction: true });
    if (settings.saveError) throw settings.saveError;
    this.__v = (this.__v || 0) + 1;
    state.stored = this.toObject(); state.saves++;
    return this;
  });
  t.mock.method(CourseOffering.prototype, 'populate', async function() {
    assert.equal(this.$session(), null, 'Response population must not reuse the ended transaction session');
    this.course = new Course({ _id: this.course, courseCode: 'CSEN 501', title: 'Data Base I', credits: 6, courseType: 'Core' });
    this.term = new AcademicTerm({ _id: this.term, year: 2026, season: 'Winter', termCode: 'WIN2026' });
    return this;
  });
  const app = createApp({ secret: 'course-offering-update-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    state,
    async update(body, slotId, offeringId = ids.offering) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/course-offerings/${offeringId}${slotId ? '/slots/' + slotId : ''}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Origin: 'http://localhost:5173', Cookie: 'guc_session=' + 'a'.repeat(64) },
        body: JSON.stringify(body)
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('single-slot capacity update preserves assignments, identity, other groups and publication', async t => {
  const api = await endpoint(t);
  const before = JSON.parse(JSON.stringify(api.state.stored));
  const { status, body } = await api.update(patch({ maxCapacity: 40 }), 'lecture');
  assert.equal(status, 200, body.message);
  assert.equal(body.offering.slots[0].maxCapacity, 40);
  assert.equal(body.offering.slots[0].assignedCount, 5);
  assert.equal(body.offering.slots[0].remainingCapacity, 35);
  assert.equal(body.offering.slots[0].slotId, 'lecture');
  assert.deepEqual(JSON.parse(JSON.stringify(api.state.stored.slots.slice(1))), before.slots.slice(1));
  assert.equal(body.offering.isPublished, false);
  assert.equal(body.offering.__v, 1);
  assert.deepEqual(api.state.locks, [ids.term]);
  assert.equal(api.state.sessionEnds, 1);
});

test('capacity can equal assigned count', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ maxCapacity: 5 }), 'lecture');
  assert.equal(status, 200);
  assert.equal(body.offering.slots[0].remainingCapacity, 0);
});

test('capacity below assigned count is rejected without persisting changes', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ maxCapacity: 4 }), 'lecture');
  assert.equal(status, 409);
  assert.match(body.message, /5 assigned students/);
  assert.equal(api.state.stored.slots[0].maxCapacity, 30);
  assert.equal(api.state.saves, 0);
  assert.equal(api.state.sessionEnds, 1);
});

test('valid multi-meeting time/room edit preserves the shared seat count', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ meetings: [meeting('Tuesday', '08:00', 'D'), meeting('Thursday', '08:00', 'D')] }), 'lecture');
  assert.equal(status, 200, body.message);
  assert.equal(body.offering.slots[0].meetings.length, 2);
  assert.equal(body.offering.slots[0].assignedCount, 5);
});

test('legacy single-meeting fields are accepted for a single-meeting group', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ day: 'Tuesday', room: 'D' }), 'lecture');
  assert.equal(status, 200);
  assert.equal(body.offering.slots[0].meetings[0].day, 'Tuesday');
  assert.equal(body.offering.slots[0].meetings[0].room, 'D');
});

test('room overlap against another offering in the same term is rejected', async t => {
  const api = await endpoint(t, { others: [other()] });
  const { status, body } = await api.update(patch({ meetings: [meeting('Saturday', '12:00', ' z ', '14:00')] }), 'lecture');
  assert.equal(status, 409);
  assert.match(body.message, /Room conflict/);
  assert.equal(api.state.saves, 0);
});

test('instructor overlap is rejected even when rooms differ', async t => {
  const api = await endpoint(t, { others: [other({ instructor: ids.instructor })] });
  const { status, body } = await api.update(patch({ meetings: [meeting('Saturday', '12:00', 'A', '14:00')] }), 'lecture');
  assert.equal(status, 409);
  assert.match(body.message, /Instructor conflict/);
});

test('overlapping groups within the edited offering are rejected', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ meetings: [meeting('Sunday', '08:00', 'B')] }), 'lecture');
  assert.equal(status, 409);
  assert.match(body.message, /Room conflict/);
});

test('a clash in another academic term does not block an edit', async t => {
  const api = await endpoint(t, { others: [other({ instructor: ids.instructor, term: ids.otherTerm })] });
  assert.equal((await api.update(patch({ meetings: [meeting('Saturday', '12:00', 'Z', '14:00')] }), 'lecture')).status, 200);
});

test('adjacent meetings do not clash', async t => {
  const api = await endpoint(t, { others: [other({ instructor: ids.instructor })] });
  assert.equal((await api.update(patch({ meetings: [meeting('Saturday', '10:00', 'Z', '12:00')] }), 'lecture')).status, 200);
});

for (const template of [false, true]) {
  test(`student ${template ? 'template' : 'processed schedule'} clash is rejected even with different rooms/instructors`, async t => {
    const api = await endpoint(t, { others: [other()], ...(template ? { templates: [record(true)] } : { schedules: [record()] }) });
    const { status, body } = await api.update(patch({ meetings: [meeting('Saturday', '12:00', 'D', '14:00')] }), 'lecture');
    assert.equal(status, 409);
    assert.match(body.message, /student schedule or standard schedule template/);
    assert.equal(api.state.saves, 0);
  });
}

test('metadata update preserves publication and assigned slots', async t => {
  const offering = base(); offering.isPublished = true;
  const api = await endpoint(t, { offering });
  const { status, body } = await api.update(patch({ section: '2', eligibleGroups: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }] }));
  assert.equal(status, 200, body.message);
  assert.equal(body.offering.section, '2');
  assert.equal(body.offering.isPublished, true);
  assert.equal(body.offering.eligibleGroups.length, 2);
  assert.equal(body.offering.slots[0].assignedCount, 5);
});

test('eligibility edits retain progressed advising students in their earlier course cohort', async t => {
  const api = await endpoint(t, { schedules: [record()], students: [{ _id: ids.student, major: 'CS', currentSemester: 7, studentType: 'Advising' }] });
  t.mock.method(Course, 'findById', () => ({ select: () => ({ session: async () => ({ _id: ids.course, recommendedSemester: 5 }) }) }));
  const result = await api.update(patch({ eligibleGroups: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 5 }] }));
  assert.equal(result.status, 200, result.body.message); assert.equal(api.state.saves, 1);
});

test('bulk update changes a group without resetting IDs or counts', async t => {
  const api = await endpoint(t);
  const slots = api.state.stored.slots.map(slot => ({ slotId: slot.slotId, type: slot.type, groupNumber: slot.groupNumber, maxCapacity: 40, meetings: slot.meetings }));
  const { status, body } = await api.update(patch({ slots }));
  assert.equal(status, 200, body.message);
  assert.ok(body.offering.slots.every(slot => slot.maxCapacity === 40 && slot.assignedCount === 5));
});

test('new valid instructor can be assigned to offering and group', async t => {
  const api = await endpoint(t);
  const { status, body } = await api.update(patch({ instructors: [ids.instructor, ids.otherInstructor] }));
  assert.equal(status, 200, body.message);
  assert.equal(body.offering.instructors.length, 2);
});

test('inactive or missing new instructor is rejected', async t => {
  const api = await endpoint(t, { invalidInstructor: true });
  assert.equal((await api.update(patch({ instructors: [ids.instructor, ids.otherInstructor] }))).status, 400);
  assert.equal(api.state.saves, 0);
});

test('course/term relinking is blocked with assigned students', async t => {
  const api = await endpoint(t);
  assert.equal((await api.update(patch({ term: ids.otherTerm }))).status, 409);
  assert.equal(api.state.saves, 0);
});

test('an unassigned, unreferenced offering can move to another course/term', async t => {
  const offering = base(); offering.slots.forEach(slot => { slot.assignedCount = 0; });
  const api = await endpoint(t, { offering });
  const { status, body } = await api.update(patch({ course: ids.otherCourse, term: ids.otherTerm }));
  assert.equal(status, 200, body.message);
  assert.equal(body.offering.term._id, ids.otherTerm);
  assert.equal(body.offering.course._id, ids.otherCourse);
  assert.deepEqual(api.state.locks, [ids.term, ids.otherTerm]);
});

test('referenced offering cannot move even if its stored assigned count is zero', async t => {
  const offering = base(); offering.slots.forEach(slot => { slot.assignedCount = 0; });
  const api = await endpoint(t, { offering, templates: [record(true)] });
  assert.equal((await api.update(patch({ term: ids.otherTerm }))).status, 409);
});

for (const template of [false, true]) {
  test(`eligibility changes cannot exclude an assigned ${template ? 'template' : 'student'}`, async t => {
    const api = await endpoint(t, template ? { templates: [record(true)] } : { schedules: [record()] });
    assert.equal((await api.update(patch({ eligibleGroups: [{ major: 'DMET', semester: 5 }] }))).status, 409);
    assert.equal(api.state.saves, 0);
  });
}

test('stale editor is rejected before saving', async t => {
  const api = await endpoint(t);
  assert.equal((await api.update({ expectedVersion: 99, section: '2' })).status, 409);
  assert.equal(api.state.saves, 0);
});

test('a concurrent assignment during transaction retry causes stale editor rejection', async t => {
  const api = await endpoint(t, { retry: true });
  const { status, body } = await api.update(patch({ maxCapacity: 40 }), 'lecture');
  assert.equal(status, 409);
  assert.match(body.message, /changed/);
  assert.equal(api.state.stored.slots[0].assignedCount, 7);
  assert.equal(api.state.stored.slots[0].maxCapacity, 30);
  assert.equal(api.state.saves, 0);
});

test('save-time optimistic concurrency errors produce a reload message', async t => {
  const api = await endpoint(t, { saveError: Object.assign(new Error('changed'), { name: 'VersionError' }) });
  assert.equal((await api.update(patch({ maxCapacity: 40 }), 'lecture')).status, 409);
});

test('a standalone MongoDB receives a clear replica-set requirement', async t => {
  const api = await endpoint(t, { transactionError: Object.assign(new Error('Transaction numbers are only allowed on a replica set member'), { code: 20 }) });
  const { status, body } = await api.update(patch({ maxCapacity: 40 }), 'lecture');
  assert.equal(status, 503);
  assert.match(body.message, /replica set/);
  assert.equal(api.state.sessionEnds, 1);
});

for (const role of ['Student', 'Advisor', 'Coordinator']) {
  test(`${role} cannot update offerings or slots`, async t => {
    const api = await endpoint(t, { role });
    assert.equal((await api.update(patch({ section: '2' }))).status, 403);
    assert.equal((await api.update(patch({ maxCapacity: 40 }), 'lecture')).status, 403);
    assert.equal(api.state.transactionCalls, 0);
  });
}

test('anonymous users cannot update offerings', async t => {
  const api = await endpoint(t, { loggedIn: false });
  assert.equal((await api.update(patch({ section: '2' }))).status, 401);
});

for (const [name, changes, slotId, expected] of [
  ['missing version', { section: '2' }, null, 400],
  ['no changes', patch({}), null, 400],
  ['publication edit', patch({ isPublished: true }), null, 400],
  ['assigned count edit', patch({ assignedCount: 0 }), 'lecture', 400],
  ['negative capacity', patch({ maxCapacity: -1 }), 'lecture', 400],
  ['fractional capacity', patch({ maxCapacity: 4.5 }), 'lecture', 400],
  ['invalid times', patch({ meetings: [meeting('Saturday', '14:00', 'A', '12:00')] }), 'lecture', 400],
  ['overlapping meetings in a group', patch({ meetings: [meeting(), meeting('Saturday', '09:00', 'B', '11:00')] }), 'lecture', 400],
  ['assigned component type change', patch({ type: 'Lab' }), 'lecture', 409],
  ['unknown slot', patch({ maxCapacity: 40 }), 'missing', 404],
  ['group deletion via update', patch({ slots: [] }), null, 400],
  ['missing term', patch({ term: 'bad-id' }), null, 400]
]) {
  test(`rejects ${name}`, async t => {
    const api = await endpoint(t);
    const { status, body } = await api.update(changes, slotId);
    assert.equal(status, expected, body.message);
    assert.equal(api.state.saves, 0);
  });
}

test('a missing offering returns 404', async t => {
  const api = await endpoint(t, { missingOffering: true });
  assert.equal((await api.update(patch({ section: '2' }))).status, 404);
});

test('duplicate target course/term is rejected', async t => {
  const api = await endpoint(t, { duplicate: true });
  assert.equal((await api.update(patch({ section: '2' }))).status, 409);
});
