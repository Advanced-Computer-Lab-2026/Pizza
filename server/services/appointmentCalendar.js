const { createHash } = require('node:crypto');
const googleCalendar = require('@googleapis/calendar');
const Appointment = require('../models/Appointment');
const CalendarIntegration = require('../models/CalendarIntegration');
const User = require('../models/User');
const { decryptToken, encryptToken } = require('./tokenEncryption');
const { createGoogleOAuthClient, getGoogleAccountInfo, requireCalendarPermission } = require('./googleCalendar');

const removesEvent = appointment => ['Cancelled', 'Rescheduled'].includes(appointment.status);
const missing = error => [404, 410].includes(Number(error?.code || error?.response?.status));

function appointmentEventId(appointmentId, accountId) {
  // Google permits base32hex IDs. A deterministic ID makes retries safe even
  // when Google succeeds but the process stops before MongoDB records success.
  return createHash('sha256').update(`guc-appointment:${accountId}:${appointmentId}`).digest('hex');
}

function buildAppointmentEvent(appointment, advisorName) {
  return {
    summary: `Advising consultation — ${appointment.purpose}`,
    description: `Consultation with ${advisorName || 'your Advisor'}.\nPurpose: ${appointment.purpose}`,
    start: { dateTime: new Date(appointment.startAt).toISOString(), timeZone: appointment.timeZoneAtBooking },
    end: { dateTime: new Date(appointment.endAt).toISOString(), timeZone: appointment.timeZoneAtBooking },
    extendedProperties: { private: { gucAppointmentId: String(appointment._id) } }
  };
}

async function reconcileAppointmentEvent(calendarApi, integration, appointment, advisorName) {
  const eventId = appointmentEventId(appointment._id, integration.providerAccountId);
  const params = { calendarId: integration.calendarId, eventId };
  if (removesEvent(appointment)) {
    try { await calendarApi.events.delete(params); }
    catch (error) { if (!missing(error)) throw error; }
    return;
  }
  const event = buildAppointmentEvent(appointment, advisorName);
  try {
    await calendarApi.events.update({ ...params, requestBody: event });
  } catch (error) {
    if (!missing(error)) throw error;
    try {
      await calendarApi.events.insert({ calendarId: integration.calendarId, requestBody: { ...event, id: eventId } });
    } catch (insertError) {
      if (Number(insertError?.code || insertError?.response?.status) !== 409) throw insertError;
      await calendarApi.events.update({ ...params, requestBody: event });
    }
  }
}

async function syncAppointmentCalendar(appointment, userId) {
  const integration = await CalendarIntegration.findOne({ user: userId, provider: 'Google' })
    .select('+accessToken +refreshToken');
  if (!integration) {
    await Appointment.updateOne({ _id: appointment._id }, { $set: {
      'calendarSync.status': 'NotConnected', 'calendarSync.lastAttemptAt': new Date()
    }, $unset: { 'calendarSync.errorCode': 1 } });
    return 'NotConnected';
  }
  try {
    if (!integration.refreshToken) throw new Error('Reconnect Google Calendar.');
    const auth = createGoogleOAuthClient();
    auth.setCredentials({
      access_token: decryptToken(integration.accessToken), refresh_token: decryptToken(integration.refreshToken),
      expiry_date: integration.expiresAt?.getTime()
    });
    await requireCalendarPermission(auth);
    const account = await getGoogleAccountInfo(auth);
    if (account.id !== integration.providerAccountId) throw new Error('Google account mismatch.');
    const advisor = await User.findById(appointment.advisor).select('fullName').lean();
    const api = googleCalendar.calendar({ version: 'v3', auth });
    await reconcileAppointmentEvent(api, integration, appointment, advisor?.fullName);

    // Cancellation/rescheduling may commit during Google's request. Reconcile
    // again against the latest status before marking this delivery successful.
    const current = await Appointment.findById(appointment._id).lean();
    if (current && removesEvent(current) !== removesEvent(appointment)) {
      await reconcileAppointmentEvent(api, integration, current, advisor?.fullName);
    }
    const credentials = auth.credentials;
    const tokens = {};
    if (credentials.access_token) tokens.accessToken = encryptToken(credentials.access_token);
    if (credentials.refresh_token) tokens.refreshToken = encryptToken(credentials.refresh_token);
    if (credentials.expiry_date) tokens.expiresAt = new Date(credentials.expiry_date);
    // Do not overwrite a connection changed concurrently in another session.
    await CalendarIntegration.updateOne({ _id: integration._id, providerAccountId: integration.providerAccountId,
      connectedAt: integration.connectedAt }, { $set: tokens });
    await Appointment.updateOne({ _id: appointment._id }, { $set: {
      'calendarSync.status': 'Synced', 'calendarSync.lastAttemptAt': new Date(), 'calendarSync.syncedAt': new Date()
    }, $unset: { 'calendarSync.errorCode': 1 } });
    return 'Synced';
  } catch (error) {
    // Persist a safe code, never provider response bodies or OAuth credentials.
    await Appointment.updateOne({ _id: appointment._id }, { $set: {
      'calendarSync.status': 'Failed', 'calendarSync.lastAttemptAt': new Date(),
      'calendarSync.errorCode': 'GOOGLE_SYNC_FAILED'
    } });
    throw error;
  }
}

module.exports = { appointmentEventId, buildAppointmentEvent, reconcileAppointmentEvent, syncAppointmentCalendar };
