
const { google } = require('googleapis');
const StudentProfile = require('../models/StudentProfile');
const Schedule = require('../models/Schedule');
const CalendarIntegration = require('../models/CalendarIntegration');
const {
  populateForView,
  resolveCalendar,
  studentCanView
} = require('./scheduleView');
const { getCurrentTerm } = require('../utils/currentTerm');
const { decryptToken, encryptToken } = require('./tokenEncryption');

const DAYS = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6
};

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

function buildDesiredEvents(meetings, term, timeZone) {
  const desired = new Map();

  const start = new Date(term.teachingStart);
  const end = new Date(term.teachingEnd);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    throw new Error('The academic teaching dates are invalid.');
  }

  const current = new Date(Date.UTC(
    start.getUTCFullYear(),
    start.getUTCMonth(),
    start.getUTCDate()
  ));

  const last = new Date(Date.UTC(
    end.getUTCFullYear(),
    end.getUTCMonth(),
    end.getUTCDate()
  ));

  while (current <= last) {
    const date = dateKey(current);
    const weekday = current.getUTCDay();

    for (const meeting of meetings) {
      if (DAYS[meeting.day] !== weekday) continue;

      const sourceKey = `${meeting.id}:${date}`;

      desired.set(sourceKey, {
        summary: `${meeting.courseCode} ${meeting.type}`,
        description: `${meeting.courseName}\nGroup: ${meeting.groupNumber}`,
        location: meeting.room,
        start: {
          dateTime: `${date}T${meeting.startTime}:00`,
          timeZone
        },
        end: {
          dateTime: `${date}T${meeting.endTime}:00`,
          timeZone
        }
      });
    }

    current.setUTCDate(current.getUTCDate() + 1);
  }

  return desired;
}

function isMissingGoogleEvent(error) {
  return [404, 410].includes(error?.code || error?.response?.status);
}

async function reconcileCalendarEvents(calendarApi, integration, desiredEvents) {
  const previousEvents = integration.syncedEvents || [];

  const previousByKey = new Map(
    previousEvents.map(event => [event.sourceKey, event])
  );

  const nextByKey = new Map(previousByKey);

  for (const [sourceKey, event] of desiredEvents) {
    const previous = previousByKey.get(sourceKey);
    let savedEvent;

    if (previous?.googleEventId) {
      try {
        const result = await calendarApi.events.update({
          calendarId: integration.calendarId,
          eventId: previous.googleEventId,
          requestBody: event
        });

        savedEvent = result.data;
      } catch (error) {
        if (!isMissingGoogleEvent(error)) throw error;

        const result = await calendarApi.events.insert({
          calendarId: integration.calendarId,
          requestBody: event
        });

        savedEvent = result.data;
      }
    } else {
      const result = await calendarApi.events.insert({
        calendarId: integration.calendarId,
        requestBody: event
      });

      savedEvent = result.data;
    }

    if (!savedEvent?.id) {
      throw new Error('Google did not return an event ID.');
    }

    nextByKey.set(sourceKey, {
      sourceKey,
      googleEventId: savedEvent.id,
      updatedAt: new Date()
    });

    integration.syncedEvents = [...nextByKey.values()];
    await integration.save();
  }

  const desiredKeys = new Set(desiredEvents.keys());

  for (const previous of previousEvents) {
    if (desiredKeys.has(previous.sourceKey)) continue;

    try {
      await calendarApi.events.delete({
        calendarId: integration.calendarId,
        eventId: previous.googleEventId
      });
    } catch (error) {
      if (!isMissingGoogleEvent(error)) throw error;
    }

    nextByKey.delete(previous.sourceKey);

    integration.syncedEvents = [...nextByKey.values()];
    await integration.save();
  }

  return nextByKey;
}

async function syncGoogleCalendar(userId) {
  const integration = await CalendarIntegration.findOne({
    user: userId,
    provider: 'Google'
  }).select('+accessToken +refreshToken');

  if (!integration?.refreshToken) {
    const error = new Error('Connect your Google Calendar again before synchronizing.');
    error.status = 409;
    throw error;
  }

  const student = await StudentProfile.findOne({ user: userId });

  if (!student) {
    const error = new Error('Student profile not found.');
    error.status = 404;
    throw error;
  }

  const term = await getCurrentTerm();

  if (!term) {
    const error = new Error('No current academic term is configured.');
    error.status = 409;
    throw error;
  }

  const schedule = await populateForView(
    Schedule.findOne({ student: student._id, term: term._id })
  );

  if (!schedule) {
    const error = new Error('Your schedule is not available yet.');
    error.status = 409;
    throw error;
  }

  const calendar = resolveCalendar(schedule);

  if (!studentCanView(student, schedule, calendar)) {
    const error = new Error('Your schedule is not available for synchronization.');
    error.status = 403;
    throw error;
  }

  if (calendar.issues.length) {
    const error = new Error('Your schedule has incomplete or conflicting meetings.');
    error.status = 409;
    throw error;
  }

  const timeZone = process.env.GOOGLE_TIME_ZONE || 'Africa/Cairo';
  const desiredEvents = buildDesiredEvents(calendar.events, term, timeZone);

  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );

  oauth2Client.setCredentials({
    access_token: decryptToken(integration.accessToken),
    refresh_token: decryptToken(integration.refreshToken),
    expiry_date: integration.expiresAt?.getTime()
  });

  await oauth2Client.getAccessToken();

  const calendarApi = google.calendar({
    version: 'v3',
    auth: oauth2Client
  });

  const nextByKey = await reconcileCalendarEvents(
  calendarApi,
  integration,
  desiredEvents
);

  const credentials = oauth2Client.credentials;

  if (credentials.access_token) {
    integration.accessToken = encryptToken(credentials.access_token);
  }

  if (credentials.refresh_token) {
    integration.refreshToken = encryptToken(credentials.refresh_token);
  }

  integration.expiresAt = credentials.expiry_date
    ? new Date(credentials.expiry_date)
    : integration.expiresAt;

  integration.syncedEvents = [...nextByKey.values()];
  integration.lastSyncAt = new Date();
  integration.lastSyncedSchedule = schedule._id;
  integration.lastSyncedScheduleVersion = schedule.version;

  await integration.save();

  return {
    synced: nextByKey.size,
    message: `Successfully synchronized ${nextByKey.size} university calendar events.`
  };
}

module.exports = {
  syncGoogleCalendar,
  buildDesiredEvents,
  reconcileCalendarEvents
};
