const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const mongoose = require('mongoose');

const User = require('../models/User');
const AuthSession = require('../models/AuthSession');
const StudentProfile = require('../models/StudentProfile');
const AcademicTerm = require('../models/AcademicTerm');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const AcademicHistory = require('../models/AcademicHistory');
const Schedule = require('../models/Schedule');
const ScheduleActivity = require('../models/ScheduleActivity');
const Notification = require('../models/Notification');
const { Request } = require('../models/Request');

const currentTerm = require('../utils/currentTerm');
const createApp = require('../app');

const ids = {
  student: '111111111111111111111111',
  otherStudent: '222222222222222222222222',
  studentUser: 'dddddddddddddddddddddddd',
  user: '333333333333333333333333',
  advisor: '444444444444444444444444',
  term: '555555555555555555555555',
  course1: '666666666666666666666666',
  course2: '777777777777777777777777',
  prerequisite: '888888888888888888888888',
  offering1: '999999999999999999999999',
  offering2: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  schedule: 'bbbbbbbbbbbbbbbbbbbbbbbb'
};

const session = {
  withTransaction: async work => work(session),
  endSession: async () => {}
};

function chain(value) {
  return {
    session() { return this; },
    select() { return this; },
    populate() { return this; },
    lean: async () => value,
    then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); }
  };
}

function course({
  id,
  code,
  title = code,
  prerequisites = []
}) {
  return {
    _id: id,
    courseCode: code,
    title,
    credits: 3,
    courseType: 'Core',
    major: 'Computer Science',
    prerequisites
  };
}

function offering({
  id,
  courseId,
  start = 8,
  eligible = true,
  published = true
}) {
  return {
    _id: id,
    course: courseId,
    term: ids.term,
    isPublished: published,
    eligibleGroups: eligible
      ? [{ major: 'Computer Science', semester: 5 }]
      : [{ major: 'Computer Science', semester: 3 }],
    slots: [{
      slotId: `L-${String(id).slice(-4)}`,
      type: 'Lecture',
      groupNumber: 1,
      maxCapacity: 20,
      assignedCount: 0,
      meetings: [{
        day: 'Saturday',
        startTime: `${String(start).padStart(2, '0')}:00`,
        endTime: `${String(start + 2).padStart(2, '0')}:00`,
        room: 'C7.301'
      }]
    }]
  };
}

function student({ studentType = 'Advising' } = {}) {
  return {
    _id: ids.student,
    studentId: '64-12345',
    user: ids.studentUser,
    studentType,
    faculty: 'Computer Science',
    major: 'Computer Science',
    currentSemester: 5,
    academicStanding: 'Good',
    assignedAdvisor: ids.advisor
  };
}

function term() {
  return {
    _id: ids.term,
    year: 2026,
    season: 'Fall',
    termCode: 'FAL2026',
    advisingDeadline: new Date('2099-12-31')
  };
}

function payload({
  courseId = ids.course1,
  offeringId = ids.offering1,
  expectedVersion
} = {}) {
  const body = {
    courses: [{
      course: courseId,
      offering: offeringId,
      lectureSlotId: `L-${String(offeringId).slice(-4)}`
    }]
  };

  if (expectedVersion !== undefined) {
    body.expectedVersion = expectedVersion;
  }

  return body;
}

