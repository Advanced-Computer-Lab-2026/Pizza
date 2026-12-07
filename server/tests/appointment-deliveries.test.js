const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');
const googleCalendar = require('@googleapis/calendar');
const googleOAuth = require('@googleapis/oauth2');
const Appointment = require('../models/Appointment');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const Notification = require('../models/Notification');
const StudentProfile = require('../models/StudentProfile');
const CalendarIntegration = require('../models/CalendarIntegration');
const User = require('../models/User');
const { encryptToken } = require('../services/tokenEncryption');
const notifications = require('../services/appointmentNotifications');
const calendar = require('../services/appointmentCalendar');
const deliveries = require('../services/appointmentDeliveries');

const now = new Date('2030-01-07T06:00:00.000Z');
const appointment = {
  _id: '333333333333333333333333', student: '121212121212121212121212',
  advisor: '222222222222222222222222', status: 'Booked', purpose: 'Schedule Review',
  startAt: new Date('2030-01-07T07:00:00.000Z'), endAt: new Date('2030-01-07T07:30:00.000Z'),
  bookedAt: new Date('2030-01-06T00:00:00.000Z'), durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo'
};
const recipient = '111111111111111111111111';
function setEnv(t, key, value) {
  const previous = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}
const query = result => ({ select() { return this; }, populate() { return this; }, lean: async () => result,
  then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } });
const job = (values = {}) => ({
  _id: '444444444444444444444444', appointment: appointment._id, recipient,
  channel: 'Email', kind: 'Reminder', leadTimeMinutes: 60, dedupeKey: 'appointment:Reminder:60:Email', ...values
});

function deliveryMocks(t, { row = appointment, policy = { reminders: [{ leadTimeMinutes: 60 }] } } = {}) {
  const sent = [], receipts = [];
  t.mock.method(Appointment, 'findById', () => query(row));
  t.mock.method(StudentProfile, 'findOne', filter => {
    assert.equal(String(filter.user), recipient);
    assert.equal(String(filter._id), appointment.student);
    return query({ _id: appointment.student, user: recipient });
  });
  t.mock.method(AppointmentPolicy, 'findOne', () => query(policy));
  t.mock.method(User, 'findOne', () => query({ email: 'student@student.guc.edu.eg' }));
  t.mock.method(Notification, 'updateOne', async (...args) => { receipts.push(args); return {}; });
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async value => {
    sent.push(value); return { accepted: [value.to] };
  } }));
  setEnv(t, 'SMTP_HOST', 'smtp.example.test');
  setEnv(t, 'SMTP_FROM', 'advising@guc.edu.eg');
  return { sent, receipts };
}

test('REQ149 lifecycle queues in-app, email and calendar work in the booking transaction', async t => {
  const writes = [], session = {};
  t.mock.method(Notification, 'create', async (rows, options) => { writes.push({ rows, options }); return rows; });
  t.mock.method(AppointmentDelivery, 'create', async (rows, options) => { writes.push({ rows, options }); return rows; });
  await notifications.queueAppointmentChange(appointment, recipient, session, 'Confirmation');
  assert.equal(writes[0].rows[0].recipient, recipient);
  assert.equal(writes[0].rows[0].type, 'AppointmentConfirmation');
  assert.match(writes[0].rows[0].message, /09:00.*Africa\/Cairo/);
  assert.equal(writes[0].options.session, session);
  assert.deepEqual(writes[1].rows.map(row => row.channel), ['Email', 'Calendar']);
  assert.equal(writes[1].options.session, session);
  assert.equal(writes[1].rows[0].appointment, appointment._id);
});

test('REQ149 cancellation and reschedule messages reflect the new booking state', () => {
  assert.match(notifications.appointmentMessage(appointment, 'Cancellation').message, /cancelled/);
  assert.match(notifications.appointmentMessage(appointment, 'Reschedule').message, /replaces your previous booking/);
});

test('REQ149 durable queue failure propagates to abort the booking transaction', async t => {
  t.mock.method(Notification, 'create', async rows => rows);
  t.mock.method(AppointmentDelivery, 'create', async () => { throw new Error('outbox unavailable'); });
  await assert.rejects(notifications.queueAppointmentChange(appointment, recipient, {}, 'Confirmation'), /outbox unavailable/);
});

