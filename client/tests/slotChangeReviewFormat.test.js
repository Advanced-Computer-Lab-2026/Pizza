import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scopeText, summaryText, studentName, studentMeta, courseLabel, currentGroupLabel, advisorLabel, pageRange
} from '../src/slotChangeReviewFormat.js';

// REQ 43 display helpers for the staff slot-change request list.

test('REQ43 the scope text matches what each role may see', () => {
  assert.match(scopeText('Advisor'), /your assigned advising students/);
  assert.match(scopeText('Coordinator'), /all advising students/);
});

test('REQ43 the summary counts pending and total requests', () => {
  assert.equal(summaryText({ total: 3, pending: 1 }), '1 awaiting a decision · 3 requests in total');
  assert.equal(summaryText({ total: 1, pending: 0 }), '0 awaiting a decision · 1 request in total');
  assert.equal(summaryText(null), '');
});

test('REQ43 student, course, group and advisor labels never invent missing data', () => {
  const student = { studentId: '64-10008', fullName: 'Yasmine Amr', major: 'DMET', currentSemester: 2 };
  assert.equal(studentName(student), 'Yasmine Amr');
  assert.equal(studentName({ studentId: '64-10008' }), '64-10008');
  assert.equal(studentName(null), 'Student unavailable');
  assert.equal(studentMeta(student), '64-10008 · DMET · Semester 2');
  assert.equal(courseLabel({ course: { courseCode: 'MATH103', title: 'Maths' } }), 'MATH103 — Maths');
  assert.equal(courseLabel({}), 'Unknown course');
  const meetings = [{ day: 'Sunday', startTime: '10:15', endTime: '11:45', room: 'C1' }];
  assert.match(currentGroupLabel({ currentSlot: { slotId: 'T1', groupNumber: 1, available: true, meetings } }), /^Group 1 — Sunday/);
  assert.equal(currentGroupLabel({ currentSlot: null }), 'Not recorded');
  assert.equal(advisorLabel(null), 'No advisor assigned');
});

test('REQ43 the page range reflects the current page', () => {
  assert.equal(pageRange({ page: 2, pageSize: 25, total: 30, requests: new Array(5).fill({}) }), 'Showing 26–30 of 30');
  assert.equal(pageRange({ page: 1, pageSize: 25, total: 0, requests: [] }), '');
});
