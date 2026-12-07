require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const ConsultationAction = require('../models/ConsultationAction');
const { createAction, updateAction, listActions, listConsultations } = require('../services/consultationActions');
const { consultationOverview } = require('../services/consultationOverview');

test('REQ153–155 persist progress, serialize competing updates, restrict access and aggregate without private data', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI, timeout: 120000
}, async () => {
  const token = randomUUID(), databaseName = `pizza_req153_${token.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: databaseName, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0);
    await db.collection('_test_owner').insertOne({ token }); owned = true;
    const advisorId = new mongoose.Types.ObjectId(), advisor2Id = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId(), studentUserId = new mongoose.Types.ObjectId();
    const strangerId = new mongoose.Types.ObjectId(), strangerUserId = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      { _id: advisorId, role: 'Advisor', fullName: 'Follow-up Advisor' },
      { _id: advisor2Id, role: 'Advisor', fullName: 'Second Advisor' },
      { _id: studentUserId, role: 'Student', fullName: 'Follow-up Student' },
      { _id: strangerUserId, role: 'Student', fullName: 'Unrelated Student' }
    ]);
    await db.collection('studentprofiles').insertMany([
      { _id: studentId, user: studentUserId, studentId: '64-15301', studentType: 'Advising', assignedAdvisor: advisorId },
      { _id: strangerId, user: strangerUserId, studentId: '64-15302', studentType: 'Advising', assignedAdvisor: advisor2Id }
    ]);
    await ConsultationAction.createIndexes();
    const makeAppointment = (status, startAt, advisor = advisorId) => Appointment.create({
      student: studentId, advisor, startAt: new Date(startAt), endAt: new Date(new Date(startAt).getTime() + 30 * 60_000),
      durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Schedule Review', status,
      policySnapshot: { version: 1, minimumBookingNoticeMinutes: 0 },
      privateNotes: 'DO-NOT-EXPOSE-PRIVATE-NOTE', publishedSummary: 'DO-NOT-EXPOSE-SUMMARY-IN-STAFF-REPORT'
    });
    const completed = await makeAppointment('Completed', '2030-01-07T07:00:00Z');
    await makeAppointment('Cancelled', '2030-01-07T07:30:00Z');
    await makeAppointment('NoShow', '2030-01-07T08:00:00Z');
    await makeAppointment('Rescheduled', '2030-01-07T08:30:00Z');
    await makeAppointment('Booked', '2030-01-07T07:00:00Z', advisor2Id);
    await AdvisorAvailability.create({ advisor: advisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
      blockedPeriods: [{ startAt: new Date('2030-01-07T07:30:00Z'), endAt: new Date('2030-01-07T08:00:00Z') }] });
    await AdvisorAvailability.create({ advisor: advisor2Id, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: [] });
    const advisor = { _id: advisorId, role: 'Advisor' }, student = { _id: studentUserId, role: 'Student' };
    const task = await createAction(advisor, completed._id, { title: 'Confirm lab slots', ownerRole: 'Student', dueDate: '2030-01-08' });
    await createAction(advisor, completed._id, { title: 'Review alternatives', ownerRole: 'Advisor', dueDate: '2030-01-06' });
    const races = await Promise.allSettled([
      updateAction(student, completed._id, task.id, { expectedVersion: 1, status: 'InProgress', progressNote: 'First progress update' }),
      updateAction(student, completed._id, task.id, { expectedVersion: 1, status: 'Completed', progressNote: 'Second progress update' })
    ]);
    assert.equal(races.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(races.find(result => result.status === 'rejected').reason.status, 409);
    const saved = await ConsultationAction.findById(task.id).lean();
    assert.equal(saved.history.length, 2);
    const ready = await updateAction(student, completed._id, task.id, { expectedVersion: saved.version, status: 'Completed', progressNote: 'Confirmed with the lab.' });
    await updateAction(advisor, completed._id, task.id, { expectedVersion: ready.version, status: 'Closed' });
    const reread = await listActions(student, completed._id);
    assert.equal(reread.actions.find(item => item.id === task.id).history.length, 4);
    assert.equal(reread.actions.find(item => item.id === task.id).canUpdate, false);
    assert.equal(JSON.stringify(reread).includes('DO-NOT-EXPOSE'), false);
    await assert.rejects(listActions({ _id: strangerUserId, role: 'Student' }, completed._id), error => error.status === 404);
    await assert.rejects(listActions({ _id: advisor2Id, role: 'Advisor' }, completed._id), error => error.status === 404);
    const list = await listConsultations(student);
    assert.equal(list.consultations.length, 1);
    assert.equal(list.consultations[0].actionCount, 2);
    assert.equal(list.consultations[0].completedActionCount, 1);
    assert.equal(JSON.stringify(list).includes('DO-NOT-EXPOSE'), false);
    const report = await consultationOverview({ role: 'Coordinator' }, { fromDate: '2030-01-07', toDate: '2030-01-07' }, new Date('2030-01-07T12:00:00Z'));
    assert.equal(report.totals.bookings, 5);
    assert.equal(report.totals.occupiedMinutes, 90);
    assert.equal(report.totals.availableMinutes, 150);
    assert.equal(report.totals.utilizationPercent, 60);
    assert.equal(report.totals.attendancePercent, 50);
    assert.equal(report.totals.followUps.total, 2);
    assert.equal(report.totals.followUps.overdue, 1);
    assert.equal(report.totals.followUps.completionPercent, 50);
    assert.equal(JSON.stringify(report).includes('DO-NOT-EXPOSE'), false);
    assert.equal(JSON.stringify(report).includes('Confirm lab slots'), false);
    assert.equal(JSON.stringify(report).includes('64-15301'), false);
    const filtered = await consultationOverview({ role: 'Administrator' }, { fromDate: '2030-01-07', toDate: '2030-01-07', advisor: String(advisorId) });
    assert.equal(filtered.totals.bookings, 4);
    assert.equal(filtered.byAdvisor.length, 1);
  } finally {
    if (mongoose.connection.readyState) {
      if (owned && mongoose.connection.name === databaseName && await mongoose.connection.db.collection('_test_owner').findOne({ token })) await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
