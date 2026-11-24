
const googleCalendar = require('@googleapis/calendar');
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
const { createGoogleOAuthClient, getGoogleAccountInfo, calendarLink, requireCalendarPermission } = require('./googleCalendar');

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

  const first = new Date(Date.UTC(
    start.getUTCFullYear(),
    start.getUTCMonth(),
    start.getUTCDate()
  ));

  const last = new Date(Date.UTC(
    end.getUTCFullYear(),
    end.getUTCMonth(),
    end.getUTCDate()
  ));

  for (const meeting of meetings) {
    if (!Object.hasOwn(DAYS, meeting.day)) throw new Error('A meeting has an invalid weekday.');
    const current = new Date(first);
    current.setUTCDate(current.getUTCDate() + (DAYS[meeting.day] - current.getUTCDay() + 7) % 7);
    if (current > last) continue;
    const date = dateKey(current);
    const count = Math.floor((last - current) / (7 * 24 * 60 * 60 * 1000)) + 1;
    const sourceKey = `${meeting.id}:weekly`;

    desired.set(sourceKey, {
      summary: `${meeting.courseCode} ${meeting.type}`,
      description: `${meeting.courseName}\nGroup: ${meeting.groupNumber}${meeting.instructor ? `\nInstructor: ${meeting.instructor}` : ''}`,
      location: meeting.room,
      recurrence: [`RRULE:FREQ=WEEKLY;COUNT=${count}`],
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
    Schedule.findOne({ student: student._id, term: term._id }),
    { instructors: true }
  );

  if (!schedule) {
    const error = new Error('Your schedule is not available yet.');
    error.status = 409;
    throw error;
  }

  const calendar = resolveCalendar(schedule);

  if (!studentCanView(student, schedule, calendar) ||
      (student.studentType === 'Advising' && schedule.status !== 'Processed')) {
    const error = new Error('Only a final assigned or processed schedule can be synchronized.');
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
  if (!desiredEvents.size) {
    const error = new Error('No class meetings fall within the configured teaching period.');
    error.status = 409;
    throw error;
  }

  const oauth2Client = createGoogleOAuthClient();

  oauth2Client.setCredentials({
    access_token: decryptToken(integration.accessToken),
    refresh_token: decryptToken(integration.refreshToken),
    expiry_date: integration.expiresAt?.getTime()
  });

  await requireCalendarPermission(oauth2Client);
  const account = await getGoogleAccountInfo(oauth2Client);
  if (account.id !== integration.providerAccountId) {
    const error = new Error('The connected Google account has changed. Reconnect Google Calendar before synchronizing.');
    error.status = 409;
    throw error;
  }
  integration.providerAccountEmail = account.email;

  const calendarApi = googleCalendar.calendar({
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
  // Open the relevant teaching week in the connected account, including past/future terms.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const startDate = dateKey(new Date(term.teachingStart));
  const endDate = dateKey(new Date(term.teachingEnd));
  integration.calendarUrl = calendarLink(account.email, today < startDate ? startDate : today > endDate ? endDate : today);

  await integration.save();

  return {
    synced: nextByKey.size,
    accountEmail: integration.providerAccountEmail,
    calendarUrl: integration.calendarUrl,
    teachingStart: startDate,
    teachingEnd: endDate,
    message: `Synchronized ${nextByKey.size} weekly class series to ${account.email} for ${startDate} to ${endDate} (${timeZone}).`
  };
}

module.exports = {
  syncGoogleCalendar,
  buildDesiredEvents,
  reconcileCalendarEvents
};
