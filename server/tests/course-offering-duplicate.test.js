const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const AcademicTerm = require('../models/AcademicTerm');
const AuthSession = require('../models/AuthSession');
const User = require('../models/User');
const createApp = require('../app');

const ids = { source: '111111111111111111111111', target: '222222222222222222222222',
  course: '333333333333333333333333', duplicate: '444444444444444444444444',
  instructor: '555555555555555555555555', sourceOffering: '666666666666666666666666', existing: '777777777777777777777777' };
const person = { _id: ids.instructor, fullName: 'Dr Test', email: 'teacher@guc.edu.eg' };
const course = { _id: ids.course, courseCode: 'CSEN501', title: 'Database I' };
const otherCourse = { _id: ids.duplicate, courseCode: 'CSEN502', title: 'Theory of Computation' };
const clone = value => structuredClone(value);
const query = value => ({ session() { return this; }, select() { return this; }, sort() { return this; }, populate() { return this; },
  lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });

function offering(courseRecord = course, term = ids.source, offeringId = ids.sourceOffering) {
  return { _id: offeringId, course: clone(courseRecord), term, section: '2', isPublished: true, instructors: [clone(person)],
    eligibleGroups: [{ major: 'CS', semester: 5 }, { major: 'DMET', semester: 3 }],
    slots: [
      { slotId: 'original-lecture', type: 'Lecture', groupNumber: 2, maxCapacity: 30, assignedCount: 17, remainingCapacity: 13,
        day: 'Monday', startTime: '08:00', endTime: '09:00', room: 'H1', instructor: clone(person) },
      { slotId: 'original-tutorial', type: 'Tutorial', groupNumber: 3, maxCapacity: 25, assignedCount: 5,
        meetings: [{ day: 'Tuesday', startTime: '10:00', endTime: '11:00', room: 'C2', instructor: clone(person) },
          { day: 'Thursday', startTime: '10:00', endTime: '11:00', room: 'C2' }] },
      { slotId: 'original-lab', type: 'Lab', groupNumber: 4, maxCapacity: 0, assignedCount: 0,
        meetings: [{ day: 'Wednesday', startTime: '12:00', endTime: '13:00', room: 'Lab1' }] }
    ], __v: 7, createdAt: '2020-01-01', enrolledStudents: ['do-not-copy'], activityHistory: ['do-not-copy'] };
}

async function endpoint(t, settings = {}) {
  const sourceTerm = { _id: ids.source, year: 2025, season: settings.season || 'Winter', termCode: 'W2025', termStart: '2025-01-01', termEnd: '2025-05-01' };
  const targetTerm = { _id: ids.target, year: 2026, season: 'Winter', termCode: 'W2026', termStart: '2026-09-01', termEnd: '2027-01-01' };
  const state = { source: settings.source || [offering(), offering(otherCourse, ids.source, '888888888888888888888888')],
    target: settings.target || [offering(otherCourse, ids.target, ids.existing)], saved: [], locks: [], ends: 0 };
  const session = { async withTransaction(work) {
    const snapshot = clone(state.target);
    try { return await work(); } catch (error) { state.target = snapshot; state.saved = []; throw error; }
  }, async endSession() { state.ends++; } };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(AuthSession, 'findOne', async () => settings.loggedIn === false ? null : { user: ids.instructor, authVersion: 0 });
  t.mock.method(User, 'findById', () => ({ select: async () => ({ ...person, email: settings.role === 'Student' ? 'student@student.guc.edu.eg' : person.email,
    role: settings.role || 'Administrator', accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true }) }));
  t.mock.method(AcademicTerm, 'findById', termId => query(settings.missing ? null : String(termId) === ids.source ? sourceTerm : targetTerm));
  t.mock.method(AcademicTerm, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session); assert.equal(update.$inc.schedulingRevision, 1); state.locks.push(String(filter._id));
    // Real lock writes also update timestamps; they must not invalidate the preview.
    (String(filter._id) === ids.source ? sourceTerm : targetTerm).updatedAt = new Date();
    return { matchedCount: settings.missing ? 0 : 1 };
  });
  t.mock.method(CourseOffering, 'find', filter => query(String(filter.term) === ids.source ? state.source : state.target));
  t.mock.method(CourseOffering, 'create', async (rows, options) => {
    assert.equal(options.session, session);
    if (settings.failSecond && state.saved.length) throw new Error('Persistence failed');
    const doc = new CourseOffering(rows[0]); await doc.validate();
    state.saved.push(doc.toJSON());
    const stored = doc.toObject(); stored.course = clone(state.source.find(s => String(s.course?._id) === String(stored.course)).course);
    state.target.push(stored);
    return [doc];
  });
  const app = createApp({ secret: 'duplication-test-secret-at-least-32-characters', rateLimit: false, origin: 'http://localhost:5173' });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { state, sourceTerm, targetTerm, async request(body, commit = false, headers = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/course-offerings/duplicate${commit ? '' : '/preview'}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GUC-Portal', Cookie: 'guc_session=' + 'a'.repeat(64), ...headers }, body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() };
  } };
}
const selection = () => ({ sourceTerm: ids.source, targetTerm: ids.target });
async function commit(api) {
  const preview = await api.request(selection()); assert.equal(preview.status, 200, preview.body.message);
  return api.request({ ...selection(), previewToken: preview.body.previewToken }, true);
}