async function endpoint(t, {
  role = 'Advisor',
  loggedIn = true,
  studentType = 'Advising',
  existingSchedule = null,
  offerings = null,
  courses = null,
  history = { records: [] }
} = {}) {
  const saved = [];
  const seatSaves = [];
  const notices = [];
  t.mock.method(ScheduleActivity, 'create', async () => []);
  t.mock.method(Notification, 'create', async (rows, options) => {
    assert.equal(options.session, session); notices.push(...rows); return rows;
  });

  t.mock.method(
    mongoose,
    'startSession',
    async () => session
  );

  t.mock.method(
    currentTerm,
    'getCurrentTerm',
    async () => term()
  );
  // The options route imports the resolver directly; mock its database lookup too.
  t.mock.method(AcademicTerm, 'findOne', () => ({ sort: async () => term() }));

  // saveAdvisingDraft() calls lockTerms(), which increments
  // AcademicTerm.schedulingRevision inside the transaction.
  t.mock.method(
    AcademicTerm,
    'updateOne',
    async (filter, update, options) => {
      assert.equal(String(filter._id), ids.term);
      assert.equal(update.$inc.schedulingRevision, 1);
      assert.equal(options.session, session);

      return {
        matchedCount: 1
      };
    }
  );

  t.mock.method(
    AuthSession,
    'findOne',
    async () =>
      loggedIn
        ? {
            user: ids.user,
            authVersion: 0
          }
        : null
  );

  t.mock.method(
    User,
    'findById',
    () => ({
      select: async () => ({
        _id: ids.user,
        email:
          role === 'Student'
            ? 'student@student.guc.edu.eg'
            : 'advisor@guc.edu.eg',
        role,
        accountStatus: 'Active',
        authVersion: 0,
        inAdvisingSystem: true
      })
    })
  );

  t.mock.method(
    StudentProfile,
    'findById',
    () => chain(student({ studentType }))
  );

  t.mock.method(
    AcademicTerm,
    'findById',
    () => chain(term())
  );

  const courseRows = courses || [
    course({
      id: ids.course1,
      code: 'CS305'
    }),
    course({
      id: ids.course2,
      code: 'CS306'
    }),
    course({
      id: ids.prerequisite,
      code: 'CS205'
    })
  ];

  t.mock.method(
    Course,
    'find',
    filter => chain(filter?._id?.$in ? courseRows.filter(c => filter._id.$in.map(String).includes(String(c._id))) : courseRows)
  );

  const offeringRows = offerings || [
    offering({
      id: ids.offering1,
      courseId: ids.course1,
      start: 8
    }),
    offering({
      id: ids.offering2,
      courseId: ids.course2,
      start: 11
    })
  ];

  t.mock.method(
    CourseOffering,
    'find',
    filter => {
      const rows = offeringRows.filter(o => (!filter.term || String(o.term) === String(filter.term)) &&
        (filter.isPublished === undefined || o.isPublished === filter.isPublished));
      const query = chain(rows);
      query.populate = () => chain(rows.map(o => ({ ...o, course: courseRows.find(c => String(c._id) === String(o.course)) })));
      return query;
    }
  );

  t.mock.method(CourseOffering, 'findById', id => {
    const row = offeringRows.find(o => String(o._id) === String(id));
    if (!row) return chain(null);
    const doc = { ...row, slots: structuredClone(row.slots), save: async () => { row.slots = structuredClone(doc.slots); seatSaves.push(String(id)); } };
    return chain(doc);
  });
  t.mock.method(Request, 'find', () => chain([]));

  t.mock.method(
    AcademicHistory,
    'findOne',
    () => chain(history)
  );

  t.mock.method(
    Schedule,
    'findOne',
    () => chain(existingSchedule)
  );

  t.mock.method(
    Schedule.prototype,
    'save',
    async function() {
      this._id =
        this._id ||
        new mongoose.Types.ObjectId(ids.schedule);

      this.updatedAt = new Date();

      saved.push(this);

      return this;
    }
  );

  t.mock.method(
    Schedule.prototype,
    'populate',
    async function() {
      return this;
    }
  );

  const app = createApp({
    secret: 'advising-draft-test-secret-at-least-32-characters',
    rateLimit: false
  });

  const server = app.listen(0, '127.0.0.1');

  await once(server, 'listening');

  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return {
    saved, seatSaves, notices,

    async options() {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/schedules/students/${ids.student}/draft-options`,
        { headers: { Cookie: 'guc_session=' + 'a'.repeat(64) } });
      return { status: response.status, body: await response.json() };
    },

    async request(body, action) {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/schedules/students/${ids.student}/draft${action ? '/'+action : ''}`,
        {
          method: action ? 'POST' : 'PUT',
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

test('advisor can create an advising draft schedule', async t => {
  const api = await endpoint(t);

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 200);
  assert.match(
    result.body.message,
    /saved successfully/i
  );
  assert.equal(
    result.body.schedule.status,
    'Draft'
  );
  assert.equal(
    result.body.schedule.version,
    1
  );
  assert.equal(
    result.body.schedule.courses.length,
    1
  );
  assert.equal(
    String(result.body.schedule.courses[0].course),
    ids.course1
  );
  assert.equal(api.saved.length, 1);
});

test('REQ60 saves either bachelor season without a course or seat reservation', async t => {
  const courses = [
    course({ id: ids.course1, code: 'CS501' }),
    { ...course({ id: ids.course2, code: 'CS401' }), recommendedSemester: 4 },
    course({ id: ids.prerequisite, code: 'RPW', title: 'Research Paper Writing' })
  ];
  const history = { records: [ids.course2, ids.prerequisite].map(course => ({ course, resultStatus: 'Passed' })) };
  const api = await endpoint(t, { courses, history });

  for (const season of ['Winter', 'Spring']) {
    const result = await api.request({ courses: [], bachelorSeason: season });
    assert.equal(result.status, 200, result.body.message);
    assert.equal(result.body.schedule.bachelorSeason, season);
    assert.equal(api.saved.at(-1).bachelorSeason, season);
    assert.deepEqual(result.body.schedule.courses, []);
  }
  assert.deepEqual(api.seatSaves, []);
  const companion = await api.request({ ...payload(), bachelorSeason: 'Winter' });
  assert.equal(companion.status, 409);
  assert.match(companion.body.message, /companion courses require extra-hours approval/i);
});

test('REQ60 rejects ineligible or invalid selections and omits the old project offering', async t => {
  const api = await endpoint(t, {
    courses: [course({ id: ids.course1, code: 'REQ60-BPROJ', title: 'Bachelor Project (REQ 60 test)' })]
  });
  const ineligible = await api.request({ courses: [], bachelorSeason: 'Spring' });
  assert.equal(ineligible.status, 409);
  assert.match(ineligible.body.message, /not eligible/i);
  assert.equal((await api.request({ courses: [], bachelorSeason: 'Summer' })).status, 400);
  const oldOffering = await api.request(payload());
  assert.equal(oldOffering.status, 409);
  assert.match(oldOffering.body.message, /set the bachelor project season/i);
  assert.deepEqual((await api.options()).body.offerings, []);
});

test('coordinator can create an advising draft schedule', async t => {
  const api = await endpoint(t, {
    role: 'Coordinator'
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 200);
  assert.equal(
    result.body.schedule.status,
    'Draft'
  );
  assert.equal(api.saved.length, 1);
});

for (const role of ['Student', 'Administrator']) {
  test(`${role} cannot edit advising drafts`, async t => {
    const api = await endpoint(t, {
      role
    });

    const result = await api.request(
      payload()
    );

    assert.equal(result.status, 403);
    assert.match(
      result.body.message,
      /only advisors and coordinators/i
    );
    assert.equal(api.saved.length, 0);
  });
}

test('anonymous users cannot edit advising drafts', async t => {
  const api = await endpoint(t, {
    loggedIn: false
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 401);
  assert.equal(api.saved.length, 0);
});

test('normal students cannot receive an advising draft', async t => {
  const api = await endpoint(t, {
    studentType: 'Normal'
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /only advising students/i
  );
  assert.equal(api.saved.length, 0);
});

test('unpublished offerings cannot be used', async t => {
  const unpublished = offering({
    id: ids.offering1,
    courseId: ids.course1
  });

  unpublished.isPublished = false;

  const api = await endpoint(t, {
    offerings: [unpublished]
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /only published/i
  );
  assert.equal(api.saved.length, 0);
});

test('ineligible offerings cannot be used', async t => {
  const api = await endpoint(t, {
    offerings: [
      offering({
        id: ids.offering1,
        courseId: ids.course1,
        eligible: false
      })
    ]
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /not eligible/i
  );
  assert.equal(api.saved.length, 0);
});

test('a course must match its selected offering', async t => {
  const api = await endpoint(t, {
    offerings: [
      offering({
        id: ids.offering1,
        courseId: ids.course2
      })
    ]
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /does not match/i
  );
  assert.equal(api.saved.length, 0);
});

test('duplicate courses are rejected', async t => {
  const api = await endpoint(t);

  const input = {
    courses: [
      {
        course: ids.course1,
        offering: ids.offering1,
        lectureSlotId:
          `L-${String(ids.offering1).slice(-4)}`
      },
      {
        course: ids.course1,
        offering: ids.offering2,
        lectureSlotId:
          `L-${String(ids.offering2).slice(-4)}`
      }
    ]
  };

  const result = await api.request(input);

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /cannot appear more than once/i
  );
  assert.equal(api.saved.length, 0);
});

test('timetable conflicts are rejected', async t => {
  const api = await endpoint(t, {
    offerings: [
      offering({
        id: ids.offering1,
        courseId: ids.course1,
        start: 8
      }),
      offering({
        id: ids.offering2,
        courseId: ids.course2,
        start: 9
      })
    ],
    courses: [
      course({
        id: ids.course1,
        code: 'CS305'
      }),
      course({
        id: ids.course2,
        code: 'CS306'
      })
    ]
  });

  const result = await api.request({
    courses: [
      {
        course: ids.course1,
        offering: ids.offering1,
        lectureSlotId:
          `L-${String(ids.offering1).slice(-4)}`
      },
      {
        course: ids.course2,
        offering: ids.offering2,
        lectureSlotId:
          `L-${String(ids.offering2).slice(-4)}`
      }
    ]
  });

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /conflict/i
  );
  assert.equal(api.saved.length, 0);
});

test('already passed courses cannot be placed in the draft', async t => {
  const api = await endpoint(t, {
    history: {
      records: [{
        course: ids.course1,
        resultStatus: 'Passed'
      }]
    }
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /already passed/i
  );
  assert.equal(api.saved.length, 0);
});

test('missing prerequisites are rejected', async t => {
  const api = await endpoint(t, {
    courses: [
      course({
        id: ids.course1,
        code: 'CS305',
        prerequisites: [ids.prerequisite]
      })
    ]
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /prerequisite/i
  );
  assert.equal(api.saved.length, 0);
});

test('updating a draft requires the current version', async t => {
  const existingSchedule = new Schedule({
    _id: ids.schedule,
    student: ids.student,
    term: ids.term,
    scheduleType: 'Advising',
    status: 'Draft',
    version: 2,
    courses: []
  });

  const api = await endpoint(t, {
    existingSchedule
  });

  const result = await api.request(
    payload()
  );

  assert.equal(result.status, 400);
  assert.match(
    result.body.message,
    /expected schedule version/i
  );
  assert.equal(api.saved.length, 0);
});

test('a draft can be updated with the correct version', async t => {
  const existingSchedule = new Schedule({
    _id: ids.schedule,
    student: ids.student,
    term: ids.term,
    scheduleType: 'Advising',
    status: 'Draft',
    version: 2,
    courses: []
  });

  const api = await endpoint(t, {
    existingSchedule
  });

  const result = await api.request(
    payload({
      expectedVersion: 2
    })
  );

  assert.equal(result.status, 200);
  assert.equal(
    result.body.schedule.status,
    'Draft'
  );
  assert.equal(
    result.body.schedule.version,
    3
  );
  assert.equal(api.saved.length, 1);
});

test('stale draft versions are rejected', async t => {
  const existingSchedule = new Schedule({
    _id: ids.schedule,
    student: ids.student,
    term: ids.term,
    scheduleType: 'Advising',
    status: 'Draft',
    version: 3,
    courses: []
  });

  const api = await endpoint(t, {
    existingSchedule
  });

  const result = await api.request(
    payload({
      expectedVersion: 2
    })
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /changed after you loaded it/i
  );
  assert.equal(api.saved.length, 0);
});

test('processed schedules cannot be edited as drafts', async t => {
  const existingSchedule = new Schedule({
    _id: ids.schedule,
    student: ids.student,
    term: ids.term,
    scheduleType: 'Advising',
    status: 'Processed',
    version: 1,
    courses: []
  });

  const api = await endpoint(t, {
    existingSchedule
  });

  const result = await api.request(
    payload({
      expectedVersion: 1
    })
  );

  assert.equal(result.status, 409);
  assert.match(
    result.body.message,
    /cannot be edited/i
  );
  assert.equal(api.saved.length, 0);
});

test('unsupported fields are rejected', async t => {
  const api = await endpoint(t);

  const input = payload();
  input.status = 'Processed';

  const result = await api.request(input);

  assert.equal(result.status, 400);
  assert.match(
    result.body.message,
    /unsupported fields/i
  );
  assert.equal(api.saved.length, 0);
});

function retakeFixture(resultStatus = 'Failed') {
  const repeatedCourse = { ...course({ id: ids.course1, code: 'MATH103' }), recommendedSemester: 1, offeringSeason: 'Fall' };
  const repeatedOffering = offering({ id: ids.offering1, courseId: ids.course1 });
  repeatedOffering.eligibleGroups = [{ major: 'CS', semester: 1 }];
  return { courses: [repeatedCourse], offerings: [repeatedOffering],
    history: { records: [{ course: ids.course1, resultStatus }] } };
}

for (const role of ['Advisor', 'Coordinator']) {
  for (const resultStatus of ['Failed', 'Unattended']) {
    test(`${role} can discover and save an earlier-semester ${resultStatus.toLowerCase()} retake`, async t => {
      const fixture = retakeFixture(resultStatus);
      const api = await endpoint(t, { ...fixture, role });
      const options = await api.options();
      assert.equal(options.status, 200);
      assert.deepEqual(options.body.offerings.map(o => o.course.courseCode), ['MATH103']);
      const result = await api.request(payload());
      assert.equal(result.status, 200);
      assert.equal(result.body.schedule.courses[0].category, 'Mandatory');
      assert.equal(fixture.offerings[0].slots[0].assignedCount, 1);
    });
  }
}

const excludedRetakes = [
  ['unpublished', f => { f.offerings[0].isPublished = false; }, /published/i],
  ['different major', f => { f.offerings[0].eligibleGroups[0].major = 'DMET'; }, /not eligible/i],
  ['unrelated semester group', f => { f.offerings[0].eligibleGroups[0].semester = 3; }, /not eligible/i],
  ['future curriculum semester', f => { f.courses[0].recommendedSemester = 7; f.offerings[0].eligibleGroups[0].semester = 7; }, /not eligible/i],
  ['wrong season', f => { f.courses[0].offeringSeason = 'Spring'; }, /season/i],
  ['unmet prerequisite', f => { f.courses[0].prerequisites = [ids.prerequisite]; }, /prerequisite/i],
  ['passed on makeup', f => { f.history.records.push({ course: ids.course1, resultStatus: 'Passed', attemptType: 'FirstMakeup' }); }, /not eligible|passed/i]
];
for (const [name, change, message] of excludedRetakes) {
  test(`retake exception still excludes ${name} offerings from discovery and saving`, async t => {
    const fixture = retakeFixture();
    change(fixture);
    const api = await endpoint(t, fixture);
    const options = await api.options();
    assert.equal(options.status, 200);
    assert.equal(options.body.offerings.length, 0);
    const result = await api.request(payload());
    assert.equal(result.status, 409);
    assert.match(result.body.message, message);
    assert.equal(api.saved.length, 0);
  });
}

test('mandatory retakes still consume the credit allowance', async t => {
  const fixture = retakeFixture();
  fixture.courses[0].credits = 31; // Semester 5 allowance is 30.
  const api = await endpoint(t, fixture);
  const result = await api.request(payload());
  assert.equal(result.status, 409);
  assert.match(result.body.message, /credit hours exceed/i);
  assert.equal(api.saved.length, 0);
});

test('mandatory retakes still require available seats', async t => {
  const fixture = retakeFixture();
  fixture.offerings[0].slots[0].assignedCount = 20;
  const api = await endpoint(t, fixture);
  const result = await api.request(payload());
  assert.equal(result.status, 409);
  assert.match(result.body.message, /seat availability/i);
  assert.equal(api.saved.length, 0);
});

test('non-mandatory courses cannot be saved before mandatory retakes', async t => {
  const fixture = retakeFixture();
  fixture.courses.push(course({ id: ids.course2, code: 'CS306' }));
  fixture.offerings.push(offering({ id: ids.offering2, courseId: ids.course2 }));
  const api = await endpoint(t, fixture);
  const result = await api.request(payload({ courseId: ids.course2, offeringId: ids.offering2 }));
  assert.equal(result.status, 409);
  assert.match(result.body.message, /mandatory courses first/i);
  assert.equal(api.saved.length, 0);
});

test('uncompleted earlier-semester courses remain available as a student progresses (REQ 70)', async t => {
  const fixture = retakeFixture(); fixture.history.records = [];
  const api = await endpoint(t, fixture);
  const options = await api.options(); assert.equal(options.status, 200);
  assert.equal(options.body.offerings[0].course.courseCode, 'MATH103');
  const result = await api.request(payload()); assert.equal(result.status, 200);
  assert.equal(result.body.schedule.courses[0].category, 'Regular');
});

function componentFixture() {
  const fixture = retakeFixture();
  fixture.offerings[0].slots = [
    { slotId: 'L1', type: 'Lecture', groupNumber: 1, maxCapacity: 1, assignedCount: 0, meetings: [{ day: 'Monday', startTime: '08:00', endTime: '09:00', room: 'H1' }] },
    { slotId: 'L2', type: 'Lecture', groupNumber: 2, maxCapacity: 1, assignedCount: 0, meetings: [{ day: 'Tuesday', startTime: '08:00', endTime: '09:00', room: 'H2' }] },
    { slotId: 'T1', type: 'Tutorial', groupNumber: 1, maxCapacity: 2, assignedCount: 0, meetings: [{ day: 'Wednesday', startTime: '10:00', endTime: '11:00', room: 'T1' }] },
    { slotId: 'B1', type: 'Lab', groupNumber: 1, maxCapacity: 2, assignedCount: 0, meetings: [{ day: 'Thursday', startTime: '12:00', endTime: '13:00', room: 'Lab' }] }
  ];
  return fixture;
}
function savedComponentSchedule(courses) {
  return new Schedule({ _id: ids.schedule, student: ids.student, term: ids.term, scheduleType: 'Advising', status: 'Draft', version: 2, courses });
}
const componentEntry = slots => ({ course: ids.course1, offering: ids.offering1, ...slots });

test('REQ117 review, process and reopen notify just the student after each successful transition', async t => {
  const fixture = componentFixture();
  const slots = { lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' };
  for (const slot of fixture.offerings[0].slots) {
    if (Object.values(slots).includes(slot.slotId)) slot.assignedCount = 1;
  }
  const existingSchedule = savedComponentSchedule([{ ...componentEntry(slots), category: 'Regular' }]);
  const api = await endpoint(t, { ...fixture, existingSchedule });
  const body = () => ({ scheduleId: ids.schedule, expectedVersion: existingSchedule.version });
  assert.equal((await api.request({ ...body(), expectedVersion: 1 }, 'ready')).status, 409);
  assert.equal(api.notices.length, 0);
  for (const action of ['ready', 'process', 'reopen', 'ready']) {
    const response = await api.request({ ...body(), ...(action === 'reopen' && { reason: 'Adjust one course' }) }, action);
    assert.equal(response.status, 200, response.body.message);
  }
  assert.deepEqual(api.notices.map(notice => [notice.recipient, notice.type]), [
    [ids.studentUser, 'AdvisingScheduleReadyForReview'], [ids.studentUser, 'AdvisingScheduleProcessed'],
    [ids.studentUser, 'AdvisingScheduleReopened'], [ids.studentUser, 'AdvisingScheduleReadyForReview']
  ]);
});

test('REQ 75 returns calculated capacities, all component meetings and the student’s saved full group', async t => {
  const fixture = componentFixture(); fixture.offerings[0].slots[0].assignedCount = 1;
  const existingSchedule = savedComponentSchedule([{ ...componentEntry({ lectureSlotId: 'L1' }), category: 'Mandatory' }]);
  const api = await endpoint(t, { ...fixture, existingSchedule }); const result = await api.options();
  assert.equal(result.status, 200);
  const slots = result.body.offerings[0].slots;
  assert.deepEqual(slots.map(s => [s.type, s.remainingCapacity]), [['Lecture', 0], ['Lecture', 1], ['Tutorial', 2], ['Lab', 2]]);
  assert.equal(slots[0].isAssignedToStudent, true); assert.equal(slots[1].isAssignedToStudent, false);
  assert.equal(slots[0].meetings[0].room, 'H1'); assert.equal(api.seatSaves.length, 0);
});

for (const role of ['Advisor', 'Coordinator']) test(`REQ 76 ${role} assigns all components with one offering save`, async t => {
  const fixture = componentFixture(); const api = await endpoint(t, { ...fixture, role });
  const result = await api.request({ courses: [componentEntry({ lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' })] });
  assert.equal(result.status, 200, result.body.message);
  assert.deepEqual(fixture.offerings[0].slots.map(s => s.assignedCount), [1, 0, 1, 1]);
  assert.equal(api.seatSaves.length, 1); assert.equal(result.body.schedule.courses[0].category, 'Mandatory');
});

test('REQ 77 changes a group, releases the old seat and preserves other components', async t => {
  const fixture = componentFixture(); fixture.offerings[0].slots.forEach((s, i) => { s.assignedCount = i === 1 ? 0 : 1; });
  const existingSchedule = savedComponentSchedule([{ ...componentEntry({ lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' }), category: 'Mandatory' }]);
  const api = await endpoint(t, { ...fixture, existingSchedule });
  const result = await api.request({ expectedVersion: 2, courses: [componentEntry({ lectureSlotId: 'L2', tutorialSlotId: 'T1', labSlotId: 'B1' })] });
  assert.equal(result.status, 200); assert.equal(result.body.schedule.version, 3);
  assert.deepEqual(fixture.offerings[0].slots.map(s => s.assignedCount), [0, 1, 1, 1]); assert.equal(api.seatSaves.length, 1);
});

for (const [field, slotId] of [['lectureSlotId', 'L1'], ['tutorialSlotId', 'T1'], ['labSlotId', 'B1']]) {
  test(`REQ 78 removes ${field}, releases its seat and retains the mandatory course`, async t => {
    const fixture = componentFixture(); fixture.offerings[0].slots.forEach((s, i) => { s.assignedCount = i === 1 ? 0 : 1; });
    const assigned = { lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' };
    const existingSchedule = savedComponentSchedule([{ ...componentEntry(assigned), category: 'Mandatory' }]);
    delete assigned[field]; const api = await endpoint(t, { ...fixture, existingSchedule });
    const result = await api.request({ expectedVersion: 2, courses: [componentEntry(assigned)] });
    assert.equal(result.status, 200); assert.equal(result.body.schedule.courses.length, 1);
    assert.equal(result.body.schedule.courses[0].category, 'Mandatory'); assert.equal(result.body.schedule.courses[0][field], undefined);
    assert.equal(fixture.offerings[0].slots.find(s => s.slotId === slotId).assignedCount, 0);
    for (const [remainingField, remainingId] of Object.entries(assigned)) { assert.equal(result.body.schedule.courses[0][remainingField], remainingId); assert.equal(fixture.offerings[0].slots.find(s => s.slotId === remainingId).assignedCount, 1); }
  });
}

test('REQ 77 rejects a move into an overlapping group without saving', async t => {
  const fixture = componentFixture(); fixture.offerings[0].slots[1].meetings = structuredClone(fixture.offerings[0].slots[2].meetings);
  fixture.offerings[0].slots[0].assignedCount = 1; fixture.offerings[0].slots[2].assignedCount = 1;
  const existingSchedule = savedComponentSchedule([{ ...componentEntry({ lectureSlotId: 'L1', tutorialSlotId: 'T1' }), category: 'Mandatory' }]);
  const api = await endpoint(t, { ...fixture, existingSchedule });
  const result = await api.request({ expectedVersion: 2, courses: [componentEntry({ lectureSlotId: 'L2', tutorialSlotId: 'T1' })] });
  assert.equal(result.status, 409); assert.match(result.body.message, /conflict/i); assert.equal(api.saved.length, 0); assert.equal(api.seatSaves.length, 0);
});

test('a saved full group can be retained without incrementing its count again', async t => {
  const fixture = componentFixture(); fixture.offerings[0].slots[0].assignedCount = 1;
  const existingSchedule = savedComponentSchedule([{ ...componentEntry({ lectureSlotId: 'L1' }), category: 'Mandatory' }]);
  const api = await endpoint(t, { ...fixture, existingSchedule });
  const result = await api.request({ expectedVersion: 2, courses: [componentEntry({ lectureSlotId: 'L1' })] });
  assert.equal(result.status, 200); assert.equal(fixture.offerings[0].slots[0].assignedCount, 1); assert.equal(api.seatSaves.length, 0);
});
