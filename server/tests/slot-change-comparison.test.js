const assert = require('node:assert/strict');
const { test } = require('node:test');
const Schedule = require('../models/Schedule');
const StudentProfile = require('../models/StudentProfile');
const { SlotChangeRequest } = require('../models/Request');
const { getSlotChangeComparison, slotComparison } = require('../services/slotChangeComparison');

const meeting = (day, startTime, endTime, room = 'R1') => ({ day, startTime, endTime, room });
const request = { course: 'course1', offering: 'offering1', term: 'term1', componentType: 'Tutorial', fromSlotId: 'T1' };

test('REQ47 compares each same-component group against the student timetable and live seats', () => {
  const offering = { _id: 'offering1', course: 'course1', term: 'term1', slots: [
    { slotId: 'L1', type: 'Lecture', groupNumber: 1, meetings: [meeting('Sunday', '09:30', '10:30')] },
    { slotId: 'T1', type: 'Tutorial', groupNumber: 1, meetings: [meeting('Sunday', '08:00', '09:00')], maxCapacity: 10, assignedCount: 10 },
    { slotId: 'T2', type: 'Tutorial', groupNumber: 2, meetings: [meeting('Sunday', '09:45', '10:45')], maxCapacity: 2, assignedCount: 2 },
    { slotId: 'T3', type: 'Tutorial', groupNumber: 3, meetings: [meeting('Monday', '08:00', '09:00')], maxCapacity: 20, assignedCount: 5 },
    { slotId: 'B1', type: 'Lab', groupNumber: 1, meetings: [meeting('Tuesday', '08:00', '09:00')] }
  ] };
  const schedule = { term: 'term1', courses: [{ course: { _id: 'course1', courseCode: 'CSEN101' }, offering,
    lectureSlotId: 'L1', tutorialSlotId: 'T1', labSlotId: 'B1' }] };
  const result = slotComparison({ request, offering, schedule });
  assert.equal(result.currentSlotId, 'T1');
  assert.deepEqual(result.alternatives.map(item => item.slotId), ['T1', 'T2', 'T3']);
  assert.deepEqual(result.alternatives.map(item => item.remainingSeats), [0, 0, 15]);
  assert.equal(result.alternatives[0].isCurrent, true);
  assert.equal(result.alternatives[0].timetableKnown, true);
  assert.deepEqual(result.alternatives[0].clashes, []);
  assert.equal(result.alternatives[1].clashes[0].courseCode, 'CSEN101');
  assert.equal(result.alternatives[2].clashes.length, 0);
});

test('REQ47 reports unavailable schedule, unknown capacity and a removed current group without inventing details', () => {
  const offering = { _id: 'offering1', course: 'course1', term: 'term1', slots: [{ slotId: 'T2', type: 'Tutorial', groupNumber: 2, meetings: [], maxCapacity: 8 }] };
  const result = slotComparison({ request, offering, schedule: null });
  assert.equal(result.scheduleAvailable, false);
  assert.equal(result.currentSlotId, null, 'a historical request slot is not presented as a current assignment');
  assert.equal(result.alternatives.length, 1);
  assert.equal(result.alternatives[0].remainingSeats, null);
  assert.equal(result.alternatives[0].timetableKnown, false);
});

test('REQ47 missing timetable data is unknown even when the student schedule is available', () => {
  const offering = { _id: 'offering1', course: 'course1', term: 'term1', slots: [
    { slotId: 'T1', type: 'Tutorial', groupNumber: 1, meetings: [], maxCapacity: 8, assignedCount: 0 }
  ] };
  const schedule = { term: 'term1', courses: [{ course: 'course1', offering: 'offering1' }] };
  const result = slotComparison({ request, offering, schedule });
  assert.equal(result.alternatives[0].timetableKnown, false);
});

