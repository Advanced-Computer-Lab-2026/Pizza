const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const AcademicHistory = require('../models/AcademicHistory');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const Course = require('../models/Course');
const createApp = require('../app');
const { MandatoryRemovalRequest } = require('../models/Request');

const oid = value => new mongoose.Types.ObjectId(value);
const ids = { user: '333333333333333333333333', student: 'aaaaaaaaaaaaaaaaaaaaaaaa', advisor: '444444444444444444444444' };

// Mongoose query doubles: chainable populate/select/sort/lean calls that resolve to a value.
function query(value, calls = []) {
  const chain = {
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject)
  };
  for (const method of ['populate', 'select', 'sort', 'lean']) chain[method] = (...args) => { calls.push([method, ...args]); return chain; };
  return chain;
}

const course = (n, code, title, credits, major, semester, season, prerequisites = []) =>
  ({ _id: oid(String(n).padStart(24, 'c')), courseCode: code, title, credits, major, recommendedSemester: semester,
    offeringSeason: season, prerequisites });
const intro = course(1, 'CSEN102', 'Introduction to Computer Science', 6, 'MET', 1, 'Winter');
const maths = course(2, 'MATH103', 'Maths', 8, 'MET', 1, 'Winter');
const programming = course(3, 'CSEN202', 'Introduction to Computer Programming', 6, 'MET', 2, 'Spring', [intro]);
const dataStructures = course(4, 'CSEN301', 'Data Structures and Algorithms', 6, 'MET', 3, 'Winter', [intro, programming]);
const theory = course(5, 'CSEN502', 'Theory of Computation', 6, 'Computer Science', 5, 'Winter', [programming]);
const graphics = course(6, 'DMET502', 'Computer Graphics', 6, 'DMET', 5, 'Winter', [programming, dataStructures]);
const catalogue = [theory, graphics, dataStructures, programming, maths, intro];

const winter = { _id: oid('111111111111111111111111'), termCode: 'W2025', year: 2025, season: 'Winter', termStart: new Date('2025-09-01') };
const spring = { _id: oid('111111111111111111111112'), termCode: 'S2026', year: 2026, season: 'Spring', termStart: new Date('2026-02-01') };
const current = { _id: oid('222222222222222222222222'), termCode: 'W2026', year: 2026, season: 'Winter' };

const sampleHistory = () => ({
  student: oid(ids.student), cumulativeGPA: 2.1, totalHoursCompleted: 14,
  records: [
    // Out of order on purpose: completed courses are listed oldest term first.
    { course: maths, term: spring, grade: 'C', creditsEarned: 8, attemptType: 'FirstMakeup', resultStatus: 'Passed', completionDate: new Date('2026-07-10') },
    { course: intro, term: winter, grade: 'B+', creditsEarned: 6, attemptType: 'Regular', resultStatus: 'Passed', completionDate: new Date('2026-01-20') },
    { course: maths, term: winter, grade: 'F', creditsEarned: 0, attemptType: 'Regular', resultStatus: 'Failed', completionDate: new Date('2026-01-20') },
    { course: programming, term: spring, grade: 'F', creditsEarned: 0, attemptType: 'Regular', resultStatus: 'Failed', completionDate: new Date('2026-06-20') }
  ]
});

