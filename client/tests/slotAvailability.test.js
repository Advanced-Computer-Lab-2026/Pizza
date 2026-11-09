import test from 'node:test';
import assert from 'node:assert/strict';
import { slotAvailability, slotClashes } from '../src/slotAvailability.js';

const slot = { slotId: 'L1', type: 'Lecture', maxCapacity: 20, assignedCount: 19, meetings: [
  { day: 'Monday', startTime: '08:00', endTime: '09:00', room: 'H1' },
  { day: 'Tuesday', startTime: '10:00', endTime: '11:00', room: 'H1' }
] };
test('calculates remaining seats instead of trusting an outdated display value', () => {
  assert.equal(slotAvailability({ ...slot, remainingCapacity: 99 }).remaining, 1);
  assert.equal(slotAvailability({ ...slot, assignedCount: 20 }).full, true);
  assert.equal(slotAvailability({ ...slot, maxCapacity: 0, assignedCount: 0 }).remaining, 0);
});
test('the student can retain their own full group', () => {
  assert.equal(slotAvailability({ ...slot, assignedCount: 20 }, 'L1').reserved, true);
  assert.equal(slotAvailability({ ...slot, assignedCount: 20, isAssignedToStudent: true }).reserved, true);
  assert.equal(slotAvailability({ ...slot, assignedCount: 20 }, 'L2').reserved, false);
  assert.equal(slotAvailability({ ...slot, assignedCount: 20, isAssignedToStudent: false }, 'L1').reserved, false);
});
test('unknown capacity is identified instead of presented as free seats', () => { assert.equal(slotAvailability({ slotId: 'x' }).known, false); });
test('checks every weekly meeting and allows adjacent times', () => {
  const other = { _id: 'o2', slots: [{ slotId: 'T1', type: 'Tutorial', meetings: [{ day: 'Tuesday', startTime: '10:30', endTime: '12:00' }] }] };
  const entries = [{ offering: 'o1', lectureSlotId: 'L1' }, { offering: 'o2', tutorialSlotId: 'T1' }];
  assert.equal(slotClashes(slot, entries, [{ _id: 'o1', slots: [slot] }, other], 0, 'lectureSlotId'), true);
  other.slots[0].meetings[0].startTime = '11:00';
  assert.equal(slotClashes(slot, entries, [other], 0, 'lectureSlotId'), false);
});
test('checks other components of the same course but excludes the component being changed', () => {
  const tutorial = { ...slot, slotId: 'T1', type: 'Tutorial' };
  const offering = { _id: 'o1', slots: [slot, tutorial] };
  assert.equal(slotClashes(slot, [{ offering: 'o1', lectureSlotId: 'L1' }], [offering], 0, 'lectureSlotId'), false);
  assert.equal(slotClashes(slot, [{ offering: 'o1', tutorialSlotId: 'T1' }], [offering], 0, 'lectureSlotId'), true);
});
test('supports legacy single-meeting groups', () => {
  const legacy = { slotId: 'legacy', day: 'Monday', startTime: '08:00', endTime: '09:00' };
  const offering = { _id: 'legacy', slots: [legacy] };
  assert.equal(slotClashes(slot, [{ offering: 'legacy', lectureSlotId: 'legacy' }], [offering], 0, 'tutorialSlotId'), true);
});