test('REQ47 inconsistent seat counters are unknown and saved offerings from another term cannot be used for clash checks', () => {
  const offering = { _id: 'offering1', course: 'course1', term: 'term1', slots: [
    { slotId: 'T2', type: 'Tutorial', groupNumber: 2, meetings: [meeting('Sunday', '09:00', '10:00')], maxCapacity: 10, assignedCount: -1 }
  ] };
  const schedule = { term: 'term1', courses: [{ course: { _id: 'course2', courseCode: 'CSEN201' }, offering: {
    _id: 'other', course: 'course2', term: 'term2', slots: [{ slotId: 'L1', type: 'Lecture', groupNumber: 1,
      meetings: [meeting('Sunday', '09:30', '10:30')] }]
  }, lectureSlotId: 'L1' }] };
  const result = slotComparison({ request, offering, schedule });
  assert.equal(result.alternatives[0].seatCountKnown, false);
  assert.equal(result.alternatives[0].remainingSeats, null);
  assert.equal(result.alternatives[0].timetableKnown, false);
  assert.deepEqual(result.alternatives[0].clashes, [], 'wrong-term timetable is not treated as authoritative');
});

test('REQ47 an Advisor cannot fetch a request for a student assigned to another Advisor', async t => {
  const request = { student: 'student2', term: 'term1', offering: { _id: 'offering2', term: 'term1', slots: [] } };
  t.mock.method(SlotChangeRequest, 'findById', () => ({ populate() { return this; }, lean: async () => request }));
  let filter;
  t.mock.method(StudentProfile, 'findOne', value => {
    filter = value;
    return { select() { return this; }, lean: async () => null };
  });

  await assert.rejects(getSlotChangeComparison({ requestId: 'a'.repeat(24), user: { _id: 'advisor1', role: 'Advisor' } }),
    { status: 404, message: 'Slot-change request not found.' });
  assert.deepEqual(filter, { _id: 'student2', studentType: 'Advising', assignedAdvisor: 'advisor1' });
});

test('REQ47 Coordinators are scoped to advising students and comparisons load that request term', async t => {
  const requestDoc = { student: 'student2', term: 'term1', offering: { _id: 'offering1', course: 'course1', term: 'term1', slots: [] } };
  t.mock.method(SlotChangeRequest, 'findById', () => ({ populate() { return this; }, lean: async () => requestDoc }));
  let studentFilter;
  t.mock.method(StudentProfile, 'findOne', filter => {
    studentFilter = filter;
    return { select() { return this; }, lean: async () => ({ _id: 'student2' }) };
  });
  let scheduleFilter;
  t.mock.method(Schedule, 'findOne', filter => {
    scheduleFilter = filter;
    return { populate() { return this; }, lean: async () => ({ term: 'term1', courses: [] }) };
  });

  const result = await getSlotChangeComparison({ requestId: 'b'.repeat(24), user: { _id: 'coordinator', role: 'Coordinator' } });
  assert.deepEqual(studentFilter, { _id: 'student2', studentType: 'Advising' });
  assert.deepEqual(scheduleFilter, { student: 'student2', term: 'term1', scheduleType: 'Advising' });
  assert.equal(result.scheduleAvailable, true);
});

test('REQ47 Coordinators cannot load a student who is no longer advising', async t => {
  const requestDoc = { student: 'student2', term: 'term1', offering: { _id: 'offering1', term: 'term1', slots: [] } };
  t.mock.method(SlotChangeRequest, 'findById', () => ({ populate() { return this; }, lean: async () => requestDoc }));
  let studentFilter;
  t.mock.method(StudentProfile, 'findOne', filter => {
    studentFilter = filter;
    return { select() { return this; }, lean: async () => null };
  });

  await assert.rejects(getSlotChangeComparison({ requestId: 'c'.repeat(24), user: { _id: 'coordinator', role: 'Coordinator' } }),
    { status: 404, message: 'Slot-change request not found.' });
  assert.deepEqual(studentFilter, { _id: 'student2', studentType: 'Advising' });
});
