
const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  buildDesiredEvents,
  reconcileCalendarEvents
} = require('../services/googleCalendarSync');

test('creates events only on the meeting weekday within the teaching period', () => {
  const meetings = [
    {
      id: 'course1-lecture-0',
      courseCode: 'CSEN301',
      courseName: 'Computer Science',
      type: 'Lecture',
      groupNumber: 1,
      day: 'Monday',
      startTime: '09:00',
      endTime: '11:00',
      room: 'A101'
    }
  ];

  const term = {
    teachingStart: '2026-11-02',
    teachingEnd: '2026-11-08'
  };

  const events = buildDesiredEvents(meetings, term, 'Africa/Cairo');

  assert.equal(events.size, 1);

  const [sourceKey, event] = [...events.entries()][0];

  assert.equal(sourceKey, 'course1-lecture-0:weekly');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=1']);
  assert.equal(event.summary, 'CSEN301 Lecture');
  assert.equal(event.description, 'Computer Science\nGroup: 1');
  assert.equal(event.location, 'A101');
  assert.deepEqual(event.start, {
    dateTime: '2026-11-02T09:00:00',
    timeZone: 'Africa/Cairo'
  });
  assert.deepEqual(event.end, {
    dateTime: '2026-11-02T11:00:00',
    timeZone: 'Africa/Cairo'
  });
});

test('creates a recurring series for every matching weekday in the teaching period', () => {
  const meetings = [
    {
      id: 'course2-tutorial-0',
      courseCode: 'ELCT301',
      courseName: 'Electronics',
      type: 'Tutorial',
      groupNumber: 2,
      day: 'Wednesday',
      startTime: '12:00',
      endTime: '14:00',
      room: 'B202'
    }
  ];

  const term = {
    teachingStart: '2026-11-02',
    teachingEnd: '2026-11-15'
  };

  const events = buildDesiredEvents(meetings, term, 'Africa/Cairo');

  assert.equal(events.size, 1);
  const event = events.get('course2-tutorial-0:weekly');
  assert.equal(event.start.dateTime, '2026-11-04T12:00:00');
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY;COUNT=2']);
});

test('rejects invalid academic teaching dates', () => {
  assert.throws(
    () => buildDesiredEvents(
      [],
      {
        teachingStart: 'invalid-date',
        teachingEnd: '2026-11-08'
      },
      'Africa/Cairo'
    ),
    /academic teaching dates are invalid/
  );
});

test('rejects a teaching period whose start is after its end', () => {
  assert.throws(
    () => buildDesiredEvents(
      [],
      {
        teachingStart: '2026-11-15',
        teachingEnd: '2026-11-02'
      },
      'Africa/Cairo'
    ),
    /academic teaching dates are invalid/
  );
});


function createFakeCalendarApi() {
  let nextId = 1;
  const calls = {
    insert: [],
    update: [],
    delete: []
  };

  const events = new Map();

  return {
    calls,
    events,

    api: {
      events: {
        insert: async ({ requestBody }) => {
          const id = `google-event-${nextId++}`;
          events.set(id, { ...requestBody });
          calls.insert.push(id);
          return { data: { id } };
        },

        update: async ({ eventId, requestBody }) => {
          if (!events.has(eventId)) {
            const error = new Error('Event not found');
            error.code = 404;
            throw error;
          }

          events.set(eventId, { ...requestBody });
          calls.update.push(eventId);
          return { data: { id: eventId } };
        },

        delete: async ({ eventId }) => {
          if (!events.has(eventId)) {
            const error = new Error('Event not found');
            error.code = 404;
            throw error;
          }

          events.delete(eventId);
          calls.delete.push(eventId);
          return { data: {} };
        }
      }
    }
  };
}

function createFakeIntegration() {
  return {
    calendarId: 'primary',
    syncedEvents: [],
    saveCalls: 0,

    async save() {
      this.saveCalls++;
    }
  };
}

test('repeated synchronization updates existing events without inserting duplicates', async () => {
  const fake = createFakeCalendarApi();
  const integration = createFakeIntegration();

  const desired = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture' }]
  ]);

  await reconcileCalendarEvents(fake.api, integration, desired);
  const originalId = integration.syncedEvents[0].googleEventId;

  await reconcileCalendarEvents(fake.api, integration, desired);

  assert.equal(fake.calls.insert.length, 1);
  assert.equal(fake.calls.update.length, 1);
  assert.equal(integration.syncedEvents.length, 1);
  assert.equal(integration.syncedEvents[0].googleEventId, originalId);
  assert.equal(fake.events.size, 1);
});

