require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const StudentProfile = require('../models/StudentProfile');
const { saveAvailability } = require('../services/advisorAvailability');
const transaction = require('../services/transactions');
const { bookAppointment, cancelAppointment, rescheduleAppointment } = require('../services/appointments');

test('REQ 146 cancellation and rescheduling serialize with booking and preserve atomic history', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI,
  timeout: 120000
}, async () => {
  const token = randomUUID();
  const databaseName = `pizza_req146_${token.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000
    });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token });
    owned = true;

    const advisorId = new mongoose.Types.ObjectId();
    const advisorBId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const staffId = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      { _id: advisorId, fullName: 'REQ 146 Advisor', email: `${advisorId}@guc.edu.eg`, password: 'test', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true },
      { _id: advisorBId, fullName: 'REQ 146 Advisor B', email: `${advisorBId}@guc.edu.eg`, password: 'test', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true },
      { _id: studentUserId, fullName: 'REQ 146 Student', email: `${studentUserId}@student.guc.edu.eg`, password: 'test', role: 'Student', accountStatus: 'Active' }
    ]);
    await db.collection('studentprofiles').insertOne({
      _id: studentId, user: studentUserId, studentId: '27-00003', studentType: 'Advising',
      faculty: 'Engineering', major: 'CS', currentSemester: 1, assignedAdvisor: advisorId
    });
    await AppointmentPolicy.create({
      scope: 'global', bookingNotice: { minimumLeadTimeMinutes: 0 }, cancellationNotice: { minimumLeadTimeMinutes: 0 },
      reminders: [], version: 1, updatedBy: staffId
    });
    await AdvisorAvailability.create({
      advisor: advisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }], blockedPeriods: [], version: 1, bookingRevision: 0
    });
    await Appointment.createIndexes();
    await AdvisorAvailability.createIndexes();

    const createBooked = startAt => Appointment.create({
      student: studentId, advisor: advisorId, startAt: new Date(startAt), endAt: new Date(new Date(startAt).getTime() + 30 * 60_000),
      durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Schedule Review', status: 'Booked',
      policySnapshot: { version: 1, minimumBookingNoticeMinutes: 0 }
    });
    const setBlockedPeriods = async blockedPeriods => {
      const current = await AdvisorAvailability.findOne({ advisor: advisorId }).lean();
      return saveAvailability(advisorId, {
        expectedVersion: current.version,
        timeZone: current.timeZone,
        appointmentDurationMinutes: current.appointmentDurationMinutes,
        weeklyWindows: current.weeklyWindows,
        blockedPeriods
      });
    };
    const reassignStudent = advisor => transaction(async session => {
      const updated = await StudentProfile.updateOne({ _id: studentId }, { $set: { assignedAdvisor: advisor } }, { session });
      assert.equal(updated.matchedCount, 1);
    });
    const assertNoBookedOverlapWithBlock = async () => {
      const current = await AdvisorAvailability.findOne({ advisor: advisorId }).lean();
      const activeAppointments = await Appointment.find({ advisor: advisorId, status: 'Booked' }).lean();
      for (const blocked of current.blockedPeriods) for (const active of activeAppointments) {
        assert.equal(active.startAt < blocked.endAt && blocked.startAt < active.endAt, false,
          'No committed Booked appointment may overlap a committed blocked period.');
      }
    };

    const originalForCancel = await createBooked('2030-01-07T07:00:00.000Z');
    const cancellationRace = await Promise.allSettled([
      cancelAppointment(studentUserId, originalForCancel._id),
      bookAppointment(studentUserId, { startAt: '2030-01-07T07:00:00.000Z', purpose: 'Other' })
    ]);
    assert.equal(cancellationRace[0].status, 'fulfilled', 'Cancellation should commit or transactionally retry.');
    const cancelledOriginal = await Appointment.findById(originalForCancel._id).lean();
    assert.equal(cancelledOriginal.status, 'Cancelled');
    let active = await Appointment.find({ advisor: advisorId, status: 'Booked' }).lean();
    for (let left = 0; left < active.length; left++) for (let right = left + 1; right < active.length; right++) {
      assert.equal(active[left].startAt < active[right].endAt && active[right].startAt < active[left].endAt, false,
        'Concurrent booking and cancellation must not commit overlapping active appointments.');
    }

    await Appointment.deleteMany({ advisor: advisorId });
    const doubleCancel = await createBooked('2030-01-07T07:00:00.000Z');
    const doubleCancellation = await Promise.allSettled([
      cancelAppointment(studentUserId, doubleCancel._id),
      cancelAppointment(studentUserId, doubleCancel._id)
    ]);
    assert.equal(doubleCancellation.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal((await Appointment.findById(doubleCancel._id).lean()).status, 'Cancelled');

    await Appointment.deleteMany({ advisor: advisorId });
    const cancellationForBlockedRace = await createBooked('2030-01-07T07:00:00.000Z');
    const cancellationBlockedRace = await Promise.allSettled([
      cancelAppointment(studentUserId, cancellationForBlockedRace._id),
      setBlockedPeriods([{ startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z' }])
    ]);
    assert.equal(cancellationBlockedRace[0].status, 'fulfilled');
    assert.equal((await Appointment.findById(cancellationForBlockedRace._id).lean()).status, 'Cancelled');
    if (cancellationBlockedRace[1].status === 'fulfilled') {
      assert.equal((await AdvisorAvailability.findOne({ advisor: advisorId }).lean()).blockedPeriods.length, 1);
    } else {
      assert.equal(cancellationBlockedRace[1].reason.status, 409,
        'The blocked edit may lose the race and be rejected while the appointment is still Booked.');
    }
    await assertNoBookedOverlapWithBlock();
    await setBlockedPeriods([]);

    const bookingBlockedRace = await Promise.allSettled([
      bookAppointment(studentUserId, { startAt: '2030-01-07T07:00:00.000Z', purpose: 'Other' }),
      setBlockedPeriods([{ startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z' }])
    ]);
    assert.ok(bookingBlockedRace.some(result => result.status === 'fulfilled'));
    await assertNoBookedOverlapWithBlock();
    await setBlockedPeriods([]);
    await Appointment.deleteMany({ advisor: advisorId });

    await Appointment.deleteMany({ advisor: advisorId });
    const originalForReschedule = await createBooked('2030-01-07T07:00:00.000Z');
    const sameAppointmentRace = await Promise.allSettled([
      rescheduleAppointment(studentUserId, originalForReschedule._id, { startAt: '2030-01-07T07:30:00.000Z' }),
      rescheduleAppointment(studentUserId, originalForReschedule._id, { startAt: '2030-01-07T07:30:00.000Z' })
    ]);
    assert.equal(sameAppointmentRace.filter(result => result.status === 'fulfilled').length, 1);
    const history = await Appointment.find({ student: studentId }).sort({ startAt: 1 }).lean();
    const oldRecord = history.find(item => String(item._id) === String(originalForReschedule._id));
    const replacement = history.find(item => String(item._id) !== String(originalForReschedule._id));
    assert.equal(oldRecord.status, 'Rescheduled');
    assert.equal(String(oldRecord.rescheduledTo), String(replacement._id));
    assert.equal(String(replacement.rescheduledFrom), String(oldRecord._id));
    assert.equal(replacement.status, 'Booked');

    await Appointment.deleteMany({ advisor: advisorId });
    const source = await createBooked('2030-01-07T08:00:00.000Z');
    const destinationRace = await Promise.allSettled([
      rescheduleAppointment(studentUserId, source._id, { startAt: '2030-01-07T08:30:00.000Z' }),
      bookAppointment(studentUserId, { startAt: '2030-01-07T08:15:00.000Z', purpose: 'Other' })
    ]);
    active = await Appointment.find({ advisor: advisorId, status: 'Booked' }).sort({ startAt: 1 }).lean();
    for (let left = 0; left < active.length; left++) for (let right = left + 1; right < active.length; right++) {
      assert.equal(active[left].startAt < active[right].endAt && active[right].startAt < active[left].endAt, false,
        'Concurrent booking and rescheduling must not commit overlapping active appointments.');
    }
    if (destinationRace[0].status === 'rejected') {
      const preserved = await Appointment.findById(source._id).lean();
      assert.equal(preserved.status, 'Booked', 'A failed replacement reservation must preserve the original booking.');
    }

    await setBlockedPeriods([]);
    await Appointment.deleteMany({ advisor: advisorId });
    await reassignStudent(advisorId);
    const reassignmentCancellation = await createBooked('2030-01-07T07:00:00.000Z');
    const cancelReassignRace = await Promise.allSettled([
      cancelAppointment(studentUserId, reassignmentCancellation._id),
      reassignStudent(advisorBId)
    ]);
    assert.ok(cancelReassignRace.every(result => result.status === 'fulfilled'), 'Cancellation and reassignment should serialize and both commit.');
    const cancelledAfterReassign = await Appointment.findById(reassignmentCancellation._id).lean();
    assert.equal(cancelledAfterReassign.status, 'Cancelled');
    assert.equal(String(cancelledAfterReassign.advisor), String(advisorId));
    assert.equal(String((await StudentProfile.findById(studentId).lean()).assignedAdvisor), String(advisorBId));

    await reassignStudent(advisorId);
    const rescheduleForReassignment = await createBooked('2030-01-07T07:00:00.000Z');
    const rescheduleReassignRace = await Promise.allSettled([
      rescheduleAppointment(studentUserId, rescheduleForReassignment._id, { startAt: '2030-01-07T07:30:00.000Z' }),
      reassignStudent(advisorBId)
    ]);
    assert.ok(rescheduleReassignRace.every(result => result.status === 'fulfilled'), 'Rescheduling and reassignment should serialize and both commit.');
    const rescheduledAfterReassign = await Appointment.findById(rescheduleForReassignment._id).lean();
    const assignedReplacement = await Appointment.findById(rescheduledAfterReassign.rescheduledTo).lean();
    assert.equal(rescheduledAfterReassign.status, 'Rescheduled');
    assert.equal(String(rescheduledAfterReassign.advisor), String(advisorId));
    assert.equal(String(assignedReplacement.advisor), String(advisorId));

    await Appointment.deleteMany({ advisor: advisorId });
    await reassignStudent(advisorId);
    const rescheduleBlockedRaceSource = await createBooked('2030-01-07T07:00:00.000Z');
    const rescheduleBlockedRace = await Promise.allSettled([
      rescheduleAppointment(studentUserId, rescheduleBlockedRaceSource._id, { startAt: '2030-01-07T07:30:00.000Z' }),
      setBlockedPeriods([{ startAt: '2030-01-07T07:30:00.000Z', endAt: '2030-01-07T08:00:00.000Z' }])
    ]);
    assert.ok(rescheduleBlockedRace.some(result => result.status === 'fulfilled'));
    await assertNoBookedOverlapWithBlock();
    if (rescheduleBlockedRace[0].status === 'rejected') {
      assert.equal((await Appointment.findById(rescheduleBlockedRaceSource._id).lean()).status, 'Booked');
    }
  } finally {
    if (mongoose.connection.readyState) {
      if (owned && mongoose.connection.name === databaseName) {
        const marker = await mongoose.connection.db.collection('_test_owner').findOne({ token });
        if (marker) await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    }
  }
});
