import test from 'node:test';
import assert from 'node:assert/strict';
import {
  slotChangeStatuses, slotChangeStatusInfo, statusCounts, filterByStatus, requestTitle, slotLabel,
  replacementLabel, responderLabel, responseText, termLabel, formatDateTime
} from '../src/slotChangeRequestFormat.js';

// REQ 41 display helpers.

const slot = (groupNumber, day = 'Monday') => ({ slotId: `L${groupNumber}`, groupNumber, available: true,
  meetings: [{ day, startTime: '08:30', endTime: '10:00', room: 'C3.201' }] });
const request = (status, extra = {}) => ({ id: status, status, componentType: 'Lecture',
  course: { courseCode: 'MATH103', title: 'Maths' }, currentSlot: slot(1, 'Sunday'), replacementSlot: null, response: null, ...extra });

test('REQ41 supports exactly the four statuses, each with its own badge and explanation', () => {
  assert.deepEqual(slotChangeStatuses, ['Pending', 'Approved', 'Rejected', 'Withdrawn']);
  assert.equal(new Set(slotChangeStatuses.map(status => slotChangeStatusInfo[status].badge)).size, 4);
  for (const status of slotChangeStatuses) assert.ok(slotChangeStatusInfo[status].hint.length > 10);
  const all = slotChangeStatuses.map(status => request(status));
  assert.deepEqual(statusCounts([...all, request('Pending', { id: 'p2' })]), { Pending: 2, Approved: 1, Rejected: 1, Withdrawn: 1 });
  assert.deepEqual(statusCounts([]), { Pending: 0, Approved: 0, Rejected: 0, Withdrawn: 0 });
  assert.deepEqual(filterByStatus(all, 'Rejected').map(item => item.status), ['Rejected']);
  assert.equal(filterByStatus(all, 'All').length, 4);
});

test('REQ41 describes the course, component, current group and approved replacement', () => {
  assert.equal(requestTitle(request('Pending')), 'MATH103 · Lecture');
  assert.equal(slotLabel(slot(1, 'Sunday')), 'Group 1 — Sunday 08:30–10:00, room C3.201');
  assert.equal(slotLabel({ slotId: 'L9', available: false, meetings: [] }), 'Group L9 (no longer listed in the course offering)');
  assert.equal(slotLabel(null), null);
  assert.equal(replacementLabel(request('Approved', { replacementSlot: slot(2) })), 'Group 2 — Monday 08:30–10:00, room C3.201');
  assert.match(replacementLabel(request('Approved')), /has not been recorded/, 'an approval without a replacement says so');
  for (const status of ['Pending', 'Rejected', 'Withdrawn']) assert.equal(replacementLabel(request(status, { replacementSlot: slot(2) })), null, status);
});

test('REQ41 shows the staff response, and states plainly when there is none', () => {
  const approved = request('Approved', { response: { note: 'Moved you to group 2.', responderRole: 'Advisor', responderName: 'Dr Ali' } });
  assert.equal(responseText(approved), 'Moved you to group 2.');
  assert.equal(responderLabel(approved.response), 'Dr Ali (Advisor)');
  assert.equal(responderLabel({ responderRole: 'Coordinator', responderName: null }), 'Coordinator');
  assert.equal(responderLabel(null), 'Advisor or Coordinator');
  assert.equal(responseText(request('Rejected', { response: { note: null } })), 'No response note was provided with this rejection.');
  assert.equal(responseText(request('Approved', { response: null })), 'No response note was provided with this approval.');
  assert.match(responseText(request('Pending')), /No response yet/);
  assert.match(responseText(request('Withdrawn')), /withdrawn before a decision/);
});

test('REQ41 labels terms and dates', () => {
  assert.equal(termLabel({ termCode: 'W2026', season: 'Winter', year: 2026 }), 'Winter 2026 (W2026)');
  assert.equal(termLabel(null), 'Unknown term');
  assert.equal(formatDateTime(null), null);
  assert.equal(formatDateTime('not a date'), null);
  assert.ok(formatDateTime('2026-11-10T10:00:00.000Z'));
});

// REQ 42 withdrawal helpers.
import { canWithdraw, withdrawConfirmation } from '../src/slotChangeRequestFormat.js';

test('REQ42 only a Pending request offers withdrawal', () => {
  assert.equal(canWithdraw(request('Pending')), true);
  for (const status of ['Approved', 'Rejected', 'Withdrawn']) assert.equal(canWithdraw(request(status)), false, status);
  assert.equal(canWithdraw(null), false);
});

test('REQ42 the confirmation names the request and says the current group stays', () => {
  const text = withdrawConfirmation(request('Pending'));
  assert.match(text, /MATH103 · Lecture/);
  assert.match(text, /Group 1 — Sunday/);
  assert.match(text, /current group stays/);
  assert.match(withdrawConfirmation(request('Pending', { currentSlot: null })), /^Withdraw your request to change the MATH103 · Lecture\?/);
});
