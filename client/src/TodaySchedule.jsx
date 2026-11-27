import { useId } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { meetingsForCampusDate } from './calendarLayout';
import './TodaySchedule.css';

export function ScheduleLoadStatus({ request, label = 'Loading your schedule' }) {
  if (request.loading) return <LoadingIndicator label={label} />;
  if (!request.error) return null;
  return <div className="student-schedule-error">
    <p role="alert">{request.error}</p>
    <ActionButton type="button" className="secondary" onClick={request.refresh}>Try again</ActionButton>
  </div>;
}

export default function TodaySchedule({ request, date, emptyMessage = 'Your schedule is not available yet.' }) {
  const headingId = useId();
  const { data, loading, error } = request;
  const schedule = data?.schedule;
  const meetings = meetingsForCampusDate(schedule?.events || [], date);

  return <section className="student-today" aria-labelledby={headingId}>
    <header className="student-today-heading">
      <span className="student-today-icon"><Icon name="calendar" size={21} /></span>
      <div>
        <h2 id={headingId}>Today’s schedule</h2>
        <p>Campus local time</p>
      </div>
      {!loading && !error && meetings.length > 0 && <span className="student-today-count">
        {meetings.length} {meetings.length === 1 ? 'class' : 'classes'}
      </span>}
    </header>
    <div className="student-today-body">
      {loading || error ? <ScheduleLoadStatus request={request} label="Loading today’s schedule" />
        : !schedule ? <p role="status">{data?.message || emptyMessage}</p>
          : meetings.length === 0 ? <p role="status">No classes scheduled today.</p>
            : <ol className="student-today-meetings" role="list">{meetings.map((meeting, index) => <li key={meeting.id || index} data-meeting-type={meeting.type}>
              <div className="student-meeting-time">
                <time dateTime={meeting.startTime}>{meeting.startTime}</time>
                <span>– <time dateTime={meeting.endTime}>{meeting.endTime}</time></span>
              </div>
              <div className="student-meeting-details">
                <span className="student-meeting-code">{meeting.courseCode}</span>
                <strong>{meeting.courseName}</strong>
                <div className="student-meeting-meta">
                  <span className="student-meeting-type">{meeting.type}{meeting.groupNumber != null && ` · Group ${meeting.groupNumber}`}</span>
                  <span className="student-meeting-room"><Icon name="location" size={13} />{meeting.room || 'Room unavailable'}</span>
                </div>
              </div>
            </li>)}</ol>}
    </div>
  </section>;
}
