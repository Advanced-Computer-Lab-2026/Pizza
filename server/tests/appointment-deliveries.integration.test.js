require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');
const Appointment = require('../models/Appointment');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const AdvisorAvailability = require('../models/AdvisorAvailability');
const Notification = require('../models/Notification');
const { bookAppointment, cancelAppointment, rescheduleAppointment } = require('../services/appointments');
const { enqueueDueReminders, processAppointmentDeliveries } = require('../services/appointmentDeliveries');

test('REQ149–150 persist lifecycle deliveries atomically, suppress obsolete work and deduplicate reminders', {
  skip: process.env.RUN_ISOLATED_DB_TEST !== '1' || !process.env.MONGO_URI, timeout: 120000
}, async t => {
  const token = randomUUID();
  const databaseName = `pizza_req149_${token.replaceAll('-', '').slice(0, 16)}`;
  let owned = false;
  const oldHost = process.env.SMTP_HOST, oldFrom = process.env.SMTP_FROM;
  process.env.SMTP_HOST = 'smtp.example.test';
  process.env.SMTP_FROM = 'advising@guc.edu.eg';
  const emails = [];
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async message => {
    emails.push(message); return { accepted: [message.to] };
  } }));
  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: databaseName, autoIndex: false, autoCreate: false,
      serverSelectionTimeoutMS: 10000 });
    assert.equal(mongoose.connection.name, databaseName);
    const db = mongoose.connection.db;
    assert.equal((await db.listCollections().toArray()).length, 0);
    await db.collection('_test_owner').insertOne({ token });
    owned = true;
    const userId = new mongoose.Types.ObjectId(), advisorId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    await db.collection('users').insertMany([
      { _id: userId, fullName: 'Delivery Test Student', email: 'delivery@student.guc.edu.eg', role: 'Student', accountStatus: 'Active' },
      { _id: advisorId, fullName: 'Delivery Test Advisor', role: 'Advisor', accountStatus: 'Active', inAdvisingSystem: true }
    ]);
    await db.collection('studentprofiles').insertOne({ _id: studentId, user: userId, studentType: 'Advising', assignedAdvisor: advisorId });
    await AppointmentPolicy.create({ scope: 'global', version: 1, updatedBy: advisorId,
      bookingNotice: { minimumLeadTimeMinutes: 0 }, cancellationNotice: { minimumLeadTimeMinutes: 0 },
      reminders: [{ leadTimeMinutes: 60 }] });
    await AdvisorAvailability.create({ advisor: advisorId, timeZone: 'Africa/Cairo', appointmentDurationMinutes: 30,
      weeklyWindows: [{ weekday: 1, startTime: '09:00', endTime: '12:00' }], blockedPeriods: [] });
    for (const model of [Appointment, AdvisorAvailability, Notification, AppointmentDelivery]) await model.createIndexes();
    // Collections used inside transactions must exist before the first booking.
    await db.createCollection('calendarintegrations');

    const booked = await bookAppointment(userId, { startAt: '2030-01-07T07:00:00.000Z', purpose: 'Schedule Review' });
    assert.equal(await AppointmentDelivery.countDocuments(), 2);
    assert.equal(await Notification.countDocuments({ type: 'AppointmentConfirmation', recipient: userId }), 1);
    const deliveryCount = await AppointmentDelivery.countDocuments();
    await assert.rejects(rescheduleAppointment(userId, booked._id, { startAt: '2030-01-07T20:00:00.000Z' }));
    assert.equal((await Appointment.findById(booked._id)).status, 'Booked');
    assert.equal(await AppointmentDelivery.countDocuments(), deliveryCount, 'Failed reschedule must not queue work.');

    const { replacement } = await rescheduleAppointment(userId, booked._id, { startAt: '2030-01-07T08:00:00.000Z' });
    assert.equal(await AppointmentDelivery.countDocuments(), 5);
    await processAppointmentDeliveries();
    assert.equal(emails.length, 1, 'A reschedule should send the replacement confirmation and suppress the obsolete original.');
    assert.match(emails[0].subject, /rescheduled/);
    assert.match(emails[0].text, /10:00.*Africa\/Cairo/);
    await cancelAppointment(userId, replacement._id);
    assert.equal(await AppointmentDelivery.countDocuments(), 7);
    await processAppointmentDeliveries();
    assert.equal(emails.length, 2, 'Cancellation after a delivered reschedule should send a separate cancellation email.');
    assert.match(emails[1].subject, /cancelled/);
    assert.equal(await AppointmentDelivery.countDocuments({ status: 'Pending' }), 0);
    assert.equal((await Appointment.findById(replacement._id)).status, 'Cancelled');

    const next = await bookAppointment(userId, { startAt: '2030-01-07T09:00:00.000Z', purpose: 'Extra Hours' });
    const dueAt = new Date('2030-01-07T08:00:00.000Z');
    await enqueueDueReminders(dueAt);
    await enqueueDueReminders(dueAt);
    assert.equal(await Notification.countDocuments({ type: 'AppointmentReminder', relatedEntityId: next._id }), 1);
    assert.equal(await AppointmentDelivery.countDocuments({ appointment: next._id, kind: 'Reminder' }), 1);
    await cancelAppointment(userId, next._id);
    await processAppointmentDeliveries({ now: dueAt });
    assert.equal(emails.filter(message => message.subject.includes('reminder')).length, 0,
      'A queued reminder must be suppressed after cancellation.');
  } finally {
    if (oldHost === undefined) delete process.env.SMTP_HOST; else process.env.SMTP_HOST = oldHost;
    if (oldFrom === undefined) delete process.env.SMTP_FROM; else process.env.SMTP_FROM = oldFrom;
    if (mongoose.connection.readyState) {
      if (owned && mongoose.connection.name === databaseName &&
          await mongoose.connection.db.collection('_test_owner').findOne({ token })) await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
