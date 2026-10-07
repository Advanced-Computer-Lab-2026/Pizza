const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

export default function WeeklyCalendar({ schedule }) {
  return (
        <div className="week-scroll" tabIndex={0} role="region" aria-label="Weekly calendar, scroll horizontally to see all seven days">
          <div className="week-calendar">
            {days.map(day => {
              const events = schedule.events.filter(event => event.day === day);
              return <section className="week-day" key={day} aria-label={day}>
                <h3>{day}</h3>
                {events.length === 0 ? <p className="day-off">{schedule.issues.length ? 'No assigned meetings' : 'Day off'}</p> : events.map(event => <article key={event.id} className={`week-event event-${event.type.toLowerCase()}`}>
                  <p className="meeting-time">{event.startTime}–{event.endTime}</p>
                  <h4>{event.courseCode}</h4><p>{event.courseName}</p>
                  <p><strong>{event.type}</strong> · Group {event.groupNumber}</p>
                  <p>Location: {event.room}</p>
                </article>)}
              </section>;
            })}
          </div>
        </div>
  );
}
