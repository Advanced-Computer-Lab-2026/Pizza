require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const { bookAppointment } = require('../services/appointments');
const { saveAvailability } = require('../services/advisorAvailability');
const transaction = require('../services/transactions');

test('REQ 145 serializes same-slot, overlapping-slot, and booking-versus-block writes', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI,
  timeout: 120000
}, async () => {
  const token = randomUUID();
  const databaseName = `pizza_req145_${token.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: databaseName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token });
    owned = true;

    const advisorId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const staffId = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      { _id: advisorId, fullName: 'Test Advisor', email: `${advisorId}@guc.edu.eg`, password: 'test', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true },
      { _id: studentUserId, fullName: 'Test Student', email: `${studentUserId}@student.guc.edu.eg`, password: 'test', role: 'Student', accountStatus: 'Active' }
    ]);
    await db.collection('studentprofiles').insertOne({ _id: studentId, user: studentUserId, studentId: '27-00001', studentType: 'Advising', faculty: 'Engineering', major: 'CS', currentSemester: 1, assignedAdvisor: advisorId });
    await AppointmentPolicy.create({ scope: 'global', bookingNotice: { minimumLeadTimeMinutes: 0 }, cancellationNotice: { minimumLeadTimeMinutes: 0 }, reminders: [], version: 1, updatedBy: staffId });
    const availabilityValues = {
      advisor: advisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: [], version: 1, bookingRevision: 0
    };
    await AdvisorAvailability.create(availabilityValues);
    await Appointment.createIndexes();
    await AdvisorAvailability.createIndexes();

    const booking = startAt => bookAppointment(studentUserId, { startAt, purpose: 'Schedule Review' });
    const sameSlot = await Promise.allSettled([booking('2030-01-07T07:00:00.000Z'), booking('2030-01-07T07:00:00.000Z')]);
    assert.equal(sameSlot.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(await Appointment.countDocuments({ advisor: advisorId, status: 'Booked' }), 1);

    await Appointment.deleteMany({ advisor: advisorId });
    const overlap = await Promise.allSettled([booking('2030-01-07T07:00:00.000Z'), booking('2030-01-07T07:15:00.000Z')]);
    assert.equal(overlap.filter(result => result.status === 'fulfilled').length, 1);
    const booked = await Appointment.find({ advisor: advisorId, status: 'Booked' }).lean();
    assert.equal(booked.length, 1);

    await Appointment.deleteMany({ advisor: advisorId });
    const blockedEdit = saveAvailability(advisorId, {
      expectedVersion: 1, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: availabilityValues.weeklyWindows,
      blockedPeriods: [{ startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z' }]
    });
    const race = await Promise.allSettled([booking('2030-01-07T07:00:00.000Z'), blockedEdit]);
    const finalAvailability = await AdvisorAvailability.findOne({ advisor: advisorId }).lean();
    const finalBookings = await Appointment.find({ advisor: advisorId, status: 'Booked' }).lean();
    const blockPresent = finalAvailability.blockedPeriods.some(period => period.startAt < new Date('2030-01-07T07:30:00.000Z') && period.endAt > new Date('2030-01-07T07:00:00.000Z'));
    assert.equal(blockPresent && finalBookings.length > 0, false, 'A committed blocked period and booking must never overlap.');
    assert.ok(race.some(result => result.status === 'fulfilled'));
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

test('REQ 145 booking racing with advisor reassignment cannot commit against the old assignment', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI,
  timeout: 120000
}, async () => {
  const token = randomUUID();
  const databaseName = `pizza_req145_reassign_${token.replaceAll('-', '').slice(0, 12)}`;
  let owned = false;
  let releaseAssignment;
  let commandListener;
  let reassignment;
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      dbName: databaseName, autoCreate: false, autoIndex: false,
      serverSelectionTimeoutMS: 10000, monitorCommands: true
    });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0, 'Test database must be new and empty.');
    await db.collection('_test_owner').insertOne({ token });
    owned = true;

    const oldAdvisorId = new mongoose.Types.ObjectId();
    const newAdvisorId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const staffId = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      { _id: oldAdvisorId, fullName: 'Old Advisor', email: `${oldAdvisorId}@guc.edu.eg`, password: 'test', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true },
      { _id: newAdvisorId, fullName: 'New Advisor', email: `${newAdvisorId}@guc.edu.eg`, password: 'test', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true },
      { _id: studentUserId, fullName: 'Test Student', email: `${studentUserId}@student.guc.edu.eg`, password: 'test', role: 'Student', accountStatus: 'Active' }
    ]);
    await db.collection('studentprofiles').insertOne({
      _id: studentId, user: studentUserId, studentId: '27-00002', studentType: 'Advising',
      faculty: 'Engineering', major: 'CS', currentSemester: 1, assignedAdvisor: oldAdvisorId
    });
    await AppointmentPolicy.create({
      scope: 'global', bookingNotice: { minimumLeadTimeMinutes: 0 }, cancellationNotice: { minimumLeadTimeMinutes: 0 },
      reminders: [], version: 1, updatedBy: staffId
    });
    await AdvisorAvailability.create([
      { advisor: oldAdvisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30, weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: [], version: 1, bookingRevision: 0 },
      { advisor: newAdvisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30, weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '10:00' }], blockedPeriods: [], version: 1, bookingRevision: 0 }
    ]);
    await Appointment.createIndexes();
    await AdvisorAvailability.createIndexes();

    let assignmentLockedResolve;
    const assignmentLocked = new Promise(resolve => { assignmentLockedResolve = resolve; });
    const assignmentGate = new Promise(resolve => { releaseAssignment = resolve; });
    reassignment = transaction(async session => {
      const student = await StudentProfile.findById(studentId).session(session);
      student.assignedAdvisor = newAdvisorId;
      student.lastUpdate = new Date();
      await student.save({ session });
      assignmentLockedResolve();
      await assignmentGate;
    });
    await assignmentLocked;

    let bookingWriteStartedResolve;
    const bookingWriteStarted = new Promise(resolve => { bookingWriteStartedResolve = resolve; });
    commandListener = event => {
      if (event.commandName !== 'update' || event.command.update !== 'studentprofiles') return;
      const bookingUpdate = event.command.updates?.some(update =>
        String(update.q?._id) === String(studentId) && update.u?.$inc?.appointmentBookingRevision === 1);
      if (bookingUpdate) bookingWriteStartedResolve();
    };
    mongoose.connection.getClient().on('commandStarted', commandListener);
    const booking = bookAppointment(studentUserId, {
      startAt: '2030-01-07T07:00:00.000Z', purpose: 'Schedule Review'
    });
    let timeout;
    try {
      await Promise.race([
        bookingWriteStarted,
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Booking did not attempt its StudentProfile lock.')), 10000); })
      ]);
    } finally { clearTimeout(timeout); }

    releaseAssignment();
    await reassignment;
    const bookingOutcome = await Promise.allSettled([booking]);
    const currentStudent = await StudentProfile.findById(studentId).lean();
    const appointments = await Appointment.find({ student: studentId }).lean();
    assert.equal(String(currentStudent.assignedAdvisor), String(newAdvisorId));
    assert.ok(bookingOutcome[0].status === 'fulfilled' || bookingOutcome[0].reason?.status === 409,
      'booking must either retry against the new assignment or safely reject the stale attempt');
    assert.ok(appointments.length <= 1);
    if (appointments.length) {
      assert.equal(String(appointments[0].advisor), String(newAdvisorId),
        'a committed booking must reference the Advisor assigned after the serialized reassignment');
    } else {
      assert.equal(bookingOutcome[0].status, 'rejected');
    }
  } finally {
    if (releaseAssignment) releaseAssignment();
    if (reassignment) await reassignment.catch(() => {});
    if (commandListener && mongoose.connection.readyState) mongoose.connection.getClient().off('commandStarted', commandListener);
    if (mongoose.connection.readyState) {
      if (owned && mongoose.connection.name === databaseName) {
        const marker = await mongoose.connection.db.collection('_test_owner').findOne({ token });
        if (marker) await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    }
  }
});
