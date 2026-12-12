import { useState } from 'react';
import Icon from './ui/Icon';
import { calendarConflicts } from './scheduleConflicts';
import { layoutDayEvents } from './calendarLayout';

const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const minutes = time => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; };
const hourLabel = hour => `${String(hour).padStart(2, '0')}:00`;

export default function WeeklyCalendar({ schedule, title = 'Your week at a glance' }) {
  const [view, setView] = useState(() => window.matchMedia('(max-width: 700px)').matches ? 'agenda' : 'week');
  const events = schedule.events || [];
  const overlaps = calendarConflicts(events);
  const firstHour = Math.min(8, ...events.map(event => Math.floor(minutes(event.startTime) / 60)));
  const lastHour = Math.min(24, Math.max(18, ...events.map(event => Math.ceil(minutes(event.endTime) / 60))));
  const height = (lastHour - firstHour) * 72;
  const hours = Array.from({ length: lastHour - firstHour }, (_, index) => firstHour + index);
  const contactHours = events.reduce((total, event) => total + minutes(event.endTime) - minutes(event.startTime), 0) / 60;
  const eventsFor = day => events.map((event, index) => ({ ...event, conflict: overlaps.has(index) })).filter(event => event.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
  return <section className="calendar-panel" aria-label="Weekly timetable">
    <div className="schedule-stats">
      <div><strong>{new Set(events.map(event => event.courseCode)).size}</strong><span>Scheduled courses</span></div>
      <div><strong>{events.length}</strong><span>Weekly meetings</span></div>
      <div><strong>{Number(contactHours.toFixed(1))} h</strong><span>Weekly contact time</span></div>
      <div><strong>{days.filter(day => !events.some(event => event.day === day)).length}</strong><span>{schedule.issues?.length ? 'Days without meetings' : 'Days off'}</span></div>
    </div>
    <div className="calendar-toolbar"><div>{title && <h3>{title}</h3>}<p>Campus local time · Saturday to Friday{view === 'week' ? ' · Scroll horizontally for all days' : ''}</p></div>
      <div className="calendar-tools"><ul className="calendar-legend" aria-label="Meeting types"><li>Lecture</li><li className="legend-tutorial">Tutorial</li><li className="legend-lab">Lab</li></ul>
        <div className="view-switch" role="group" aria-label="Timetable view"><button type="button" aria-pressed={view === 'week'} onClick={() => setView('week')}>Week</button><button type="button" aria-pressed={view === 'agenda'} onClick={() => setView('agenda')}>Agenda</button></div>
      </div>
    </div>
    {overlaps.size > 0 && <p className="alert error calendar-conflict" role="status"><strong>Overlapping meetings need attention.</strong> {overlaps.size} meetings share a time. Check the marked classes below before making schedule changes.</p>}
    {view === 'week' ? <div className="timetable-scroll" tabIndex={0} role="region" aria-label="Weekly timetable. Scroll horizontally to see every day, or choose Agenda for a list.">
      <div className="timetable"><div className="time-axis"><div>TIME</div><section style={{ height }} aria-hidden="true">{hours.map(hour => <span className="time-label" key={hour} style={{ top: 48 + (hour - firstHour) * 72 + 8 }}>{hourLabel(hour)}</span>)}</section></div>
        {days.map(day => {
          const dayEvents = layoutDayEvents(eventsFor(day));
          return <section className="timeline-day" key={day} aria-label={day}><h4>{day}</h4><div className="day-track" style={{ height }}>
            {!dayEvents.length && <span className="timeline-empty">{schedule.issues?.length ? 'No meetings' : 'Day off'}</span>}
            {dayEvents.map((event, index) => {
              // Split overlapping cards into columns so every meeting stays visible.
              return <article key={event.id || index} className={`timeline-event event-${event.type?.toLowerCase()} ${event.conflict ? 'has-conflict' : ''}`} style={{ top: (minutes(event.startTime) - firstHour * 60) * 1.2 + 3, height: Math.max(28, (minutes(event.endTime) - minutes(event.startTime)) * 1.2 - 6), left: `calc(${event.column * 100 / event.columns}% + 5px)`, width: `calc(${100 / event.columns}% - 10px)`, right: 'auto' }} tabIndex={0} aria-label={`${event.courseCode}, ${event.courseName}, ${event.type}, ${event.startTime} to ${event.endTime}, room ${event.room}${event.conflict ? ', time conflict' : ''}`}>
                <small>{event.startTime}–{event.endTime}</small><strong>{event.courseCode}</strong><small>{event.courseName}</small><small>{event.type} · G{event.groupNumber}</small><small className="event-meta"><Icon name="location" size={10}/>{event.room || 'Room unavailable'}</small>{event.conflict && <small>⚠ Time conflict</small>}
              </article>;
            })}
          </div></section>;
        })}
      </div>
    </div> : <div className="agenda-list">{days.map(day => {
      const dayEvents = eventsFor(day);
      return <section key={day} className="agenda-day"><h4>{day}<span>{dayEvents.length ? `${dayEvents.length} meeting${dayEvents.length === 1 ? '' : 's'}` : schedule.issues?.length ? 'No meetings assigned' : 'Day off'}</span></h4>{dayEvents.map((event, index) => <article className="agenda-event" key={event.id || index}><strong>{event.startTime}<br/>– {event.endTime}</strong><div><strong>{event.courseCode} · {event.courseName}</strong><p>{event.type} · Group {event.groupNumber} · Room {event.room || 'unavailable'}{event.conflict && ' · ⚠ Time conflict'}</p></div></article>)}</section>;
    })}</div>}
  </section>;
}