function studentProfile(overrides = {}) {
  return { _id: oid(ids.student), studentId: '64-10007', studentType: 'Advising', faculty: 'Media Engineering & Technology',
    major: 'Computer Science', currentSemester: 3, user: { _id: oid(ids.user), fullName: 'Advising Student' },
    assignedAdvisor: { _id: oid(ids.advisor), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' }, ...overrides };
}

async function endpoint(t, {
  role = 'Advisor',
  loggedIn = true,
  student = studentProfile(),
  history = sampleHistory(),
  term = current,
  schedule = {
    status: 'Processed',
    term: current._id,
    courses: [{ course: dataStructures, category: 'Regular' }]
  },
  approvedRemovals = []
} = {}) {
  const studentQueries = [];
  const historyQueries = [];
  const scheduleQueries = [];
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
  t.mock.method(AcademicHistory, 'findOne', filter => { historyQueries.push(filter); return query(history); });
  t.mock.method(MandatoryRemovalRequest, 'find', () => query(approvedRemovals));
  t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term }));
  t.mock.method(Schedule, 'findOne', filter => { scheduleQueries.push(filter); return query(schedule); });
  t.mock.method(Course, 'find', () => query(catalogue));

  const app = createApp({ secret: 'academic-history-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    studentQueries, historyQueries, scheduleQueries,
    async request(path) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/academic-history${path}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('an Advisor views an advising student history organized into completed, current and remaining courses', async t => {
  const api = await endpoint(t);
  const result = await api.request('/students/' + ids.student);

  assert.equal(result.status, 200);
  assert.deepEqual(api.studentQueries[0], { _id: ids.student, studentType: 'Advising' });
  assert.deepEqual(result.body.student, { id: ids.student, studentId: '64-10007', fullName: 'Advising Student',
    major: 'Computer Science', currentSemester: 3, assignedAdvisor: { fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' } });
  assert.equal(result.body.gpa, 2.1);
  assert.equal(result.body.completedHours, 14);

  // REQ 61: the failed Programming course is mandatory,
// but Maths is excluded because the student later passed it.
assert.deepEqual(
  result.body.mandatoryCourseCandidates.map(candidate => ({
    courseCode: candidate.courseCode,
    isMandatory: candidate.isMandatory,
    approvedRemoval: candidate.approvedRemoval,
    attempts: candidate.attempts.map(attempt => attempt.resultStatus)
  })),
  [{
    courseCode: 'CSEN202',
    isMandatory: true,
    approvedRemoval: false,
    attempts: ['Failed']
  }]
);

  // Completed: passed courses only, with their grade; the makeup pass replaces the failed Maths attempt.
  assert.deepEqual(result.body.completedCourses, [
    { id: String(intro._id), courseCode: 'CSEN102', title: 'Introduction to Computer Science', creditHours: 6, grade: 'B+',
      attemptType: 'Regular', term: { termCode: 'W2025', year: 2025, season: 'Winter' }, completedAt: '2026-01-20T00:00:00.000Z' },
    { id: String(maths._id), courseCode: 'MATH103', title: 'Maths', creditHours: 8, grade: 'C',
      attemptType: 'FirstMakeup', term: { termCode: 'S2026', year: 2026, season: 'Spring' }, completedAt: '2026-07-10T00:00:00.000Z' }
  ]);

  // Current: the processed current-term schedule's courses.
  assert.deepEqual(api.scheduleQueries[0], { student: oid(ids.student), term: current._id });
  assert.deepEqual(result.body.current, { term: { termCode: 'W2026', year: 2026, season: 'Winter' }, scheduleStatus: 'Processed',
    courses: [{ id: String(dataStructures._id), courseCode: 'CSEN301', title: 'Data Structures and Algorithms', creditHours: 6 }],
    totalCreditHours: 6 });

  // Remaining: faculty-wide MET courses plus the student's own major, minus completed and current courses.
  // The failed course stays remaining; another major's course (DMET502) is not part of this program.
  assert.deepEqual(result.body.remainingCourses, [
    { id: String(programming._id), courseCode: 'CSEN202', title: 'Introduction to Computer Programming', creditHours: 6,
      offeringSeason: 'Spring', recommendedSemester: 2,
      prerequisites: [{ id: String(intro._id), courseCode: 'CSEN102', title: 'Introduction to Computer Science' }] },
    { id: String(theory._id), courseCode: 'CSEN502', title: 'Theory of Computation', creditHours: 6,
      offeringSeason: 'Winter', recommendedSemester: 5,
      prerequisites: [{ id: String(programming._id), courseCode: 'CSEN202', title: 'Introduction to Computer Programming' }] }
  ]);
});

test('REQ 61: failed and unattended courses are mandatory unless an approved removal applies', async t => {
  const history = sampleHistory();

  history.records.push(
    {
      course: theory,
      term: winter,
      grade: 'U',
      creditsEarned: 0,
      attemptType: 'Regular',
      resultStatus: 'Unattended',
      completionDate: new Date('2026-01-20')
    },
    {
      course: graphics,
      term: winter,
      grade: 'U',
      creditsEarned: 0,
      attemptType: 'Regular',
      resultStatus: 'Unattended',
      completionDate: new Date('2026-01-20')
    }
  );

  const api = await endpoint(t, {
    history,
    approvedRemovals: [
      {
        student: oid(ids.student),
        course: programming._id,
        term: current._id,
        status: 'Approved'
      },
      {
        student: oid(ids.student),
        course: graphics._id,
        term: current._id,
        status: 'Pending'
      }
    ]
  });

  const result = await api.request('/students/' + ids.student);

  assert.equal(result.status, 200);

  assert.deepEqual(
    result.body.mandatoryCourseCandidates.map(candidate => ({
      courseCode: candidate.courseCode,
      isMandatory: candidate.isMandatory,
      approvedRemoval: candidate.approvedRemoval,
      attempts: candidate.attempts.map(attempt => attempt.resultStatus)
    })),
    [
      {
        courseCode: 'CSEN202',
        isMandatory: false,
        approvedRemoval: true,
        attempts: ['Failed']
      },
      {
        courseCode: 'CSEN502',
        isMandatory: true,
        approvedRemoval: false,
        attempts: ['Unattended']
      },
      {
        courseCode: 'DMET502',
        isMandatory: true,
        approvedRemoval: false,
        attempts: ['Unattended']
      }
    ]
  );

  assert.ok(
    !result.body.mandatoryCourseCandidates.some(candidate => candidate.courseCode === 'MATH103'),
    'a course passed later must not be a mandatory candidate'
  );
});

test('a Coordinator may view any advising student, including one assigned to another advisor or none', async t => {
  const api = await endpoint(t, { role: 'Coordinator', student: studentProfile({ assignedAdvisor: null, major: 'DMET' }) });
  const result = await api.request('/students/' + ids.student);
  assert.equal(result.status, 200);
  assert.equal(result.body.student.assignedAdvisor, null);
  assert.deepEqual(result.body.remainingCourses.map(course => course.courseCode), ['CSEN202', 'DMET502']);
});

test('an advising student views only their own academic history', async t => {
  const api = await endpoint(t, { role: 'Student' });
  const own = await api.request('/me');
  assert.equal(own.status, 200);
  assert.deepEqual(api.studentQueries[0], { user: oid(ids.user) });
  assert.equal(own.body.student.studentId, '64-10007');

  const other = await api.request('/students/' + ids.student);
  assert.equal(other.status, 403);
  assert.equal(other.body.message, 'You may view only your own academic history.');
});

test('normal students, Administrators and signed-out users cannot view academic histories', async t => {
  const normal = await endpoint(t, { role: 'Student', student: studentProfile({ studentType: 'Normal' }) });
  assert.equal((await normal.request('/me')).status, 403);

  t.mock.restoreAll();
  const admin = await endpoint(t, { role: 'Administrator' });
  assert.equal((await admin.request('/students/' + ids.student)).status, 403);
  assert.equal((await admin.request('/me')).status, 403);

  t.mock.restoreAll();
  const signedOut = await endpoint(t, { loggedIn: false });
  assert.equal((await signedOut.request('/students/' + ids.student)).status, 401);
});

test('staff have no personal academic history and only advising students can be opened', async t => {
  const api = await endpoint(t, { student: studentProfile({ studentType: 'Normal' }) });
  assert.equal((await api.request('/me')).status, 403);
  const invalid = await api.request('/students/not-an-id');
  assert.equal(invalid.status, 400);
  const normal = await api.request('/students/' + ids.student);
  assert.equal(normal.status, 404);
  assert.equal(normal.body.message, 'Advising student not found. Refresh the list and try again.');
});

test('a student without academic records has no completed courses and the whole program remaining', async t => {
  const api = await endpoint(t, { history: null, schedule: null });
  const result = await api.request('/students/' + ids.student);
  assert.equal(result.status, 200);
  assert.equal(result.body.gpa, null);
  assert.equal(result.body.completedHours, null);
  assert.deepEqual(result.body.completedCourses, []);
  assert.deepEqual(result.body.current, { term: { termCode: 'W2026', year: 2026, season: 'Winter' },
    scheduleStatus: 'Not Started', courses: [], totalCreditHours: 0 });
  assert.deepEqual(result.body.remainingCourses.map(course => course.courseCode), ['CSEN102', 'MATH103', 'CSEN202', 'CSEN301', 'CSEN502']);
});

test('draft schedules are not current registrations and missing terms are reported', async t => {
  const draft = await endpoint(t, { schedule: { status: 'Draft', term: current._id, courses: [{ course: dataStructures, category: 'Regular' }] } });
  const result = await draft.request('/students/' + ids.student);
  assert.equal(result.body.current.scheduleStatus, 'Draft');
  assert.deepEqual(result.body.current.courses, []);
  assert.ok(result.body.remainingCourses.some(course => course.courseCode === 'CSEN301'), 'a draft course is still remaining');

  t.mock.restoreAll();
  const noTerm = await endpoint(t, { term: null });
  const missing = await noTerm.request('/students/' + ids.student);
  assert.equal(missing.status, 200);
  assert.deepEqual(missing.body.current, { term: null, scheduleStatus: null, courses: [], totalCreditHours: 0 });
  assert.equal(noTerm.scheduleQueries.length, 0);
});

test('records whose course was removed from the catalogue are still listed', async t => {
  const history = sampleHistory();
  history.records = [{ course: null, term: winter, grade: 'A', creditsEarned: 4, attemptType: 'Regular', resultStatus: 'Passed' }];
  const api = await endpoint(t, { history });
  const result = await api.request('/students/' + ids.student);
  assert.equal(result.status, 200);
  assert.equal(result.body.completedCourses.length, 1);
  assert.equal(result.body.completedCourses[0].courseCode, null);
  assert.equal(result.body.completedCourses[0].grade, 'A');
  assert.equal(result.body.completedCourses[0].creditHours, 4);
});
