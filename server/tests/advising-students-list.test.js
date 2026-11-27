const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');
const { Request } = require('../models/Request');
const createApp = require('../app');

const ids = {
  user: '333333333333333333333333',
  otherAdvisor: '444444444444444444444444',
  term: '222222222222222222222222'
};
const oid = value => new mongoose.Types.ObjectId(value);

function row(index, overrides = {}) {
  return {
    _id: oid(String(index).padStart(24, 'a')),
    studentId: `64-${String(10000 + index)}`,
    user: { _id: oid(String(index).padStart(24, 'b')), fullName: `Student ${index}`, email: `s${index}@student.guc.edu.eg` },
    lastUpdate: new Date('2026-10-01T10:00:00.000Z'),
    ...overrides
  };
}

async function endpoint(t, { role = 'Advisor', loggedIn = true, term = { _id: oid(ids.term), termCode: 'W2026', year: 2026, season: 'Winter' }, rows = [] } = {}) {
  const pipelines = [];
  const finds = [];
  const requestQueries = [];
  t.mock.method(AuthSession, 'findOne', async () => loggedIn ? { user: ids.user, authVersion: 0 } : null);
  t.mock.method(User, 'findById', () => ({
    select: async () => ({ _id: oid(ids.user), fullName: 'Dr. Sarah Smith',
      email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
      role, accountStatus: 'Active', authVersion: 0, inAdvisingSystem: true })
  }));
  t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term }));
  // Apply the search (REQ 51) and filter (REQ 52) stages to the sample rows so tests check real matching.
  t.mock.method(StudentProfile, 'aggregate', async pipeline => {
    pipelines.push(pipeline);
    const search = pipeline.find(stage => stage.$match?.$or)?.$match.$or;
    const value = (row, path) => path.split('.').reduce((current, part) => current?.[part], row);
    const { _id: id, assignedAdvisor, major, advisingReasons } = pipeline[0].$match;
    const status = pipeline.find(stage => stage.$match?.$expr)?.$match.$expr.$eq[1];
    const pending = pipeline.find(stage => stage.$lookup?.as === 'pendingRequest')?.$lookup.pipeline[0].$match.$expr.$and;
    const pendingType = pending?.find(condition => condition.$eq[0] === '$requestType').$eq[1];
    const matches = rows.filter(row => (!id || String(row._id) === String(id)) &&
      (!search || search.some(condition => Object.entries(condition).every(([path, pattern]) => pattern.test(value(row, path) ?? '')))) &&
      (!assignedAdvisor || String(row.advisor?._id) === String(assignedAdvisor)) &&
      (!major || row.major === major) && (!advisingReasons || (row.advisingReasons || []).includes(advisingReasons)) &&
      (!status || (row.schedule?.status ?? 'Not Started') === status) &&
      (!pendingType || (row.pendingRequests || []).some(request => request.status === 'Pending' && request.requestType === pendingType)));
    return pipeline.at(-1).$count === 'total' && matches.length ? [{ total: matches.length }] : matches;
  });
  t.mock.method(Request, 'find', query => ({ select: () => ({ sort: () => ({ lean: async () => {
    requestQueries.push(query);
    return (rows.find(row => String(row._id) === String(query.student))?.pendingRequests || [])
      .filter(request => request.status === query.status);
  } }) }) }));
  t.mock.method(StudentProfile, 'distinct', async field => field === 'major' ? ['DMET', 'Computer Science', null]
    : [oid(ids.otherAdvisor), null]);
  t.mock.method(User, 'find', query => ({ select: () => ({ sort: async () => {
    finds.push(query);
    return [{ _id: oid(ids.user), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' },
      { _id: oid(ids.otherAdvisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' }];
  } }) }));

  const app = createApp({ secret: 'advising-students-list-test-secret-at-least-32-characters', rateLimit: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return {
    pipelines, finds, requestQueries,
    async request(query = '', path = '') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/advising-students${path}${query}`, {
        headers: { Cookie: 'guc_session=' + 'a'.repeat(64) }
      });
      return { status: response.status, body: await response.json() };
    }
  };
}

test('advisor sees every advising student, including those assigned to other advisors', async t => {
  const rows = [
    row(1, { advisor: { _id: oid(ids.user), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' },
      schedule: { status: 'ReadyForReview', updatedAt: new Date('2026-10-05T09:30:00.000Z') }, blockingStep: 'Student review' }),
    row(2, { advisor: { _id: oid(ids.otherAdvisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' } }),
    row(3)
  ];
  const api = await endpoint(t, { rows });
  const result = await api.request();

  assert.equal(result.status, 200);
  assert.deepEqual(result.body.term, { termCode: 'W2026', year: 2026, season: 'Winter' });
  assert.equal(result.body.students.length, 3);
  assert.equal(result.body.nextCursor, null);

  const match = api.pipelines[0][0].$match;
  assert.deepEqual(match, { studentType: 'Advising' }, 'list must not be restricted to the logged-in advisor');

  const [own, other, unassigned] = result.body.students;
  assert.deepEqual(own, {
    id: String(rows[0]._id), studentId: '64-10001', fullName: 'Student 1', email: 's1@student.guc.edu.eg',
    assignedAdvisor: { id: ids.user, fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' },
    workflowStatus: 'ReadyForReview', blockingStep: 'Student review', lastUpdatedAt: '2026-10-05T09:30:00.000Z'
  });
  assert.equal(other.assignedAdvisor.fullName, 'Hassan Ali');
  assert.equal(other.workflowStatus, 'Not Started');
  assert.equal(other.blockingStep, null);
  assert.equal(other.lastUpdatedAt, '2026-10-01T10:00:00.000Z');
  assert.equal(unassigned.assignedAdvisor, null);
});

test('workflow status is read from the current-term schedule', async t => {
  const api = await endpoint(t);
  await api.request();
  const scheduleLookup = api.pipelines[0].find(stage => stage.$lookup?.from === 'schedules').$lookup;
  assert.deepEqual(scheduleLookup.pipeline[0].$match.$expr.$and[1], { $eq: ['$term', oid(ids.term)] });
});

test('the list is paginated by student ID', async t => {
  const rows = Array.from({ length: 26 }, (_, index) => row(index + 1));
  const api = await endpoint(t, { rows });
  const first = await api.request();
  assert.equal(first.status, 200);
  assert.equal(first.body.students.length, 25);
  assert.equal(first.body.nextCursor, '64-10025');

  await api.request('?cursor=64-10025');
  assert.deepEqual(api.pipelines[1][0].$match, { studentType: 'Advising', studentId: { $gt: '64-10025' } });
});

test('advising count covers every page and uses the search and selected filters', async t => {
  const rows = Array.from({ length: 27 }, (_, index) => row(index + 1, {
    major: 'DMET', schedule: { status: 'PendingApproval' },
    pendingRequests: [{ requestType: 'ExtraHour', status: 'Pending' }]
  }));
  const api = await endpoint(t, { rows: [...rows, row(28, { major: 'DMET' })] });
  const result = await api.request('?countOnly=true&cursor=64-10025&search=Student&major=DMET&scheduleStatus=PendingApproval&pendingRequestType=ExtraHour');
  assert.deepEqual(result, { status: 200, body: { total: 27 } });
  const [pipeline] = api.pipelines;
  assert.deepEqual(pipeline[0].$match, { studentType: 'Advising', major: 'DMET' });
  assert.equal(pipeline.some(stage => stage.$limit || stage.$sort || stage.$lookup?.as === 'advisor'), false);
  assert.deepEqual(pipeline.at(-1), { $count: 'total' });
  assert.deepEqual((await api.request('?countOnly=true&search=Nobody')).body, { total: 0 });
});

test('an empty list is returned when there are no advising students', async t => {
  const api = await endpoint(t);
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.students, []);
  assert.equal(result.body.nextCursor, null);
});

test('without a current term every workflow is not started', async t => {
  const api = await endpoint(t, { term: null, rows: [row(1, { lastUpdate: undefined })] });
  const result = await api.request();
  assert.equal(result.status, 200);
  assert.equal(result.body.term, null);
  assert.equal(result.body.students[0].workflowStatus, 'Not Started');
  assert.equal(result.body.students[0].lastUpdatedAt, null);
});

for (const query of ['?cursor=abc', '?cursor=64-1234', '?filter=x', '?cursor=64-10001&cursor=64-10002',
  '?search=a&search=b', `?search=${'a'.repeat(101)}`]) {
  test(`invalid list query is rejected: ${query}`, async t => {
    const api = await endpoint(t);
    const result = await api.request(query);
    assert.equal(result.status, 400);
    assert.equal(api.pipelines.length, 0);
  });
}

for (const role of ['Coordinator', 'Administrator', 'Student']) {
  test(`${role.toLowerCase()} cannot view the advisor advising-student list`, async t => {
    const api = await endpoint(t, { role });
    const result = await api.request();
    assert.equal(result.status, 403);
  });
}

test('anonymous users cannot view advising students', async t => {
  const api = await endpoint(t, { loggedIn: false });
  const result = await api.request();
  assert.equal(result.status, 401);
});

// REQ 51: search advising students by student ID, full name or GUC email.
const searchRows = () => [
  row(1, { studentId: '64-12345', user: { _id: oid('b'.repeat(24)), fullName: 'Karim Hassan', email: 'karim.advising@student.guc.edu.eg' },
    advisor: { _id: oid(ids.otherAdvisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' } }),
  row(2, { studentId: '64-10005', user: { _id: oid('c'.repeat(24)), fullName: 'Mariam Adel', email: 'mariam.advising@student.guc.edu.eg' } }),
  row(3, { studentId: '61-20001', user: { _id: oid('d'.repeat(24)), fullName: 'Omar Karim', email: 'omar.k@student.guc.edu.eg' },
    advisor: { _id: oid(ids.user), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' } })
];
const names = result => result.body.students.map(student => student.fullName);

for (const [label, search, expected] of [
  ['full student ID', '64-12345', ['Karim Hassan']],
  ['partial student ID', '64-1', ['Karim Hassan', 'Mariam Adel']],
  ['full name', 'Mariam Adel', ['Mariam Adel']],
  ['partial name in any case', 'kArIm', ['Karim Hassan', 'Omar Karim']],
  ['GUC email', 'mariam.advising@student.guc.edu.eg', ['Mariam Adel']],
  ['GUC email in upper case', 'OMAR.K@STUDENT.GUC.EDU.EG', ['Omar Karim']],
  ['surrounding whitespace', '  64-10005  ', ['Mariam Adel']]
]) {
  test(`search by ${label} returns the matching advising students`, async t => {
    const api = await endpoint(t, { rows: searchRows() });
    const result = await api.request('?search=' + encodeURIComponent(search));
    assert.equal(result.status, 200);
    assert.deepEqual(names(result), expected);
  });
}

test('search covers students assigned to other advisors and keeps the REQ 50 columns', async t => {
  const api = await endpoint(t, { rows: searchRows() });
  const result = await api.request('?search=karim.advising');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.students[0].assignedAdvisor, { id: ids.otherAdvisor, fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' });
  assert.equal(result.body.students[0].workflowStatus, 'Not Started');
  assert.deepEqual(api.pipelines[0][0].$match, { studentType: 'Advising' }, 'search must stay limited to advising students only');
});

test('search with no matching student returns an empty list', async t => {
  const api = await endpoint(t, { rows: searchRows() });
  const result = await api.request('?search=99-99999');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.students, []);
  assert.equal(result.body.nextCursor, null);
});

test('regular-expression characters are searched literally', async t => {
  const api = await endpoint(t, { rows: searchRows() });
  for (const search of ['.*', 'Karim|Mariam', '(']) {
    const result = await api.request('?search=' + encodeURIComponent(search));
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.students, [], search);
  }
});

test('an empty search returns the full advising student list', async t => {
  const api = await endpoint(t, { rows: searchRows() });
  for (const query of ['?search=', '?search=%20%20']) {
    const result = await api.request(query);
    assert.equal(result.status, 200);
    assert.equal(result.body.students.length, 3);
  }
  assert.ok(api.pipelines.every(pipeline => !pipeline.some(stage => stage.$match?.$or)));
});

test('search results are paginated with the same student ID cursor', async t => {
  const api = await endpoint(t, { rows: searchRows() });
  const result = await api.request('?search=karim&cursor=64-10000');
  assert.equal(result.status, 200);
  assert.deepEqual(api.pipelines[0][0].$match, { studentType: 'Advising', studentId: { $gt: '64-10000' } });
});

test('coordinators cannot use the advisor advising-student search', async t => {
  const api = await endpoint(t, { role: 'Coordinator', rows: searchRows() });
  const result = await api.request('?search=karim');
  assert.equal(result.status, 403);
});

// REQ 52: filter advising students by Advisor, major, advising reason, schedule status and pending-request type.
const sarah = { _id: oid(ids.user), fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' };
const hassan = { _id: oid(ids.otherAdvisor), fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' };
const filterRows = () => [
  row(1, { user: { _id: oid('b'.repeat(24)), fullName: 'Layla Ahmed', email: 'layla@student.guc.edu.eg' }, advisor: sarah,
    major: 'Computer Science', advisingReasons: ['Probation'] }),
  row(2, { user: { _id: oid('c'.repeat(24)), fullName: 'Karim Hassan', email: 'karim@student.guc.edu.eg' }, advisor: hassan,
    major: 'Computer Science', advisingReasons: ['MultipleFailures', 'Probation'], schedule: { status: 'Draft' },
    pendingRequests: [{ requestType: 'MandatoryRemoval', status: 'Pending' }] }),
  row(3, { user: { _id: oid('d'.repeat(24)), fullName: 'Salma Nabil', email: 'salma@student.guc.edu.eg' }, advisor: sarah,
    major: 'DMET', advisingReasons: ['Transfer'], schedule: { status: 'ReadyForReview' },
    pendingRequests: [{ requestType: 'ExtraHour', status: 'Pending' }, { requestType: 'SlotChange', status: 'Approved' }] }),
  row(4, { user: { _id: oid('e'.repeat(24)), fullName: 'Mariam Adel', email: 'mariam@student.guc.edu.eg' },
    major: 'Computer Science', advisingReasons: ['UnattendedCourses'] })
];
const query = params => '?' + new URLSearchParams(params);

for (const [label, params, expected] of [
  ['my assigned students (Advisor filter set to myself)', { advisor: ids.user }, ['Layla Ahmed', 'Salma Nabil']],
  ['another advisor', { advisor: ids.otherAdvisor }, ['Karim Hassan']],
  ['major', { major: 'DMET' }, ['Salma Nabil']],
  ['advising reason', { advisingReason: 'Probation' }, ['Layla Ahmed', 'Karim Hassan']],
  ['schedule status', { scheduleStatus: 'Draft' }, ['Karim Hassan']],
  ['schedule status Not Started (no current-term schedule)', { scheduleStatus: 'Not Started' }, ['Layla Ahmed', 'Mariam Adel']],
  ['pending-request type', { pendingRequestType: 'ExtraHour' }, ['Salma Nabil']],
  ['request type that is not pending', { pendingRequestType: 'SlotChange' }, []],
  ['advisor and advising reason combined', { advisor: ids.user, advisingReason: 'Probation' }, ['Layla Ahmed']],
  ['major, status and pending request combined', { major: 'Computer Science', scheduleStatus: 'Draft', pendingRequestType: 'MandatoryRemoval' }, ['Karim Hassan']],
  ['filters with no matching student', { advisor: ids.otherAdvisor, major: 'DMET' }, []],
  ['filters combined with the REQ 51 search', { advisor: ids.user, search: 'salma' }, ['Salma Nabil']],
  ['search that the filters exclude', { advisor: ids.otherAdvisor, search: 'salma' }, []],
  ['cleared (empty) filter values', { advisor: '', major: '', advisingReason: '', scheduleStatus: '', pendingRequestType: '' },
    ['Layla Ahmed', 'Karim Hassan', 'Salma Nabil', 'Mariam Adel']]
]) {
  test(`filter by ${label}`, async t => {
    const api = await endpoint(t, { rows: filterRows() });
    const result = await api.request(query(params));
    assert.equal(result.status, 200);
    assert.deepEqual(names(result), expected);
  });
}

test('filters keep the list limited to advising students and keep the REQ 50 columns', async t => {
  const api = await endpoint(t, { rows: filterRows() });
  const result = await api.request(query({ advisor: ids.otherAdvisor }));
  assert.equal(api.pipelines[0][0].$match.studentType, 'Advising');
  assert.deepEqual(result.body.students[0].assignedAdvisor, { id: ids.otherAdvisor, fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' });
  assert.equal(result.body.students[0].workflowStatus, 'Draft');
});

test('pending requests are read from the current term', async t => {
  const api = await endpoint(t, { rows: filterRows() });
  await api.request(query({ pendingRequestType: 'ExtraHour' }));
  const lookup = api.pipelines[0].find(stage => stage.$lookup?.as === 'pendingRequest').$lookup;
  assert.equal(lookup.from, 'requests');
  assert.deepEqual(lookup.pipeline[0].$match.$expr.$and.slice(1, 3), [{ $eq: ['$term', oid(ids.term)] }, { $eq: ['$status', 'Pending'] }]);
});

test('filtered results are paginated with the student ID cursor', async t => {
  const api = await endpoint(t, { rows: filterRows() });
  const result = await api.request(query({ major: 'DMET', cursor: '64-10001' }));
  assert.equal(result.status, 200);
  assert.deepEqual(api.pipelines[0][0].$match, { studentType: 'Advising', studentId: { $gt: '64-10001' }, major: 'DMET' });
});

for (const params of [{ advisor: 'abc' }, { advisingReason: 'Bogus' }, { scheduleStatus: 'SwapCompleted' },
  { pendingRequestType: 'WholeSwap' }, { major: 'x'.repeat(101) }, { major: '   ' }]) {
  test(`invalid filter is rejected: ${JSON.stringify(params).slice(0, 60)}`, async t => {
    const api = await endpoint(t, { rows: filterRows() });
    const result = await api.request(query(params));
    assert.equal(result.status, 400);
    assert.equal(api.pipelines.length, 0);
  });
}

test('a repeated filter is rejected', async t => {
  const api = await endpoint(t, { rows: filterRows() });
  const result = await api.request('?major=DMET&major=Computer%20Science');
  assert.equal(result.status, 400);
});

test('filter options come from the advising data and models', async t => {
  const api = await endpoint(t);
  const result = await api.request('', '/filters');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.advisors.map(advisor => advisor.fullName), ['Dr. Sarah Smith', 'Hassan Ali']);
  assert.deepEqual(result.body.majors, ['Computer Science', 'DMET']);
  assert.deepEqual(result.body.advisingReasons, ['Probation', 'MultipleFailures', 'UnattendedCourses', 'UndeclaredMajor', 'Transfer']);
  assert.deepEqual(result.body.scheduleStatuses, ['Not Started', 'Draft', 'ReadyForReview', 'ChangeRequestPending', 'PendingApproval',
    'AwaitingPaymentChoice', 'Deferred', 'ReadyToProcess', 'Processed', 'Reopened']);
  assert.deepEqual(result.body.pendingRequestTypes, ['SlotChange', 'ExtraHour', 'MandatoryRemoval', 'ExitExam']);
  // The logged-in advisor is always offered, so "My assigned students" can be chosen.
  assert.deepEqual(api.finds[0].$or[1]._id.$in.map(String), [ids.otherAdvisor, ids.user]);
});

for (const role of ['Coordinator', 'Student']) {
  test(`${role.toLowerCase()} cannot read the advisor filter options`, async t => {
    const api = await endpoint(t, { role });
    const result = await api.request('', '/filters');
    assert.equal(result.status, 403);
  });
}

// REQ 53: open an advising student selected from the displayed results.
const detailRows = () => filterRows().map(student => student.user.fullName === 'Karim Hassan' ? { ...student,
  currentSemester: 5, academicStanding: 'Probation', blockingStep: 'Advisor draft schedule',
  schedule: { status: 'Draft', updatedAt: new Date('2026-10-05T09:30:00.000Z') },
  pendingRequests: [{ _id: oid('f'.repeat(24)), requestType: 'MandatoryRemoval', status: 'Pending', submittedAt: new Date('2026-10-06T08:00:00.000Z') }] }
  : student);
const karimId = () => String(detailRows()[1]._id);

test('an advisor opens the advising details of a student assigned to another advisor', async t => {
  const api = await endpoint(t, { rows: detailRows() });
  const result = await api.request('', '/' + karimId());
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.term, { termCode: 'W2026', year: 2026, season: 'Winter' });
  assert.deepEqual(result.body.student, {
    id: karimId(), studentId: '64-10002', fullName: 'Karim Hassan', email: 'karim@student.guc.edu.eg',
    assignedAdvisor: { id: ids.otherAdvisor, fullName: 'Hassan Ali', email: 'hassan.ali@guc.edu.eg' },
    workflowStatus: 'Draft', blockingStep: 'Advisor draft schedule', lastUpdatedAt: '2026-10-05T09:30:00.000Z',
    major: 'Computer Science', currentSemester: 5, academicStanding: 'Probation', advisingReasons: ['MultipleFailures', 'Probation'],
    pendingRequests: [{ id: 'f'.repeat(24), type: 'MandatoryRemoval', submittedAt: '2026-10-06T08:00:00.000Z' }]
  });
  assert.deepEqual(api.pipelines[0][0].$match, { studentType: 'Advising', _id: oid(karimId()) });
  assert.deepEqual(api.requestQueries[0], { student: oid(karimId()), term: oid(ids.term), status: 'Pending' });
});

test('advising details use the same derived status as the list for a student without a schedule', async t => {
  const api = await endpoint(t, { rows: detailRows() });
  const mariam = detailRows()[3];
  const result = await api.request('', '/' + String(mariam._id));
  assert.equal(result.status, 200);
  assert.equal(result.body.student.workflowStatus, 'Not Started');
  assert.equal(result.body.student.assignedAdvisor, null);
  assert.equal(result.body.student.currentSemester, null);
  assert.equal(result.body.student.academicStanding, null);
  assert.deepEqual(result.body.student.pendingRequests, []);
});

test('without a current term the details have no pending requests', async t => {
  const api = await endpoint(t, { term: null, rows: detailRows() });
  const result = await api.request('', '/' + karimId());
  assert.equal(result.status, 200);
  assert.equal(result.body.term, null);
  assert.deepEqual(result.body.student.pendingRequests, []);
  assert.equal(api.requestQueries.length, 0);
});

test('a student that is not an advising student (or no longer exists) is not found', async t => {
  const api = await endpoint(t, { rows: detailRows() });
  const result = await api.request('', '/' + '9'.repeat(24));
  assert.equal(result.status, 404);
  assert.equal(api.pipelines[0][0].$match.studentType, 'Advising');
});

test('an invalid advising student id is rejected', async t => {
  const api = await endpoint(t, { rows: detailRows() });
  const result = await api.request('', '/not-an-id');
  assert.equal(result.status, 400);
  assert.equal(api.pipelines.length, 0);
});

for (const role of ['Coordinator', 'Administrator', 'Student']) {
  test(`${role.toLowerCase()} cannot open the advisor advising details`, async t => {
    const api = await endpoint(t, { role, rows: detailRows() });
    const result = await api.request('', '/' + karimId());
    assert.equal(result.status, 403);
  });
}

test('anonymous users cannot open advising details', async t => {
  const api = await endpoint(t, { loggedIn: false, rows: detailRows() });
  const result = await api.request('', '/' + karimId());
  assert.equal(result.status, 401);
});

test('the advising list response is unchanged by the details fields', async t => {
  const api = await endpoint(t, { rows: detailRows() });
  const result = await api.request();
  assert.deepEqual(Object.keys(result.body.students[1]),
    ['id', 'studentId', 'fullName', 'email', 'assignedAdvisor', 'workflowStatus', 'blockingStep', 'lastUpdatedAt']);
  assert.equal(api.pipelines[0].at(-1).$project.major, undefined);
});
