import { useState } from 'react';
import Icon from './ui/Icon';
import WorkspaceOverview from './WorkspaceOverview';
import RegisteredCourses from './RegisteredCourses';
import SwapDestinations from './SwapDestinations';
import OpenSwapRequests from './OpenSwapRequests';
import SwapRequestHistory from './SwapRequestHistory';
import GoogleCalendarConnect from './GoogleCalendarConnect';
import ScheduleExportActions from './ScheduleExportActions';
import WeeklyCalendar from './WeeklyCalendar';
import TodaySchedule, { ScheduleLoadStatus } from './TodaySchedule';
import useCampusDate from './useCampusDate';
import useSchedule from './useSchedule';
import StudentScheduleQuality from './StudentScheduleQuality';
import './WeeklySchedule.css';
import './NormalStudentWorkspace.css';

function NormalStudentHome({ profile, onNavigate, scheduleStatus, request, onError }) {
  const date = useCampusDate();
  const [weekOpen, setWeekOpen] = useState(true);

  const { data } = request;
  const registration = data?.schedule?.registeredCourses;
  const courseCount = registration?.courses?.length ?? 0;
  const totalCredits = registration?.totalCreditHours;
  return <WorkspaceOverview profile={profile} onNavigate={onNavigate} date={date}
    currentTerm={data?.term || data?.schedule?.term}
    scheduleSummary={<TodaySchedule request={request} date={date} />}>
    <div className="admin-kpi-grid admin-kpi-grid--two" role="list" aria-label="Student metrics" style={{ marginTop: 16, marginBottom: 16 }}>
      <button type="button" className="admin-kpi-card admin-kpi-card--schwarz" onClick={() => onNavigate('registeredCourses')}>
        <span className="admin-kpi-icon"><Icon name="book" size={20} /></span>
        <div>
          <strong>{request.loading ? '—' : courseCount}</strong>
          <span>{Number.isFinite(totalCredits) ? `Registered Courses · ${totalCredits} cr` : 'Registered Courses'}</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <div className="admin-kpi-card admin-kpi-card--rot">
        <span className="admin-kpi-icon"><Icon name="calendar" size={20} /></span>
        <div>
          <strong>{scheduleStatus || 'Active'}</strong>
          <span>Schedule Status</span>
        </div>
      </div>
    </div>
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
    {data?.schedule?.isFinal && <StudentScheduleQuality key={request.requestKey} schedule={data.schedule} onRefresh={request.refresh} onError={onError} />}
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
  return <NormalStudentHome profile={profile} onNavigate={onNavigate} scheduleStatus={scheduleStatus} request={request} onError={onError} />;
}