for (const season of ['Winter', 'Spring', 'Summer']) test(`copies a previous ${season} term as new unpublished drafts and skips existing courses`, async t => {
  const api = await endpoint(t, { season }); const sourceBefore = clone(api.state.source); const existingBefore = clone(api.state.target[0]);
  const preview = await api.request(selection());
  assert.equal(preview.status, 200); assert.equal(api.state.saved.length, 0); assert.equal(api.state.locks.length, 0);
  assert.deepEqual(preview.body.summary, { total: 2, toCopy: 1, skipped: 1, unavailable: 0, withConflicts: 1 });
  const result = await api.request({ ...selection(), previewToken: preview.body.previewToken }, true);
  assert.equal(result.status, 201, result.body.message); assert.equal(result.body.summary.copied, 1);
  assert.deepEqual(api.state.locks, [ids.source, ids.target]); assert.equal(api.state.ends, 1);
  const copy = api.state.saved[0];
  assert.equal(copy.isPublished, false); assert.equal(String(copy.term), ids.target); assert.equal(copy.section, '2');
  assert.deepEqual(copy.instructors.map(String), [ids.instructor]);
  assert.deepEqual(copy.eligibleGroups.map(g => [g.major, g.semester]), [['CS', 5], ['DMET', 3]]);
  assert.deepEqual(copy.slots.map(s => [s.type, s.groupNumber, s.maxCapacity]), [['Lecture', 2, 30], ['Tutorial', 3, 25], ['Lab', 4, 0]]);
  assert.deepEqual(JSON.parse(JSON.stringify(copy.slots[0].meetings[0])), { day: 'Monday', startTime: '08:00', endTime: '09:00', room: 'H1', instructor: ids.instructor });
  assert.equal(String(copy.slots[0].instructor), ids.instructor); assert.equal(copy.slots[1].meetings.length, 2);
  assert.equal(String(copy.slots[1].meetings[0].instructor), ids.instructor);
  for (const slot of copy.slots) { assert.equal(slot.assignedCount, 0); assert.equal(slot.remainingCapacity, slot.maxCapacity); assert(!sourceBefore[0].slots.some(s => s.slotId === slot.slotId)); }
  assert.equal(copy.slots.reduce((sum, slot) => sum + slot.remainingCapacity, 0), 55); assert.equal(copy.enrolledStudents, undefined); assert.equal(copy.activityHistory, undefined);
  assert.notEqual(copy.createdAt, '2020-01-01'); assert.notEqual(copy.__v, 7);
  assert.deepEqual(api.state.source, sourceBefore); assert.deepEqual(api.state.target[0], existingBefore);
  assert(result.body.rows[0].createdOfferingId); assert.equal(result.body.rows[1].existingOfferingId, ids.existing);
  const again = await commit(api); assert.equal(again.status, 201); assert.equal(again.body.summary.copied, 0); assert.equal(api.state.saved.length, 1);
});

test('flags room and instructor clashes within the batch as well as with target offerings', async t => {
  const api = await endpoint(t, { target: [] });
  const preview = await api.request(selection());
  assert.equal(preview.body.summary.withConflicts, 2);
  for (const row of preview.body.rows) { assert(row.conflicts.some(c => c.type === 'Room' && c.resource === 'H1')); assert(row.conflicts.some(c => c.type === 'Instructor')); }
  const result = await commit(api); assert.equal(result.status, 201); assert.equal(result.body.summary.copied, 2);
});

test('adjacent meetings and meetings on different days do not conflict', async t => {
  const source = [offering(), offering(otherCourse, ids.source, '888888888888888888888888')];
  source[0].slots = [source[0].slots[0]]; source[1].slots = [source[1].slots[0]];
  source[1].slots[0].startTime = '09:00'; source[1].slots[0].endTime = '10:00';
  const api = await endpoint(t, { source, target: [] });
  assert.equal((await api.request(selection())).body.summary.withConflicts, 0);
  source[1].slots[0].day = 'Friday'; source[1].slots[0].startTime = '08:00';
  assert.equal((await api.request(selection())).body.summary.withConflicts, 0);
});