test('changed schedule details update the existing Google event', async () => {
  const fake = createFakeCalendarApi();
  const integration = createFakeIntegration();

  const original = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture' }]
  ]);

  await reconcileCalendarEvents(fake.api, integration, original);
  const originalId = integration.syncedEvents[0].googleEventId;

  const changed = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture - Updated Room' }]
  ]);

  await reconcileCalendarEvents(fake.api, integration, changed);

  assert.equal(fake.calls.insert.length, 1);
  assert.equal(fake.calls.update.length, 1);
  assert.equal(fake.events.size, 1);
  assert.equal(integration.syncedEvents[0].googleEventId, originalId);
  assert.equal(fake.events.get(originalId).summary, 'CSEN301 Lecture - Updated Room');
});

test('removed schedule events are deleted from Google Calendar', async () => {
  const fake = createFakeCalendarApi();
  const integration = createFakeIntegration();

  const original = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture' }],
    ['tutorial-1:2026-11-03', { summary: 'CSEN301 Tutorial' }]
  ]);

  await reconcileCalendarEvents(fake.api, integration, original);

  const removedId = integration.syncedEvents.find(
    event => event.sourceKey === 'tutorial-1:2026-11-03'
  ).googleEventId;

  const remaining = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture' }]
  ]);

  await reconcileCalendarEvents(fake.api, integration, remaining);

  assert.deepEqual(
    integration.syncedEvents.map(event => event.sourceKey),
    ['lecture-1:2026-11-02']
  );
  assert.equal(fake.events.has(removedId), false);
  assert.equal(fake.calls.delete.length, 1);
});

test('a retry after a partial failure reuses the saved event ID', async () => {
  const fake = createFakeCalendarApi();
  const integration = createFakeIntegration();

  const desired = new Map([
    ['lecture-1:2026-11-02', { summary: 'CSEN301 Lecture' }],
    ['tutorial-1:2026-11-03', { summary: 'CSEN301 Tutorial' }]
  ]);

  const originalInsert = fake.api.events.insert;
  let shouldFail = true;

  fake.api.events.insert = async args => {
    if (shouldFail && fake.calls.insert.length === 1) {
      throw new Error('Simulated temporary failure');
    }

    return originalInsert(args);
  };

  await assert.rejects(
    reconcileCalendarEvents(fake.api, integration, desired),
    /Simulated temporary failure/
  );

  assert.equal(integration.syncedEvents.length, 1);
  const savedId = integration.syncedEvents[0].googleEventId;

  shouldFail = false;

  await reconcileCalendarEvents(fake.api, integration, desired);

  assert.equal(fake.calls.insert.length, 2);
  assert.equal(fake.calls.update.length, 1);
  assert.equal(integration.syncedEvents.length, 2);
  assert.equal(integration.syncedEvents[0].googleEventId, savedId);
  assert.equal(fake.events.size, 2);
});

test('migrating dated events to weekly series removes only tracked old events and is repeatable', async () => {
  const fake = createFakeCalendarApi();
  const integration = createFakeIntegration();
  await reconcileCalendarEvents(fake.api, integration, new Map([
    ['lecture-1:2026-11-02', {summary:'CSEN704 Lecture'}],
    ['lecture-1:2026-11-09', {summary:'CSEN704 Lecture'}]
  ]));
  fake.events.set('personal-event', {summary:'Personal appointment'});
  const desired = new Map([['lecture-1:weekly', {summary:'CSEN704 Lecture',recurrence:['RRULE:FREQ=WEEKLY;COUNT=2']}]]);
  await reconcileCalendarEvents(fake.api, integration, desired);
  await reconcileCalendarEvents(fake.api, integration, desired);
  assert.equal(fake.calls.insert.length,3);
  assert.equal(fake.calls.delete.length,2);
  assert.equal(integration.syncedEvents.length,1);
  assert.equal(fake.events.size,2);
  assert.equal(fake.events.get('personal-event').summary,'Personal appointment');
});

test('recurrence keeps campus wall time across Cairo daylight saving and includes both teaching endpoints', () => {
  const desired = buildDesiredEvents([{id:'lecture-1',courseCode:'CSEN704',courseName:'Software Engineering',type:'Lecture',
    groupNumber:1,day:'Monday',startTime:'10:00',endTime:'11:30',room:'C1'}],
  {teachingStart:'2026-10-26',teachingEnd:'2026-11-02'},'Africa/Cairo');
  const event = desired.get('lecture-1:weekly');
  assert.equal(event.start.dateTime,'2026-10-26T10:00:00');
  assert.equal(event.start.timeZone,'Africa/Cairo');
  assert.deepEqual(event.recurrence,['RRULE:FREQ=WEEKLY;COUNT=2']);
});