test('REQ149 reminder boundaries honor configured lead time, booking time and zero-minute rules', () => {
  assert.equal(deliveries.reminderDue(appointment, 60, now), true);
  assert.equal(deliveries.reminderDue(appointment, 60, new Date(now.getTime() - 1)), false);
  assert.equal(deliveries.reminderDue({ ...appointment, bookedAt: new Date(now.getTime() + 1) }, 60, now), false);
  assert.equal(deliveries.reminderDue(appointment, 60, appointment.startAt), false);
  assert.equal(deliveries.reminderDue(appointment, 0, appointment.startAt), true);
  assert.equal(deliveries.reminderDue(appointment, 0, new Date(appointment.startAt.getTime() + 30_000)), false);
});

test('REQ149 repeated reminder runs use stable dedupe keys without resetting read state', async t => {
  const session = { withTransaction: work => work(), endSession: async () => {} }, writes = [];
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(Appointment, 'updateOne', async (filter, update, options) => {
    assert.equal(filter.status, 'Booked'); assert.equal(options.session, session); return { matchedCount: 1 };
  });
  for (const model of [Notification, AppointmentDelivery]) {
    t.mock.method(model, 'updateOne', async (filter, update, options) => {
      assert.deepEqual(Object.keys(update), ['$setOnInsert']);
      assert.equal(options.session, session);
      writes.push(filter.dedupeKey); return {};
    });
  }
  await notifications.queueReminder(appointment, recipient, { leadTimeMinutes: 60 }, 1);
  await notifications.queueReminder(appointment, recipient, { leadTimeMinutes: 60 }, 2);
  assert.deepEqual(writes.slice(0, 2), writes.slice(2));
});

test('REQ149 a reminder scan racing with a cancelled booking creates no notifications', async t => {
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: work => work({}), endSession: async () => {} }));
  t.mock.method(Appointment, 'updateOne', async () => ({ matchedCount: 0 }));
  t.mock.method(Notification, 'updateOne', () => assert.fail('Cancelled appointment must not generate a reminder'));
  await notifications.queueReminder(appointment, recipient, { leadTimeMinutes: 60 }, 1);
});

test('REQ149 scheduler uses the current policy and generates only due reminders', async t => {
  t.mock.method(AppointmentPolicy, 'findOne', () => query({ version: 3, reminders: [
    { leadTimeMinutes: 60 }, { leadTimeMinutes: 60 }, { leadTimeMinutes: 15 }
  ] }));
  t.mock.method(Appointment, 'find', filter => {
    assert.equal(filter.status, 'Booked');
    return query([{ ...appointment, student: { user: recipient, studentType: 'Advising' } }]);
  });
  t.mock.method(mongoose, 'startSession', async () => ({ withTransaction: work => work({}), endSession: async () => {} }));
  t.mock.method(Appointment, 'updateOne', async () => ({ matchedCount: 1 }));
  const writes = [];
  t.mock.method(Notification, 'updateOne', async (...args) => { writes.push(args); return {}; });
  t.mock.method(AppointmentDelivery, 'updateOne', async () => ({}));
  await deliveries.enqueueDueReminders(now);
  assert.equal(writes.length, 1);
  assert.match(writes[0][0].dedupeKey, /Reminder:60:InApp$/);
});

test('REQ149 sends a due email to the live student email and records its delivery', async t => {
  const { sent, receipts } = deliveryMocks(t);
  assert.equal(await deliveries.deliverJob(job(), now), 'Sent');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'student@student.guc.edu.eg');
  assert.match(sent[0].text, /Schedule Review/);
  assert.equal(receipts[0][1].$setOnInsert.channel, 'Email');
  assert.equal(receipts[0][1].$setOnInsert.sentAt, now);
});

test('REQ149 successful rescheduling emails the replacement time and identifies it as replacing the previous booking', async t => {
  const { sent } = deliveryMocks(t, { row: { ...appointment,
    startAt: new Date('2030-01-07T08:00:00.000Z'), endAt: new Date('2030-01-07T08:30:00.000Z'),
    rescheduledFrom: '777777777777777777777777'
  } });
  assert.equal(await deliveries.deliverJob(job({ kind: 'Reschedule', dedupeKey: 'replacement:Booked:Email' }), now), 'Sent');
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /Appointment rescheduled/);
  assert.match(sent[0].text, /10:00.*Africa\/Cairo/);
  assert.match(sent[0].text, /replaces your previous booking/);
  assert.equal(sent[0].to, 'student@student.guc.edu.eg');
});

test('REQ149 suppresses stale confirmation/reminder emails and removed policy rules', async t => {
  const { sent } = deliveryMocks(t, { row: { ...appointment, status: 'Rescheduled' } });
  assert.equal(await deliveries.deliverJob(job(), now), 'Skipped');
  assert.equal(await deliveries.deliverJob(job({ kind: 'Confirmation' }), now), 'Skipped');
  assert.equal(sent.length, 0);
  deliveryMocks(t, { policy: { reminders: [] } });
  assert.equal(await deliveries.deliverJob(job(), now), 'Skipped');
});

