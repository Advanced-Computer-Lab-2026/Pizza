
const assert = require('node:assert/strict');
const test = require('node:test');

const {
  eligibleOpenRequest,
  publicOpenRequest
} = require('../services/scheduleSwapOpenRequests');

function makeSchedule(student, group, courseCodes = ['CSEN301', 'ELCT301'], term = 'term-1') {
  return {
    _id: `schedule-${student}`,
    student,
    term,
    scheduleType: 'Normal',
    status: 'Processed',
    groupNumber: group,
    courses: courseCodes.map((code, index) => {
      const courseId = `course-${code}`;
      const slotId = `${student}-${code}-lecture`;

      return {
        course: {
          _id: courseId,
          courseCode: code,
          title: `Course ${code}`
        },
        offering: {
          _id: `offering-${student}-${code}`,
          course: courseId,
          term,
          isPublished: true,
          slots: [{
            slotId,
            type: 'Lecture',
            groupNumber: group,
            meetings: [{
              day: index === 0 ? 'Sunday' : 'Monday',
              startTime: '09:00',
              endTime: '10:30',
              room: 'C1.101'
            }]
          }]
        },
        lectureSlotId: slotId
      };
    })
  };
}

function makeRequest(requesterSchedule, viewerGroup = 2) {
  return {
    _id: 'request-1',
    student: requesterSchedule.student,
    term: requesterSchedule.term,
    requestType: 'WholeSwap',
    status: 'Pending',
    currentSchedule: requesterSchedule._id,
    currentGroup: requesterSchedule.groupNumber,
    desiredGroups: [String(viewerGroup)]
  };
}

const requester = makeSchedule('student-1', 1);
const viewer = makeSchedule('student-2', 2);

test('REQ36 accepts an eligible whole-schedule swap request', () => {
  const request = makeRequest(requester);

  assert.equal(
    eligibleOpenRequest(request, requester, viewer, 'student-2'),
    true
  );
});

test('REQ36 rejects a request that is not pending', () => {
  const request = makeRequest(requester);
  request.status = 'Accepted';

  assert.equal(eligibleOpenRequest(request, requester, viewer, 'student-2'), false);
});

test('REQ36 rejects a request that is not WholeSwap', () => {
  const request = makeRequest(requester);
  request.requestType = 'SlotSwap';

  assert.equal(eligibleOpenRequest(request, requester, viewer, 'student-2'), false);
});

test('REQ36 rejects a student viewing their own request', () => {
  const request = makeRequest(requester);

  assert.equal(eligibleOpenRequest(request, requester, viewer, 'student-1'), false);
});

test('REQ36 rejects different registered course sets', () => {
  const differentViewer = makeSchedule('student-2', 2, ['CSEN301', 'MATH301']);

  assert.equal(
    eligibleOpenRequest(makeRequest(requester), requester, differentViewer, 'student-2'),
    false
  );
});

test('REQ36 accepts the same courses regardless of order', () => {
  const reorderedViewer = makeSchedule('student-2', 2, ['ELCT301', 'CSEN301']);

  assert.equal(
    eligibleOpenRequest(makeRequest(requester), requester, reorderedViewer, 'student-2'),
    true
  );
});

test('REQ36 rejects a viewer whose group is not desired', () => {
  const request = makeRequest(requester, 3);

  assert.equal(eligibleOpenRequest(request, requester, viewer, 'student-2'), false);
});

test('REQ36 rejects different academic terms', () => {
  const differentViewer = makeSchedule('student-2', 2, ['CSEN301', 'ELCT301'], 'term-2');

  assert.equal(
    eligibleOpenRequest(makeRequest(requester), requester, differentViewer, 'student-2'),
    false
  );
});

test('REQ36 rejects unprocessed schedules', () => {
  const unprocessedViewer = { ...viewer, status: 'Draft' };

  assert.equal(
    eligibleOpenRequest(makeRequest(requester), requester, unprocessedViewer, 'student-2'),
    false
  );
});

test('REQ36 rejects an invalid timetable', () => {
  const invalidViewer = structuredClone(viewer);
  invalidViewer.courses[0].offering.slots[0].meetings[0].room = '';

  assert.equal(
    eligibleOpenRequest(makeRequest(requester), requester, invalidViewer, 'student-2'),
    false
  );
});

test('REQ36 public response hides requester identity', () => {
  const request = makeRequest(requester);
  const result = publicOpenRequest(request, requester);

  assert.equal(result.id, 'request-1');
  assert.equal(result.currentGroup, 1);
  assert.deepEqual(result.desiredGroups, ['2']);
  assert.deepEqual(result.courseCodes, ['CSEN301', 'ELCT301']);
  assert.equal(result.student, undefined);
  assert.equal(result.studentId, undefined);
  assert.equal(result.requester, undefined);
  assert.equal(result.schedule.student, undefined);
  assert.equal(result.schedule.issues.length, 0);
});
