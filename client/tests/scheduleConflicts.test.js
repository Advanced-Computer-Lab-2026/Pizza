import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleConflicts } from '../src/scheduleConflicts.js';

const offerings = [
  { _id:'a', course:{courseCode:'CSEN 601'}, slots:[{slotId:'a1',type:'Lecture',groupNumber:1,meetings:[{day:'Monday',startTime:'09:00',endTime:'10:30'}]}] },
  { _id:'b', course:{courseCode:'MATH 501'}, slots:[{slotId:'b1',type:'Tutorial',groupNumber:2,meetings:[{day:'Monday',startTime:'10:00',endTime:'11:30'}]}] }
];

test('reports overlapping selected groups before save', () => {
  const conflicts = scheduleConflicts([{offering:'a',lectureSlotId:'a1'},{offering:'b',tutorialSlotId:'b1'}], offerings);
  assert.equal(conflicts.length, 1);
  assert.match(conflicts[0], /CSEN 601.*MATH 501/);
});

test('allows adjacent meeting times', () => {
  const adjusted = structuredClone(offerings);
  adjusted[1].slots[0].meetings[0].startTime = '10:30';
  assert.deepEqual(scheduleConflicts([{offering:'a',lectureSlotId:'a1'},{offering:'b',tutorialSlotId:'b1'}], adjusted), []);
});