test('REQ149 recipient ownership is rechecked before any external delivery', async t => {
  const { sent } = deliveryMocks(t);
  t.mock.method(StudentProfile, 'findOne', () => query(null));
  assert.equal(await deliveries.deliverJob(job(), now), 'Skipped');
  assert.equal(sent.length, 0);
});

test('REQ149 missing SMTP remains retryable rather than reporting an email as sent', async t => {
  const { sent } = deliveryMocks(t);
  setEnv(t, 'SMTP_HOST', undefined);
  await assert.rejects(deliveries.deliverJob(job(), now), error => error.deliveryCode === 'SMTP_NOT_CONFIGURED');
  assert.equal(sent.length, 0);
});

test('REQ149 a failed SMTP attempt is released for retry without changing the booking', async t => {
  deliveryMocks(t);
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail: async () => { throw new Error('provider secret must not be stored'); } }));
  let claims = 0;
  const updates = [];
  t.mock.method(AppointmentDelivery, 'findOneAndUpdate', (filter, update) => {
    assert.deepEqual(filter.$or[1], { status: 'Processing', leaseUntil: { $lte: now } });
    assert.ok(update.$set.leaseToken);
    return query(claims++ ? null : job({ leaseToken: update.$set.leaseToken }));
  });
  t.mock.method(AppointmentDelivery, 'updateOne', async (...args) => { updates.push(args); return {}; });
  const result = await deliveries.processAppointmentDeliveries({ now });
  assert.equal(result.failed, 1);
  assert.equal(updates[0][1].$set.status, 'Pending');
  assert.equal(updates[0][1].$set.lastError, 'EMAIL_DELIVERY_FAILED');
  assert.ok(updates[0][1].$set.nextAttemptAt > now);
  assert.equal(appointment.status, 'Booked');
});

test('REQ150 event IDs are stable, account-scoped and use valid Google characters', () => {
  const id = calendar.appointmentEventId(appointment._id, 'account-a');
  assert.match(id, /^[0-9a-v]{5,1024}$/);
  assert.equal(id, calendar.appointmentEventId(appointment._id, 'account-a'));
  assert.notEqual(id, calendar.appointmentEventId(appointment._id, 'account-b'));
  const event = calendar.buildAppointmentEvent(appointment, 'Dr Advisor');
  assert.equal(event.start.dateTime, appointment.startAt.toISOString());
  assert.equal(event.start.timeZone, 'Africa/Cairo');
  assert.equal(event.recurrence, undefined);
  assert.equal(JSON.stringify(event).includes('privateNotes'), false);
});

test('REQ150 repeated calendar sync updates the same event and never touches class events', async () => {
  const calls = [];
  const api = { events: { update: async params => { calls.push(params); }, insert: () => assert.fail('No duplicate event') } };
  const integration = { calendarId: 'primary', providerAccountId: 'account-a', syncedEvents: [{ sourceKey: 'class-series' }] };
  await calendar.reconcileAppointmentEvent(api, integration, appointment, 'Dr Advisor');
  await calendar.reconcileAppointmentEvent(api, integration, appointment, 'Dr Advisor');
  assert.equal(calls[0].eventId, calls[1].eventId);
  assert.deepEqual(integration.syncedEvents, [{ sourceKey: 'class-series' }]);
});

test('REQ150 missing event is inserted with the stable ID; competing insert converges by update', async () => {
  const calls = [];
  let updates = 0;
  const api = { events: {
    update: async params => { calls.push(['update', params]); if (!updates++) throw { code: 404 }; },
    insert: async params => { calls.push(['insert', params]); throw { code: 409 }; }
  } };
  await calendar.reconcileAppointmentEvent(api, { calendarId: 'primary', providerAccountId: 'account-a' }, appointment);
  assert.deepEqual(calls.map(call => call[0]), ['update', 'insert', 'update']);
  assert.equal(calls[1][1].requestBody.id, calls[0][1].eventId);
});

test('REQ150 cancelled and rescheduled bookings remove events and tolerate an already removed event', async () => {
  const deleted = [];
  const api = { events: { delete: async params => { deleted.push(params); throw { code: 410 }; } } };
  for (const status of ['Cancelled', 'Rescheduled']) {
    await calendar.reconcileAppointmentEvent(api, { calendarId: 'primary', providerAccountId: 'account-a' }, { ...appointment, status });
  }
  assert.equal(deleted.length, 2);
});