test('copies unpublished source offerings too and permits an empty source preview', async t => {
  const api = await endpoint(t, { source: [offering()], target: [] }); api.state.source[0].isPublished = false;
  assert.equal((await commit(api)).body.summary.copied, 1);
  api.state.source = []; assert.equal((await api.request(selection())).body.summary.total, 0);
});

for (const mutate of [
  api => { api.state.source[0].slots[0].maxCapacity++; },
  api => { api.state.target.push(offering(course, ids.target, '999999999999999999999999')); },
  api => { api.targetTerm.termStart = '2026-08-01'; }
]) test('rejects a changed source or target after preview without writing copies', async t => {
  const api = await endpoint(t); const preview = await api.request(selection()); mutate(api);
  const result = await api.request({ ...selection(), previewToken: preview.body.previewToken }, true);
  assert.equal(result.status, 409); assert.match(result.body.message, /changed since the preview/); assert.equal(api.state.saved.length, 0);
});

test('rolls back the entire batch if a later copy fails', async t => {
  const api = await endpoint(t, { target: [], failSecond: true });
  const result = await commit(api); assert.equal(result.status, 500); assert.equal(api.state.saved.length, 0); assert.equal(api.state.target.length, 0);
});

for (const role of ['Coordinator', 'Advisor', 'Student']) test(`${role} cannot preview or duplicate`, async t => {
  const api = await endpoint(t, { role });
  assert.equal((await api.request(selection())).status, 403);
  assert.equal((await api.request({ ...selection(), previewToken: 'a'.repeat(64) }, true)).status, 403);
  assert.equal(api.state.saved.length, 0);
});
test('anonymous access and foreign origins are rejected', async t => {
  const api = await endpoint(t, { loggedIn: false }); assert.equal((await api.request(selection())).status, 401);
});
test('foreign-origin writes are rejected before duplication', async t => {
  const api = await endpoint(t); assert.equal((await api.request(selection(), false, { Origin: 'https://other.example' })).status, 403); assert.equal(api.state.saved.length, 0);
});

for (const body of [null, [], {}, { ...selection(), sourceTerm: 'bad' }, { ...selection(), targetTerm: ids.source },
  { ...selection(), isPublished: true }]) test('rejects invalid selections and system-controlled inputs', async t => {
  const api = await endpoint(t); assert.equal((await api.request(body)).status, 400); assert.equal(api.state.saved.length, 0);
});
test('requires a preview token to commit', async t => { const api = await endpoint(t); assert.equal((await api.request(selection(), true)).status, 400); });
test('rejects missing and non-previous terms', async t => {
  const api = await endpoint(t); api.sourceTerm.termStart = '2027-01-01'; assert.equal((await api.request(selection())).status, 400);
});
test('rejects missing term references', async t => { const api = await endpoint(t, { missing: true }); assert.equal((await api.request(selection())).status, 404); });
test('previews valid offerings alongside unavailable catalogue records and only copies valid offerings', async t => {
  const api = await endpoint(t, { target: [] }); api.state.source[1].course = null;
  const before = clone(api.state.source);
  const preview = await api.request(selection());
  assert.equal(preview.status, 200); assert.equal(preview.body.summary.toCopy, 1); assert.equal(preview.body.summary.unavailable, 1);
  const missing = preview.body.rows[1]; assert.equal(missing.action, 'Unavailable'); assert.equal(missing.sourceOfferingId, before[1]._id);
  assert.match(missing.issue, /will not be copied/); assert.equal(api.state.saved.length, 0);
  const result = await api.request({ ...selection(), previewToken: preview.body.previewToken }, true);
  assert.equal(result.status, 201); assert.equal(result.body.summary.copied, 1); assert.equal(result.body.summary.unavailable, 1);
  assert.match(result.body.message, /unavailable.*excluded/);
  assert.equal(api.state.saved.length, 1); assert.equal(String(api.state.saved[0].course), ids.course);
  assert.equal(result.body.rows[1].createdOfferingId, undefined); assert.deepEqual(api.state.source, before);
});
test('an entirely unavailable source returns an explanatory preview without creating invalid copies', async t => {
  const api = await endpoint(t); for (const source of api.state.source) source.course = null;
  const preview = await api.request(selection());
  assert.equal(preview.status, 200); assert.equal(preview.body.summary.toCopy, 0); assert.equal(preview.body.summary.unavailable, 2);
  assert(preview.body.rows.every(row => row.action === 'Unavailable'));
  assert.equal((await commit(api)).body.summary.copied, 0); assert.equal(api.state.saved.length, 0);
});
test('a catalogue reference disappearing after preview requires a fresh preview', async t => {
  const api = await endpoint(t); const preview = await api.request(selection()); api.state.source[0].course = null;
  const result = await api.request({ ...selection(), previewToken: preview.body.previewToken }, true);
  assert.equal(result.status, 409); assert.equal(api.state.saved.length, 0);
});
