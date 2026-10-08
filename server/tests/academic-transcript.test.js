const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicHistory = require('../models/AcademicHistory');
const StudentProfile = require('../models/StudentProfile');
const createApp = require('../app');

const oid = value => new mongoose.Types.ObjectId(value);
const ids = { user: '333333333333333333333333', student: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: '444444444444444444444444' };

function query(value) {
  const chain = { then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
  for (const method of ['populate', 'select', 'sort', 'lean']) chain[method] = () => chain;
  return chain;
}

const course = (n, code, title, credits) => ({ _id: oid(String(n).padStart(24, 'c')), courseCode: code, title, credits });
const intro = course(1, 'CSEN102', 'Introduction to Computer Science', 6);
const maths = course(2, 'MATH103', 'Maths', 8);
const programming = course(3, 'CSEN202', 'Introduction to Computer Programming', 6);
const german = course(4, 'DE101', 'German 1', 4);
const structures = course(5, 'CSEN301', 'Data Structures and Algorithms', 6);

const term = (n, year, season, start) => ({ _id: oid(String(n).padStart(24, 'e')), termCode: `${season[0]}${year}`, year, season, termStart: new Date(start) });
const winter24 = term(1, 2024, 'Winter', '2024-09-01');
const spring24 = term(2, 2024, 'Spring', '2025-02-01');
const summer24 = term(3, 2024, 'Summer', '2025-06-15');
const winter25 = term(4, 2025, 'Winter', '2025-09-01');

const record = (n, courseDoc, termDoc, grade, resultStatus, attemptType = 'Regular', creditsEarned = resultStatus === 'Passed' ? courseDoc.credits : 0) =>
  ({ _id: oid(String(n).padStart(24, 'd')), course: courseDoc, term: termDoc, grade, resultStatus, attemptType, creditsEarned });
const sampleHistory = () => ({
  student: oid(ids.student), cumulativeGPA: 2.4, totalHoursCompleted: 30,
  // Deliberately unordered: the transcript follows the term order.
  records: [
    record(6, structures, winter25, 'F', 'Failed'),
    record(4, maths, spring24, 'B', 'Passed', 'FirstMakeup'),
    record(2, maths, spring24, 'F', 'Failed'),
    record(1, intro, winter24, 'A-', 'Passed'),
    record(3, programming, spring24, 'C+', 'Passed'),
    record(5, german, summer24, null, 'Unattended'),
    record(7, structures, winter25, 'C', 'Passed', 'SecondMakeup'),
    record(8, german, null, 'B', 'Passed')
  ]
});

const profile = (overrides = {}) => ({ _id: oid(ids.student), studentId: '64-10008', studentType: 'Advising',
  faculty: 'Media Engineering & Technology', major: 'Computer Science', currentSemester: 4,
  user: { _id: oid(ids.user), fullName: 'Transcript Student' },
  assignedAdvisor: { _id: oid(ids.advisor), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' }, ...overrides });

async function endpoint(t, { role = 'Advisor', loggedIn = true, student = profile(), history = sampleHistory() } = {}) {
  const studentQueries = [];
  const historyQueries = [];
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: oid(ids.user), fullName: 'Signed In User',
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(StudentProfile, 'findOne', filter => {
    studentQueries.push(filter);
    const matches = student && (!filter.studentType || filter.studentType === student.studentType) &&
      (!filter._id || String(filter._id) === String(student._id)) && (!filter.user || String(filter.user) === String(student.user._id));
    return query(matches ? student : null);
  });
  t.mock.method(AcademicHistory, 'findOne', filter => {
    historyQueries.push(filter);
    return query(history && String(filter.student) === String(history.student) ? history : null);
  });

  const app = createApp({ secret: 'academic-transcript-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    studentQueries, historyQueries,
    async request(path) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/academic-history${path}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

const student = '/students/' + ids.student;

test('the year selector lists only the academic years the student attended, newest first', async t => {
  const api = await endpoint(t);
  const result = await api.request(student + '/transcripts');
  assert.equal(result.status, 200);
  assert.deepEqual(api.studentQueries[0], { _id: ids.student, studentType: 'Advising' });
  assert.deepEqual(api.historyQueries[0], { student: oid(ids.student) });
  assert.deepEqual(result.body.years, [2025, 2024], 'a record without a term belongs to no academic year');
  assert.equal(result.body.student.studentId, '64-10008');
  assert.equal(result.body.student.fullName, 'Transcript Student');
});

test('a year transcript lists its Winter, Spring and Summer results with makeup sittings where applicable', async t => {
  const api = await endpoint(t);
  const result = await api.request(student + '/transcripts/2024');
  assert.equal(result.status, 200);
  assert.equal(result.body.year, 2024);
  assert.deepEqual(result.body.years, [2025, 2024]);
  assert.deepEqual(result.body.terms.map(item => item.term), [
    { termCode: 'W2024', year: 2024, season: 'Winter' },
    { termCode: 'S2024', year: 2024, season: 'Spring' },
    { termCode: 'S2024', year: 2024, season: 'Summer' }
  ]);
  const [winter, spring, summer] = result.body.terms;
  assert.deepEqual(winter, { term: winter.term, creditHoursEarned: 6, sittings: [{ attemptType: 'Regular', results: [
    { id: String(oid('1'.padStart(24, 'd'))), courseCode: 'CSEN102', title: 'Introduction to Computer Science', creditHours: 6,
      grade: 'A-', resultStatus: 'Passed', creditsEarned: 6 }] }] });
  // The failed regular attempt and its first-makeup pass are both on the transcript.
  assert.deepEqual(spring.sittings.map(sitting => [sitting.attemptType, sitting.results.map(item => `${item.courseCode} ${item.grade} ${item.resultStatus}`)]), [
    ['Regular', ['CSEN202 C+ Passed', 'MATH103 F Failed']],
    ['FirstMakeup', ['MATH103 B Passed']]
  ]);
  assert.equal(spring.creditHoursEarned, 14);
  assert.deepEqual(summer.sittings, [{ attemptType: 'Regular', results: [{ id: String(oid('5'.padStart(24, 'd'))),
    courseCode: 'DE101', title: 'German 1', creditHours: 4, grade: null, resultStatus: 'Unattended', creditsEarned: 0 }] }]);
  assert.equal(summer.creditHoursEarned, 0);
});

test('each academic year returns only its own records', async t => {
  const api = await endpoint(t);
  const result = await api.request(student + '/transcripts/2025');
  assert.equal(result.status, 200);
  assert.equal(result.body.terms.length, 1);
  assert.equal(result.body.terms[0].term.season, 'Winter');
  assert.deepEqual(result.body.terms[0].sittings.map(sitting => [sitting.attemptType, sitting.results.map(item => item.grade)]),
    [['Regular', ['F']], ['SecondMakeup', ['C']]]);
  assert.equal(result.body.terms[0].creditHoursEarned, 6);
});

test('invalid and unattended academic years are refused', async t => {
  const api = await endpoint(t);
  for (const year of ['abc', '20245', '24', '2024.5']) {
    const result = await api.request(student + '/transcripts/' + year);
    assert.equal(result.status, 400, year);
    assert.equal(result.body.message, 'Choose a valid academic year (for example, 2025).');
  }
  const unattended = await api.request(student + '/transcripts/2023');
  assert.equal(unattended.status, 404);
  assert.equal(unattended.body.message, 'No transcript exists for academic year 2023. Choose one of the attended academic years.');
});

test('a student without graded records has no attended years and no transcripts', async t => {
  const api = await endpoint(t, { history: null });
  const years = await api.request(student + '/transcripts');
  assert.equal(years.status, 200);
  assert.deepEqual(years.body.years, []);
  assert.equal((await api.request(student + '/transcripts/2024')).status, 404);
});

test('an advising student views only their own transcript', async t => {
  const api = await endpoint(t, { role: 'Student' });
  const own = await api.request('/me/transcripts/2024');
  assert.equal(own.status, 200);
  assert.deepEqual(api.studentQueries[0], { user: oid(ids.user) });
  assert.deepEqual((await api.request('/me/transcripts')).body.years, [2025, 2024]);
  const other = await api.request(student + '/transcripts/2024');
  assert.equal(other.status, 403);
  assert.equal(other.body.message, 'You may view only your own academic transcript.');
});

test('Coordinators may view any advising student transcript; others cannot', async t => {
  const coordinator = await endpoint(t, { role: 'Coordinator' });
  assert.equal((await coordinator.request(student + '/transcripts/2025')).status, 200);
  assert.equal((await coordinator.request('/me/transcripts')).status, 403, 'staff have no personal transcript');

  t.mock.restoreAll();
  const nonAdvising = await endpoint(t, { student: profile({ studentType: 'Normal' }) });
  assert.equal((await nonAdvising.request(student + '/transcripts')).status, 404);
  assert.equal((await nonAdvising.request('/students/not-an-id/transcripts/2024')).status, 400);

  t.mock.restoreAll();
  const normal = await endpoint(t, { role: 'Student', student: profile({ studentType: 'Normal' }) });
  assert.equal((await normal.request('/me/transcripts')).status, 403);

  t.mock.restoreAll();
  const admin = await endpoint(t, { role: 'Administrator' });
  assert.equal((await admin.request(student + '/transcripts/2024')).status, 403);

  t.mock.restoreAll();
  const signedOut = await endpoint(t, { loggedIn: false });
  assert.equal((await signedOut.request('/me/transcripts/2024')).status, 401);
});