function calendarMocks(t, { failure = false, accountId = 'account-a', latest = appointment } = {}) {
  for (const [key, value] of Object.entries({ GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test',
    GOOGLE_REDIRECT_URI: 'http://localhost/callback', GOOGLE_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) })) setEnv(t, key, value);
  const integration = { _id: '555555555555555555555555', providerAccountId: 'account-a', calendarId: 'primary',
    accessToken: encryptToken('access'), refreshToken: encryptToken('refresh') };
  t.mock.method(CalendarIntegration, 'findOne', () => query(integration));
  t.mock.method(CalendarIntegration, 'updateOne', async () => ({}));
  t.mock.method(googleOAuth.auth, 'OAuth2', function() { return {
    credentials: {}, setCredentials() {}, getAccessToken: async () => ({ token: 'test' }),
    getTokenInfo: async () => ({ scopes: ['https://www.googleapis.com/auth/calendar.events'] })
  }; });
  t.mock.method(googleOAuth, 'oauth2', () => ({ userinfo: { get: async () => ({ data: { id: accountId } }) } }));
  t.mock.method(User, 'findById', () => query({ fullName: 'Advisor' }));
  t.mock.method(Appointment, 'findById', () => query(latest));
  const calls = [], writes = [];
  t.mock.method(googleCalendar, 'calendar', () => ({ events: {
    update: async params => { calls.push(['update', params]); if (failure) throw new Error('secret-provider-response'); },
    delete: async params => { calls.push(['delete', params]); }
  } }));
  t.mock.method(Appointment, 'updateOne', async (...args) => { writes.push(args); return {}; });
  return { calls, writes };
}

test('REQ150 sync failure is persisted safely while the appointment stays confirmed', async t => {
  const { writes } = calendarMocks(t, { failure: true });
  await assert.rejects(calendar.syncAppointmentCalendar(appointment, recipient));
  assert.equal(writes.at(-1)[1].$set['calendarSync.status'], 'Failed');
  assert.equal(writes.at(-1)[1].$set['calendarSync.errorCode'], 'GOOGLE_SYNC_FAILED');
  assert.equal(JSON.stringify(writes).includes('secret-provider-response'), false);
  assert.equal(appointment.status, 'Booked');
});

test('REQ150 mismatched connected account cannot write calendar events', async t => {
  const { calls } = calendarMocks(t, { accountId: 'account-b' });
  await assert.rejects(calendar.syncAppointmentCalendar(appointment, recipient), /mismatch/);
  assert.equal(calls.length, 0);
});

test('REQ150 cancellation during Google sync is reconciled before success is saved', async t => {
  const { calls, writes } = calendarMocks(t, { latest: { ...appointment, status: 'Cancelled' } });
  assert.equal(await calendar.syncAppointmentCalendar(appointment, recipient), 'Synced');
  assert.deepEqual(calls.map(call => call[0]), ['update', 'delete']);
  assert.equal(writes.at(-1)[1].$set['calendarSync.status'], 'Synced');
});

test('REQ150 disconnected calendar records NotConnected without an external call', async t => {
  const { calls, writes } = calendarMocks(t);
  t.mock.method(CalendarIntegration, 'findOne', () => query(null));
  assert.equal(await calendar.syncAppointmentCalendar(appointment, recipient), 'NotConnected');
  assert.equal(calls.length, 0);
  assert.equal(writes[0][1].$set['calendarSync.status'], 'NotConnected');
});

test('REQ150 manual retry scopes appointments to the authenticated advising student', async t => {
  t.mock.method(StudentProfile, 'findOne', filter => {
    assert.deepEqual(filter, { user: recipient, studentType: 'Advising' }); return query({ _id: appointment.student });
  });
  t.mock.method(CalendarIntegration, 'findOne', () => query({ providerAccountId: 'account-a' }));
  t.mock.method(Appointment, 'find', filter => {
    assert.equal(filter.student, appointment.student); return query([appointment]);
  });
  const writes = [];
  t.mock.method(AppointmentDelivery, 'updateOne', async (...args) => { writes.push(args); return {}; });
  t.mock.method(Appointment, 'updateOne', async () => ({}));
  const result = await deliveries.requestAppointmentCalendarSync(recipient);
  assert.equal(result.queued, 1);
  assert.equal(writes[0][1].$setOnInsert.recipient, recipient);
});

test('REQ150 normal students cannot queue consultation sync', async t => {
  t.mock.method(StudentProfile, 'findOne', () => query(null));
  await assert.rejects(deliveries.requestAppointmentCalendarSync(recipient), error => error.status === 403);
});
