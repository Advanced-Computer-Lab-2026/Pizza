import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scopeText, summaryText, studentName, studentMeta, courseLabel, currentGroupLabel, advisorLabel, staffResponseText, comparisonAvailability, pageRange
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

test('REQ46 staff detail response text matches each request status', () => {
  assert.equal(staffResponseText({ status: 'Pending' }), 'Awaiting a decision.');
  assert.equal(staffResponseText({ status: 'Withdrawn' }), 'Withdrawn before a decision.');
  assert.equal(staffResponseText({ status: 'Approved', response: { note: 'Move to group 2.' } }), 'Move to group 2.');
  assert.equal(staffResponseText({ status: 'Rejected' }), 'No response note was provided with this rejection.');
});

test('REQ47 group availability requires both seats and a successful clash check', () => {
  assert.equal(comparisonAvailability({ isCurrent: true }), 'Current group');
  assert.equal(comparisonAvailability({ seatCountKnown: true, remainingSeats: 0, timetableKnown: true, clashes: [] }), 'Full');
  assert.equal(comparisonAvailability({ seatCountKnown: true, remainingSeats: 3, timetableKnown: true, clashes: [{ day: 'Sunday' }] }), 'Timetable clash');
  assert.equal(comparisonAvailability({ seatCountKnown: true, remainingSeats: 3, timetableKnown: false }), 'Clash check incomplete');
  assert.equal(comparisonAvailability({ seatCountKnown: true, remainingSeats: 3, timetableKnown: true, clashes: [] }), 'Available');
});

// REQ 44 search helpers.
import { SEARCH_LIMIT, normalizeSearch, listPath, emptyTitle } from '../src/slotChangeReviewFormat.js';

test('REQ44 search text is normalized the way the server applies it', () => {
  assert.equal(normalizeSearch('  Yasmine   Amr '), 'Yasmine Amr');
  assert.equal(normalizeSearch(null), '');
  assert.equal(normalizeSearch('x'.repeat(150)).length, SEARCH_LIMIT);
});

test('REQ44 the list URL carries the page and only a non-empty search', () => {
  assert.equal(listPath({ page: 1 }), '/schedules/slot-change-requests?page=1');
  assert.equal(listPath({ page: 2, search: '   ' }), '/schedules/slot-change-requests?page=2');
  assert.equal(listPath({ page: 1, search: 'MATH 103' }), '/schedules/slot-change-requests?page=1&search=MATH+103');
  assert.equal(listPath({ search: 'a&b=c' }), '/schedules/slot-change-requests?page=1&search=a%26b%3Dc', 'search text is encoded');
});

test('REQ45 list URL combines status, advisor, course and date filters with search', () => {
  assert.equal(listPath({ page: 2, search: 'MATH 103', status: 'Pending', advisor: 'a'.repeat(24), course: 'b'.repeat(24), from: '2026-10-01', to: '2026-10-31' }),
    `/schedules/slot-change-requests?page=2&search=MATH+103&status=Pending&advisor=${'a'.repeat(24)}&course=${'b'.repeat(24)}&from=2026-10-01&to=2026-10-31`);
});

test('REQ45 the selected MATH103 course ID is preserved in the list query', () => {
  const selectedCourseId = '64f000000000000000000103';
  const query = new URL(listPath({ course: selectedCourseId }), 'http://localhost').searchParams;
  assert.equal(query.get('course'), selectedCourseId);
});

test('REQ44 the empty state says whether nothing matched or nothing exists', () => {
  assert.equal(emptyTitle({ page: 1, search: 'nobody' }), 'No matching slot-change requests');
  assert.equal(emptyTitle({ page: 1, search: '' }), 'No slot-change requests yet');
  assert.equal(emptyTitle({ page: 2, search: 'x' }), 'No more requests on this page.');
});
