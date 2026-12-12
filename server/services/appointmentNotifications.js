const Notification = require('../models/Notification');
const AppointmentDelivery = require('../models/AppointmentDelivery');
const Appointment = require('../models/Appointment');
const { reminderLeadTimeMinutes, version: policyVersion } = require('./appointmentPolicy');
const transaction = require('./transactions');
const { createInAppNotification } = require('./notificationService');

function appointmentMessage(appointment, kind) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: appointment.timeZoneAtBooking, dateStyle: 'medium', timeStyle: 'short'
  }).format(new Date(appointment.startAt));
  const titles = {
    Confirmation: 'Appointment confirmed', Cancellation: 'Appointment cancelled',
    Reschedule: 'Appointment rescheduled', Reminder: 'Appointment reminder'
  };
  return {
    type: `Appointment${kind}`, title: titles[kind],
    message: `${titles[kind]}: ${appointment.purpose} on ${time} (${appointment.timeZoneAtBooking}), ` +
      `${appointment.durationMinutes} minutes.` +
      (kind === 'Reschedule' ? ' This replaces your previous booking.' : '')
  };
}

async function queueAppointmentChange(appointment, recipient, session, kind) {
  await createInAppNotification({
    ...appointmentMessage(appointment, kind), recipient,
    relatedEntityType: 'Appointment', relatedEntityId: appointment._id
  }, session);
  await AppointmentDelivery.create([
    { appointment: appointment._id, recipient, channel: 'Email', kind,
      dedupeKey: `${appointment._id}:${appointment.status}:Email` },
    { appointment: appointment._id, recipient, channel: 'Calendar', kind: 'CalendarSync',
      dedupeKey: `${appointment._id}:${appointment.status}:Calendar` }
  ], { session, ordered: true });
}

// Old rescheduled records need calendar cleanup, but only the replacement
// generates the student-facing rescheduling message.
async function queueCalendarRemoval(appointment, recipient, session) {
  await AppointmentDelivery.create([{
    appointment: appointment._id, recipient, channel: 'Calendar', kind: 'CalendarSync',
    dedupeKey: `${appointment._id}:${appointment.status}:Calendar`
  }], { session });
}

async function queueReminder(appointment, recipient) {
  const key = `${appointment._id}:Reminder:${reminderLeadTimeMinutes}`;
  // The unique notification index and delivery index protect overlapping runs.
  // Both channels are recorded atomically and survive a process restart.
  return transaction(async session => {
    // Serialize reminder creation with cancellation/rescheduling. A stale scan
    // must not create a new reminder after the booking has been released.
    const locked = await Appointment.updateOne({ _id: appointment._id, status: 'Booked' },
      { $inc: { __v: 1 } }, { session });
    if (!locked.matchedCount) return;
    await Notification.updateOne({ dedupeKey: `${key}:InApp` }, { $setOnInsert: {
      ...appointmentMessage(appointment, 'Reminder'), recipient, channel: 'InApp',
      relatedEntityType: 'Appointment', relatedEntityId: appointment._id,
      dedupeKey: `${key}:InApp`
    } }, { session, upsert: true, runValidators: true, setDefaultsOnInsert: true });
    await AppointmentDelivery.updateOne({ dedupeKey: `${key}:Email` }, { $setOnInsert: {
      appointment: appointment._id, recipient, channel: 'Email', kind: 'Reminder',
      leadTimeMinutes: reminderLeadTimeMinutes, policyVersion,
      dedupeKey: `${key}:Email`
    } }, { session, upsert: true, runValidators: true, setDefaultsOnInsert: true });
  });
}

module.exports = { appointmentMessage, queueAppointmentChange, queueCalendarRemoval, queueReminder };
