
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const path = require('node:path');
const mongoose = require('mongoose');

require('dotenv').config({
  path: path.join(__dirname, '../.env'),
  quiet: true
});

const User = require('../models/User');
const Student = require('../models/StudentProfile');
const Term = require('../models/AcademicTerm');
const Course = require('../models/Course');
const Offering = require('../models/CourseOffering');
const Schedule = require('../models/Schedule');
const { WholeSwapRequest } = require('../models/Request');
const {
  completeWholeSwapRequest
} = require('../services/completeWholeSwapRequest');

// REQ 37 database integration tests.
// Disabled by default.
// Requires a dedicated test MongoDB deployment supporting transactions.

test('REQ37 isolated MongoDB integration', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1',
  timeout: 120000
}, async (t) => {

  assert(
    process.env.REQ37_TEST_MONGO_URI,
    'Configure REQ37_TEST_MONGO_URI for a dedicated test database.'
  );

  assert(
    process.env.REQ37_TEST_MONGO_URI !== process.env.MONGO_URI,
    'The test connection must not equal the application connection.'
  );

  const ownerToken = randomUUID();

  const databaseName = 'pizza_req37_test_' +
    ownerToken.replaceAll('-', '').slice(0, 16);

  let owned = false;

  try {
    await mongoose.connect(process.env.REQ37_TEST_MONGO_URI, {
      dbName: databaseName,
      autoCreate: false,
      autoIndex: false,
      serverSelectionTimeoutMS: 10000
    });

    assert.equal(mongoose.connection.name, databaseName);

    assert.match(
      databaseName,
      /^pizza_req37_test_[a-f0-9]{16}$/
    );

    const db = mongoose.connection.db;

    assert.equal(
      (await db.listCollections().toArray()).length,
      0,
      'Test database must be new and empty.'
    );

    await db.collection('_test_owner').insertOne({
      token: ownerToken
    });

    owned = true;

    await Promise.all([
      Term.createCollection(),
      Schedule.createCollection(),
      WholeSwapRequest.createCollection()
    ]);

    await Promise.all([
      Term.createIndexes(),
      Schedule.createIndexes()
    ]);

    const term = await Term.create({
      year: 2026,
      season: 'Winter',
      termCode: 'REQ37_TEST',
      termStart: new Date('2000-01-01'),
      termEnd: new Date('2099-12-31'),
      teachingStart: new Date('2000-01-01'),
      teachingEnd: new Date('2099-12-31'),
      advisingDeadline: new Date('2099-12-31'),
      swapDeadline: new Date('2099-12-31')
    });

    let serial = 0;

    function slot(id, type, group, day) {
      return {
        slotId: id,
        type: type,
        groupNumber: group,
        maxCapacity: 20,
        assignedCount: 1,
        meetings: [{
          day: day,
          startTime: '09:00',
          endTime: '10:00',
          room: 'Room-' + id
        }]
      };
    }

    async function fixture() {
      const n = ++serial;

      const users = await User.create([
        {
          fullName: 'Swap A ' + n,
          email: 'swap.a.' + n + '@student.guc.edu.eg',
          password: 'TestPassword123!',
          role: 'Student'
        },
        {
          fullName: 'Swap B ' + n,
          email: 'swap.b.' + n + '@student.guc.edu.eg',
          password: 'TestPassword123!',
          role: 'Student'
        }
      ]);

      const userA = users[0];
      const userB = users[1];

      const students = await Student.create([
        {
          user: userA._id,
          studentId: '91-' + String(n * 2).padStart(5, '0'),
          studentType: 'Normal',
          faculty: 'MET',
          major: 'CS',
          currentSemester: 3
        },
        {
          user: userB._id,
          studentId: '91-' + String(n * 2 + 1).padStart(5, '0'),
          studentType: 'Normal',
          faculty: 'MET',
          major: 'CS',
          currentSemester: 3
        }
      ]);

      const studentA = students[0];
      const studentB = students[1];

      const course = await Course.create({
        courseCode: 'REQ37_' + n,
        title: 'Swap Course ' + n,
        credits: 3,
        courseType: 'Core',
        major: 'MET',
        recommendedSemester: 3,
        offeringSeason: 'Winter'
      });

      const offering = await Offering.create({
        course: course._id,
        term: term._id,
        section: '1',
        isPublished: true,
        slots: [
          slot('L1_' + n, 'Lecture', 1, 'Monday'),
          slot('L2_' + n, 'Lecture', 2, 'Tuesday'),
          slot('T1_' + n, 'Tutorial', 1, 'Wednesday'),
          slot('T2_' + n, 'Tutorial', 2, 'Thursday'),
          slot('B1_' + n, 'Lab', 1, 'Friday'),
          slot('B2_' + n, 'Lab', 2, 'Saturday')
        ]
      });

      function entry(group) {
        return {
          course: course._id,
          offering: offering._id,
          category: 'Mandatory',
          lectureSlotId: 'L' + group + '_' + n,
          tutorialSlotId: 'T' + group + '_' + n,
          labSlotId: 'B' + group + '_' + n
        };
      }

      const schedules = await Schedule.create([
        {
          student: studentA._id,
          term: term._id,
          scheduleType: 'Normal',
          status: 'Processed',
          groupNumber: 1,
          courses: [entry(1)]
        },
        {
          student: studentB._id,
          term: term._id,
          scheduleType: 'Normal',
          status: 'Processed',
          groupNumber: 2,
          courses: [entry(2)]
        }
      ]);

      const scheduleA = schedules[0];
      const scheduleB = schedules[1];

      const request = await WholeSwapRequest.create({
        student: studentA._id,
        term: term._id,
        status: 'Pending',
        submittedBy: userA._id,
        currentSchedule: scheduleA._id,
        currentGroup: '1',
        desiredGroups: ['2']
      });

      return {
        userA,
        userB,
        studentA,
        studentB,
        scheduleA,
        scheduleB,
        request
      };
    }

    async function read(f) {
      const [a, b, request] = await Promise.all([
        Schedule.findById(f.scheduleA._id).lean(),
        Schedule.findById(f.scheduleB._id).lean(),
        WholeSwapRequest.findById(f.request._id).lean()
      ]);

      return { a, b, request };
    }

    function snapshot(schedule) {
      return {
        group: schedule.groupNumber,
        version: schedule.version,
        status: schedule.status,
        courses: schedule.courses.map((course) => ({
          course: String(course.course),
          offering: String(course.offering),
          category: course.category,
          lecture: course.lectureSlotId,
          tutorial: course.tutorialSlotId,
          lab: course.labSlotId
        }))
      };
    }

    function assertUnchanged(before, after) {
      assert.deepEqual(
        snapshot(after.a),
        snapshot(before.a)
      );

      assert.deepEqual(
        snapshot(after.b),
        snapshot(before.b)
      );

      assert.equal(after.request.status, before.request.status);
    }

    await t.test('successful whole-schedule exchange', async () => {
      const f = await fixture();

      const before = await read(f);

      const result = await completeWholeSwapRequest({
        requestId: String(f.request._id),
        userId: f.userB._id
      });

      assert.equal(result.newGroup, 1);

      const after = await read(f);

      assert.equal(after.a.groupNumber, 2);
      assert.equal(after.b.groupNumber, 1);

      for (const field of [
        'lectureSlotId',
        'tutorialSlotId',
        'labSlotId'
      ]) {
        assert.equal(
          after.a.courses[0][field],
          before.b.courses[0][field]
        );

        assert.equal(
          after.b.courses[0][field],
          before.a.courses[0][field]
        );
      }

      for (const key of ['a', 'b']) {
        assert.equal(
          String(after[key].courses[0].course),
          String(before[key].courses[0].course)
        );

        assert.equal(
          String(after[key].courses[0].offering),
          String(before[key].courses[0].offering)
        );

        assert.equal(
          after[key].courses[0].category,
          before[key].courses[0].category
        );

        assert.equal(
          after[key].version,
          before[key].version + 1
        );

        assert.equal(
          after[key].status,
          'SwapCompleted'
        );
      }

      assert.equal(after.request.status, 'Completed');

      assert.equal(
        String(after.request.resolvedBy),
        String(f.userB._id)
      );

      assert(after.request.resolvedAt);
    });

    await t.test('second completion is rejected', async () => {
      const f = await fixture();

      await completeWholeSwapRequest({
        requestId: String(f.request._id),
        userId: f.userB._id
      });

      const before = await read(f);

      await assert.rejects(
        completeWholeSwapRequest({
          requestId: String(f.request._id),
          userId: f.userB._id
        }),
        (error) => error.status === 409
      );

      const after = await read(f);

      assertUnchanged(before, after);
      assert.equal(after.request.status, 'Completed');
    });

    await t.test('expired deadline prevents completion', async () => {
      const f = await fixture();

      await Term.updateOne(
        { _id: term._id },
        {
          $set: {
            swapDeadline: new Date('2001-01-01')
          }
        }
      );

      try {
        const before = await read(f);

        await assert.rejects(
          completeWholeSwapRequest({
            requestId: String(f.request._id),
            userId: f.userB._id
          }),
          (error) => error.status === 409
        );

        const after = await read(f);

        assertUnchanged(before, after);
        assert.equal(after.request.status, 'Pending');

      } finally {
        await Term.updateOne(
          { _id: term._id },
          {
            $set: {
              swapDeadline: new Date('2099-12-31')
            }
          }
        );
      }
    });

    await t.test('concurrent completion has one winner', async () => {
      const f = await fixture();

      const outcomes = await Promise.allSettled([
        completeWholeSwapRequest({
          requestId: String(f.request._id),
          userId: f.userB._id
        }),
        completeWholeSwapRequest({
          requestId: String(f.request._id),
          userId: f.userB._id
        })
      ]);

      const successes = outcomes.filter(
        (result) => result.status === 'fulfilled'
      );

      assert.equal(successes.length, 1);

      const after = await read(f);

      assert.equal(after.request.status, 'Completed');

      assert.equal(after.a.version, 2);
      assert.equal(after.b.version, 2);

      assert.equal(after.a.groupNumber, 2);
      assert.equal(after.b.groupNumber, 1);
    });

  } finally {
    try {
      if (owned) {
        assert.equal(
          mongoose.connection.name,
          databaseName
        );

        assert.match(
          databaseName,
          /^pizza_req37_test_[a-f0-9]{16}$/
        );

        const owner = await mongoose.connection.db
          .collection('_test_owner')
          .findOne({ token: ownerToken });

        assert(
          owner,
          'Refuse cleanup without the test ownership marker.'
        );

        await mongoose.connection.db.dropDatabase();
      }
    } finally {
      await mongoose.disconnect();
    }
  }
});
