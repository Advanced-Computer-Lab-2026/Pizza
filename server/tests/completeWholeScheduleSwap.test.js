
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  exchangeAssignments
} = require('../services/completeWholeScheduleSwap');

function makeSchedule(group, lecture, tutorial, lab) {
  return {
    groupNumber: group,
    courses: [{
      course: { courseCode: 'CSEN301' },
      lectureSlotId: lecture,
      tutorialSlotId: tutorial,
      labSlotId: lab
    }]
  };
}

test('REQ37 exchanges group and all slot assignments', () => {
  const first = makeSchedule(1, 'L1', 'T1', 'B1');
  const second = makeSchedule(2, 'L2', 'T2', 'B2');

  exchangeAssignments(first, second);

  assert.equal(first.groupNumber, 2);
  assert.equal(second.groupNumber, 1);

  assert.equal(first.courses[0].lectureSlotId, 'L2');
  assert.equal(first.courses[0].tutorialSlotId, 'T2');
  assert.equal(first.courses[0].labSlotId, 'B2');

  assert.equal(second.courses[0].lectureSlotId, 'L1');
  assert.equal(second.courses[0].tutorialSlotId, 'T1');
  assert.equal(second.courses[0].labSlotId, 'B1');
});

test('REQ37 rejects different registered subjects', () => {
  const first = makeSchedule(1, 'L1', 'T1', 'B1');
  const second = makeSchedule(2, 'L2', 'T2', 'B2');

  second.courses[0].course.courseCode = 'MATH301';

  assert.throws(
    () => exchangeAssignments(first, second),
    /Course mismatch|subjects do not match/i
  );

  assert.equal(first.groupNumber, 1);
  assert.equal(second.groupNumber, 2);
});
