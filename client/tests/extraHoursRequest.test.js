import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extraHoursDraft, egp } from '../src/extraHoursRequest.js';
const options = { availableHours: 3, bachelorAvailableHours: 8, bachelorEligible: true, bachelorSeason: 'Winter',
  allowedHours: 30, committedHours: 0, maximumTotalHours: 33, plannedCourses: [{ course: 'base', credits: 25 }],
  courses: [{ course: 'new', credits: 4, pricePerHour: 800, core: true }, { course: 'repeat', credits: 4, pricePerHour: 1000, core: true }] };

test('REQ83 form itemizes new/repeated hours, computes totals and sends only course/hour inputs', () => {
  const draft = extraHoursDraft(options, { new: '4', repeat: '4' });
  assert.equal(draft.blocker, undefined); assert.equal(draft.totalHours, 8); assert.equal(draft.additionalHours, 3); assert.equal(draft.totalCost, 7200);
  assert.deepEqual(draft.body, { items: [{ course: 'new', hours: 4 }, { course: 'repeat', hours: 4 }], bachelorCompanions: false });
  assert.equal(egp(2700), 'EGP 2,700.00');
});
test('REQ83 form explains empty, probation, pending, excessive and invalid-hour selections', () => {
  assert.match(extraHoursDraft(null, {}).blocker, /Load eligibility/);
  assert.match(extraHoursDraft(options, {}).blocker, /Select at least one/);
  for (const hours of ['', '0', '-1', '3', '5', 'no', '0.001']) assert.match(extraHoursDraft(options, { new: hours }).blocker, /full credit hours/);
  assert.match(extraHoursDraft(options, { new: '4' }).blocker, /fit within/);
  assert.equal(extraHoursDraft({ ...options, blockedReason: 'Probation' }, { new: '1' }).blocker, 'Probation');
  assert.equal(extraHoursDraft({ ...options, blockedReason: 'Pending request' }, { new: '1' }).blocker, 'Pending request');
});
test('REQ83 bachelor companions require the saved project and full companion credits', () => {
  assert.equal(extraHoursDraft(options, { new: '4', repeat: '4' }, true).blocker, undefined);
  assert.match(extraHoursDraft(options, { new: '1' }, true).blocker, /full credit hours/);
  assert.match(extraHoursDraft({ ...options, bachelorSeason: null }, { new: '4' }, true).blocker, /Save a bachelor project season/);
});
