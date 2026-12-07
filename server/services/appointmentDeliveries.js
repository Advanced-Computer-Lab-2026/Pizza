const { randomUUID } = require('node:crypto');
const Appointment = require('../models/Appointment');
const AppointmentPolicy = require('../models/AppointmentPolicy');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const CalendarIntegration = require('../models/CalendarIntegration');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { appointmentMessage, queueReminder } = require('./appointmentNotifications');
const { sendAppointmentEmail } = require('./appointmentEmail');
const { syncAppointmentCalendar } = require('./appointmentCalendar');

const RETRY_MS = 5 * 60_000;
const LEASE_MS = 10 * 60_000;
const POLL_MS = 30_000;

function reminderDue(appointment, leadTimeMinutes, now) {
  const start = new Date(appointment.startAt).getTime();
  const due = start - leadTimeMinutes * 60_000;
  // A zero-minute rule is delivered on the first worker tick at the start.
  // Bookings made inside an earlier reminder window receive confirmation only.
  return new Date(appointment.bookedAt).getTime() <= due && due <= now.getTime() &&
    (leadTimeMinutes === 0 ? now.getTime() < start + POLL_MS : now.getTime() < start);
}

async function enqueueDueReminders(now) {
  const policy = await AppointmentPolicy.findOne({ scope: 'global' }).lean();
  const rules = [...new Set((policy?.reminders || []).map(rule => rule.leadTimeMinutes))];
  if (!rules.length) return;
  const rows = await Appointment.find({ status: 'Booked', startAt: {
    $gte: new Date(now.getTime() - POLL_MS),
    $lte: new Date(now.getTime() + Math.max(...rules) * 60_000)
  } }).populate('student', 'user studentType').lean();
  for (const row of rows) {
    if (row.student?.studentType !== 'Advising' || !row.student.user) continue;
    for (const leadTimeMinutes of rules) {
      if (reminderDue(row, leadTimeMinutes, now)) {
        try { await queueReminder(row, row.student.user, { leadTimeMinutes }, policy.version); }
        catch (error) { if (error.code !== 11000) throw error; }
      }
    }
  }
}

