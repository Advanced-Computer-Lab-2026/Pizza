import { useEffect, useState } from 'react';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import Icon from './ui/Icon';
import WorkspaceOverview from './WorkspaceOverview';
import RegisteredCourses from './RegisteredCourses';
import SwapDestinations from './SwapDestinations';
import OpenSwapRequests from './OpenSwapRequests';
import SwapRequestHistory from './SwapRequestHistory';
import GoogleCalendarConnect from './GoogleCalendarConnect';
import ScheduleExportActions from './ScheduleExportActions';
import WeeklyCalendar from './WeeklyCalendar';
import { campusDateFormat, meetingsForCampusDate } from './calendarLayout';
import useSchedule from './useSchedule';
import './WeeklySchedule.css';
import './NormalStudentWorkspace.css';

function ScheduleLoadStatus({ request, label = 'Loading your schedule' }) {
  if (request.loading) return <LoadingIndicator label={label} />;
  if (!request.error) return null;
  return <div className="student-schedule-error">
    <p role="alert">{request.error}</p>
    <ActionButton type="button" className="secondary" onClick={request.refresh}>Try again</ActionButton>
  </div>;
}

function TodaySchedule({ request, date }) {
  const { data, loading, error } = request;
  const schedule = data?.schedule;
  const meetings = meetingsForCampusDate(schedule?.events || [], date);

  return <section className="student-today" aria-labelledby="student-today-title">
    <header className="student-today-heading">
      <span className="student-today-icon"><Icon name="calendar" size={21} /></span>
      <div>
        <h2 id="student-today-title">Today’s schedule</h2>
        <p>Campus local time</p>
      </div>
      {!loading && !error && meetings.length > 0 && <span className="student-today-count">
        {meetings.length} {meetings.length === 1 ? 'class' : 'classes'}
      </span>}
    </header>
    <div className="student-today-body">
      {loading || error ? <ScheduleLoadStatus request={request} label="Loading today’s schedule" />
        : !schedule ? <p>{data?.message || 'Your schedule is not available yet.'}</p>
          : meetings.length === 0 ? <p>No classes scheduled today.</p>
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

function NormalStudentHome({ profile, onNavigate, scheduleStatus, request }) {
  const [date, setDate] = useState(() => new Date());
  const [weekOpen, setWeekOpen] = useState(true);

  useEffect(() => {
    function updateDate() {
      const now = new Date();
      setDate(current => campusDateFormat.format(current) === campusDateFormat.format(now) ? current : now);
    }
    const timer = window.setInterval(updateDate, 60_000);
    document.addEventListener('visibilitychange', updateDate);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateDate);
    };
  }, []);

  const { data } = request;
  return <WorkspaceOverview profile={profile} onNavigate={onNavigate} scheduleStatus={scheduleStatus} date={date}
    scheduleSummary={<TodaySchedule request={request} date={date} />}>
    {data?.schedule && <details className="student-week" open={weekOpen} onToggle={event => setWeekOpen(event.currentTarget.open)}>
      <summary><Icon name="calendar" size={18} /><span>Full weekly timetable</span><Icon name="chevron" size={14} /></summary>
      {weekOpen && <div className="student-week-content">
        {data.schedule.issues?.length > 0 && <div className="alert error" role="status">
          <strong>Some schedule details need attention.</strong>
          <ul>{data.schedule.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>}
        <GoogleCalendarConnect compact />
        <WeeklyCalendar schedule={data.schedule} />
        <ScheduleExportActions role={profile.role} data={data} />
      </div>}
    </details>}
  </WorkspaceOverview>;
}

function StudentSwaps({ request, onError }) {
  const [swapRevision, setSwapRevision] = useState(0);
  const swapKey = `${request.requestKey}:${swapRevision}`;
  const refreshSwaps = () => setSwapRevision(value => value + 1);
  const finalSchedule = request.data?.schedule?.isFinal;

  return <div className="student-swaps">
    <ScheduleLoadStatus request={request} />
    {request.data && !finalSchedule && <p className="muted">{request.data.message || 'You can swap groups once your schedule is final.'}</p>}
    {finalSchedule && <>
      <SwapDestinations key={swapKey} onError={onError} onSubmitted={refreshSwaps} />
      <OpenSwapRequests key={`open:${swapKey}`} onError={onError} onCompleted={request.refresh} />
    </>}
    <SwapRequestHistory key={`history:${swapKey}`} onError={onError} onWithdrawn={refreshSwaps} />
  </div>;
}

export default function NormalStudentWorkspace({ page, profile, onNavigate, onError, formatScheduleStatus }) {
  const request = useSchedule('/schedules/me', onError, page);
  if (page === 'swaps') return <StudentSwaps request={request} onError={onError} />;
  if (page === 'registeredCourses') return request.loading || request.error
    ? <ScheduleLoadStatus request={request} label="Loading your registered courses" />
    : <RegisteredCourses standalone registration={request.data?.schedule?.registeredCourses} emptyMessage={request.data?.message} />;

  const scheduleStatus = formatScheduleStatus(request.data?.schedule?.status ?? profile.student?.scheduleStatus);
  return <NormalStudentHome profile={profile} onNavigate={onNavigate} scheduleStatus={scheduleStatus} request={request} />;
}
