import test from 'node:test';
import assert from 'node:assert/strict';
import { responseText, requestDate } from '../src/studentExitExamView.js';
import { navigationFor, canAccessPage } from '../src/workspaceNavigation.js';

test('115: a recorded response is displayed exactly, including line breaks', () => {
  const responseNote = 'Approved.\nPlease contact your Advisor for the exam arrangements.';
  assert.equal(responseText({ status: 'Approved', responseNote }), responseNote);
  assert.equal(responseText({ status: 'Rejected', responseNote: 'A regular offering is available.' }), 'A regular offering is available.');
});
test('115: pending and legacy missing-response records have accurate, distinct messages', () => {
  assert.equal(responseText({ status: 'Pending', responseNote: '' }), 'Awaiting the Coordinator’s decision.');
  for (const status of ['Approved', 'Rejected']) assert.equal(responseText({ status, responseNote: ' ' }), 'No Coordinator response was recorded.');
});
test('115: missing or invalid dates never imply a decision date', () => {
  for (const value of [null, '', undefined, 'invalid']) assert.equal(requestDate(value), 'Not recorded');
  assert.notEqual(requestDate('2026-11-13T10:00:00Z'), 'Not recorded');
});
test('115: only advising students receive the new personal page, without access to the staff page', () => {
  const student = { role: 'Student', student: { studentType: 'Advising' } };
  assert.equal(canAccessPage(student, 'myExitExams'), true);
  assert.equal(navigationFor(student).find(page => page.tab === 'myExitExams').label, 'My exit-exam requests');
  assert.equal(canAccessPage(student, 'exitExams'), false);
  for (const profile of [{ role: 'Student', student: { studentType: 'Normal' } }, { role: 'Advisor' },
    { role: 'Coordinator' }, { role: 'Administrator' }]) assert.equal(canAccessPage(profile, 'myExitExams'), false);
});