async function enqueueCalendarSync(appointment, recipient, accountId, retry = false) {
  const dedupeKey = `${appointment._id}:${appointment.status}:Calendar:${accountId}${retry ? `:${randomUUID()}` : ''}`;
  await AppointmentDelivery.updateOne({ dedupeKey }, { $setOnInsert: {
    appointment: appointment._id, recipient, channel: 'Calendar', kind: 'CalendarSync', dedupeKey
  } }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
}

// Also catches appointments booked before the student connected Google Calendar.
async function enqueueConnectedCalendars(now) {
  const rows = await Appointment.find({ status: 'Booked', startAt: { $gte: now } })
    .populate('student', 'user studentType').lean();
  for (const appointment of rows) {
    if (appointment.student?.studentType !== 'Advising' || !appointment.student.user) continue;
    const integration = await CalendarIntegration.findOne({ user: appointment.student.user, provider: 'Google' })
      .select('providerAccountId').lean();
    if (!integration) continue;
    try { await enqueueCalendarSync(appointment, appointment.student.user, integration.providerAccountId); }
    catch (error) { if (error.code !== 11000) throw error; }
  }
}

async function requestAppointmentCalendarSync(userId) {
  const student = await StudentProfile.findOne({ user: userId, studentType: 'Advising' }).lean();
  if (!student) throw Object.assign(new Error('Only advising students may synchronize consultations.'), { status: 403 });
  const integration = await CalendarIntegration.findOne({ user: userId, provider: 'Google' }).lean();
  if (!integration) throw Object.assign(new Error('Connect Google Calendar before synchronizing consultations.'), { status: 409 });
  const rows = await Appointment.find({ student: student._id, $or: [
    { status: 'Booked', startAt: { $gte: new Date() } },
    { status: { $in: ['Cancelled', 'Rescheduled'] }, 'calendarSync.status': { $in: ['Pending', 'Failed'] } }
  ] }).lean();
  for (const appointment of rows) {
    await enqueueCalendarSync(appointment, userId, integration.providerAccountId, true);
    await Appointment.updateOne({ _id: appointment._id }, { $set: { 'calendarSync.status': 'Pending' } });
  }
  return { queued: rows.length, message: `${rows.length} appointment calendar update(s) queued. Refresh appointments shortly to check synchronization.` };
}

async function deliverJob(job, now) {
  const appointment = await Appointment.findById(job.appointment).lean();
  if (!appointment) return 'Skipped';
  // Revalidate the recipient against the live student record, never client IDs.
  const student = await StudentProfile.findOne({ _id: appointment.student, user: job.recipient, studentType: 'Advising' }).lean();
  if (!student) return 'Skipped';
  if (job.channel === 'Calendar') {
    const result = await syncAppointmentCalendar(appointment, job.recipient);
    return result === 'NotConnected' ? 'Skipped' : 'Sent';
  }
  if (job.kind === 'Reminder') {
    const policy = await AppointmentPolicy.findOne({ scope: 'global' }).lean();
    if (appointment.status !== 'Booked' || !reminderDue(appointment, job.leadTimeMinutes, now) ||
        !policy?.reminders?.some(rule => rule.leadTimeMinutes === job.leadTimeMinutes)) return 'Skipped';
  } else {
    const expectedStatus = job.kind === 'Cancellation' ? 'Cancelled' : 'Booked';
    if (appointment.status !== expectedStatus) return 'Skipped';
  }
  const recipient = await User.findOne({ _id: job.recipient, role: 'Student', accountStatus: 'Active' }).lean();
  if (!recipient) return 'Skipped';
  const message = appointmentMessage(appointment, job.kind);
  await sendAppointmentEmail({ email: recipient.email, ...message, deliveryKey: String(job._id) });
  await Notification.updateOne({ dedupeKey: `${job.dedupeKey}:receipt` }, { $setOnInsert: {
    ...message, recipient: job.recipient, channel: 'Email', relatedEntityType: 'Appointment',
    relatedEntityId: appointment._id, sentAt: now, dedupeKey: `${job.dedupeKey}:receipt`
  } }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
  return 'Sent';
}

async function processAppointmentDeliveries({ now = new Date(), limit = 50 } = {}) {
  const result = { sent: 0, skipped: 0, failed: 0 };
  for (let i = 0; i < limit; i++) {
    const leaseToken = randomUUID();
    const job = await AppointmentDelivery.findOneAndUpdate({
      nextAttemptAt: { $lte: now }, $or: [
        { status: 'Pending' }, { status: 'Processing', leaseUntil: { $lte: now } }
      ]
    }, { $set: { status: 'Processing', leaseToken, leaseUntil: new Date(now.getTime() + LEASE_MS) },
      $inc: { attempts: 1 } }, { returnDocument: 'after', sort: { nextAttemptAt: 1, _id: 1 } }).lean();
    if (!job) break;
    const filter = { _id: job._id, status: 'Processing', leaseToken };
    try {
      const status = await deliverJob(job, new Date(Math.max(now.getTime(), Date.now())));
      await AppointmentDelivery.updateOne(filter, { $set: { status, ...(status === 'Sent' ? { sentAt: new Date() } : {}) },
        $unset: { leaseToken: 1, leaseUntil: 1, lastError: 1 } });
      result[status === 'Sent' ? 'sent' : 'skipped']++;
    } catch (error) {
      await AppointmentDelivery.updateOne(filter, { $set: {
        status: 'Pending', nextAttemptAt: new Date(Math.max(now.getTime(), Date.now()) + RETRY_MS),
        lastError: job.channel === 'Calendar' ? 'GOOGLE_SYNC_FAILED' : error.deliveryCode || 'EMAIL_DELIVERY_FAILED'
      }, $unset: { leaseToken: 1, leaseUntil: 1 } });
      result.failed++;
    }
  }
  return result;
}

async function runAppointmentDeliveries() {
  const now = new Date();
  await enqueueDueReminders(now);
  await enqueueConnectedCalendars(now);
  return processAppointmentDeliveries({ now });
}

module.exports = {
  reminderDue, enqueueDueReminders, enqueueConnectedCalendars, requestAppointmentCalendarSync,
  deliverJob, processAppointmentDeliveries, runAppointmentDeliveries, POLL_MS
};
