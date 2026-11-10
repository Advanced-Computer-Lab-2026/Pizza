import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_LIMIT, optionKey, optionLabel, meetingSummary, requestBlocker, requestBody } from '../src/slotChangeRequest.js';

// REQ 40 slot-change request form helpers.

const option = (type, extra = {}) => ({ offering: 'off1', course: 'c1', courseCode: 'CSEN301', courseName: 'Data Structures',
  type, slotId: `${type[0]}4`, groupNumber: 4, meetings: [{ day: 'Monday', startTime: '08:30', endTime: '10:00', room: 'C3.201' }], ...extra });

test('REQ40 options name the course, component type and current group, and mark pending requests', () => {
  assert.equal(optionLabel(option('Lecture')), 'CSEN301 · Lecture · Group 4');
  assert.equal(optionLabel(option('Lab', { pendingRequest: true })), 'CSEN301 · Lab · Group 4 (change request pending)');
  assert.equal(optionLabel(option('Tutorial'), true), 'CSEN301 · Tutorial · Group 4 (change request pending)');
  assert.notEqual(optionKey(option('Lecture')), optionKey(option('Tutorial')));
  assert.equal(meetingSummary(option('Lecture').meetings), 'Monday 08:30–10:00, room C3.201');
  assert.equal(meetingSummary([]), 'Meeting details are not available.');
});

test('REQ40 the form requires a selected, non-pending group and a note within the limit', () => {
  assert.match(requestBlocker({}), /Select the assigned group/);
  assert.equal(requestBlocker({ option: option('Lecture') }), null);
  assert.equal(requestBlocker({ option: option('Lecture'), note: '' }), null, 'the note is optional');
  assert.equal(requestBlocker({ option: option('Lecture'), note: 'x'.repeat(NOTE_LIMIT) }), null);
  assert.match(requestBlocker({ option: option('Lecture'), note: 'x'.repeat(NOTE_LIMIT + 1) }), /at most 2,000/);
  assert.match(requestBlocker({ option: option('Lab', { pendingRequest: true }) }), /already have a pending change request for the CSEN301 lab/);
  assert.match(requestBlocker({ option: option('Tutorial'), submitted: true }), /pending/);
  assert.match(requestBlocker({ option: option('Lecture'), busy: true }), /being submitted/);
});

test('REQ40 the request identifies the course, component type and current group with a trimmed note', () => {
  const slotChange = { scheduleId: 's1', options: [] };
  for (const type of ['Lecture', 'Tutorial', 'Lab']) {
    assert.deepEqual(requestBody(slotChange, 3, option(type), '  Prefer Monday or group 2  '), {
      scheduleId: 's1', expectedVersion: 3, course: 'c1', componentType: type, offering: 'off1',
      fromSlotId: `${type[0]}4`, preferenceNote: 'Prefer Monday or group 2'
    });
  }
  assert.equal(requestBody(slotChange, 3, option('Lab')).preferenceNote, '');
});
