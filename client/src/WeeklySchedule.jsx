import { useEffect, useState } from 'react';
import { api } from './api';
import RegisteredCourses from './RegisteredCourses';
import './WeeklySchedule.css';

const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const statusNames = { ReadyForReview: 'Ready for student review', ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval', AwaitingPaymentChoice: 'Awaiting payment choice',
  ReadyToProcess: 'Ready to process', Deferred: 'Deferred to next installment' };

export default function WeeklySchedule({ role, studentId = '', onError }) {
  const [input, setInput] = useState(studentId);
  const [target, setTarget] = useState(role === 'Student' ? 'me' : studentId);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const requestKey = `${target}:${revision}`;

  useEffect(() => {
    if (!target) return;
    let active = true;
    const path = role === 'Student' ? '/schedules/me' : `/schedules/students/${encodeURIComponent(target)}`;
    api(path).then(data => {
      if (active) setResult({ key: requestKey, data });
    }).catch(err => {
      if (!active) return;
      setError(err.message);
      setResult({ key: requestKey, data: null });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [target, role, requestKey, onError]);

  const loading = target && result?.key !== requestKey;
  const data = target && result?.key === requestKey && result.data;
  const schedule = data?.schedule;
  return <section className="weekly-schedule" aria-label="Weekly schedule">
    {role !== 'Student' && <form className="schedule-search" onSubmit={event => {
      event.preventDefault(); setError(''); setTarget(input.trim()); setRevision(value => value + 1);
    }}>
      <label htmlFor="schedule-student-id">Student ID{role === 'Advisor' ? ' (advising students)' : ''}</label>
      <div><input id="schedule-student-id" required pattern="[0-9]{2}-[0-9]{5}" maxLength={8} value={input} onChange={event => setInput(event.target.value)} placeholder="64-12345" />
        <button className="primary" disabled={Boolean(loading)}>View schedule</button></div>
    </form>}
    {loading && <p role="status">Loading weekly schedule…</p>}
    {!loading && error && <p className="alert error" role="alert">{error}</p>}
    {!target && <p className="empty">Enter a student ID to view their current weekly schedule.</p>}
    {data && <>
      <div className="schedule-heading"><div>
        <h2>{data.student.fullName || data.student.studentId}</h2>
        <p className="muted">{data.student.studentId} · {data.student.studentType} student{data.term && ` · ${data.term.termCode}`}</p>
      </div><button type="button" className="secondary" onClick={() => { setError(''); setRevision(value => value + 1); }}>Refresh</button></div>
      {!schedule ? <p className="empty" role="status">{data.message}</p> : <>
        <p><strong>{statusNames[schedule.status] || schedule.status}</strong> · {schedule.isFinal ? 'Final schedule' : 'Draft — not final'}
          {schedule.groupNumber != null && ` · Study group ${schedule.groupNumber}`} · Read only</p>
        <RegisteredCourses registration={schedule.registeredCourses} />
        {schedule.issues.length > 0 && <div className="alert error" role="status">
          <strong>Some schedule details need attention.</strong>
          <ul>{schedule.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>}
        <p className="muted">{schedule.issues.length ? 'Days without assigned meetings' : 'Days off'}: {schedule.daysOff.length ? schedule.daysOff.join(', ') : 'None'}. Times are campus local time.</p>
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
      </>}
    </>}
  </section>;
}
