import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import GoogleCalendarConnect from './GoogleCalendarConnect';
import { useState } from 'react';
import TodaySchedule from './TodaySchedule';
import useCampusDate from './useCampusDate';
import useSchedule from './useSchedule';
import RegisteredCourses from './RegisteredCourses';
import './WeeklySchedule.css';

import WeeklyCalendar from './WeeklyCalendar';
import SlotChangeForm from './SlotChangeForm';
import SlotChangeRequests from './SlotChangeRequests';
import ScheduleExportActions from './ScheduleExportActions';
const statusNames = {
  ScheduleAssigned: 'Schedule assigned',
  SwapRequestOpen: 'Swap request open',
  SwapCompleted: 'Swap completed',
  SwapWithdrawn: 'Swap withdrawn',
  SwapExpired: 'Swap expired',
  Processed: 'Processed',
  ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice',
  ReadyToProcess: 'Ready to process',
  Deferred: 'Deferred to next installment'
};


export default function WeeklySchedule({ role, studentId = '', onError, onBack }) {
  const advisor = role === 'Advisor';
  const date = useCampusDate(advisor);
  const [input, setInput] = useState(studentId);
  const [target, setTarget] = useState(role === 'Student' ? 'me' : studentId);
  // REQ 40-41: a new slot-change request reloads only the request list.
  // REQ 42: a withdrawal reloads the schedule too, so that component can be requested again.
  const [slotRevision, setSlotRevision] = useState(0);
  const path = !target ? '' : role === 'Student' ? '/schedules/me' : `/schedules/students/${encodeURIComponent(target)}`;
  const request = useSchedule(path, onError);
  const { data, error, loading, refresh, requestKey } = request;
  const schedule = data?.schedule;
  const showToday = advisor && Boolean(target);
  const validId = /^[0-9]{2}-[0-9]{5}$/.test(input.trim());
  const idLabel = advisor ? 'Student ID (advising students)' : 'Student ID';
  const idInput = <input id="schedule-student-id" className={advisor ? 'search-input-field' : undefined}
    required pattern="[0-9]{2}-[0-9]{5}" maxLength={8} value={input} onChange={event => setInput(event.target.value)} placeholder="64-12345" />;

  return <section className={advisor ? 'weekly-schedule advisor-weekly-schedule' : 'weekly-schedule'} aria-label="Weekly schedule">
    {onBack && <ActionButton type="button" className="secondary back-action" onClick={onBack}>{advisor ? 'Back to student details' : 'Return to student list'}</ActionButton>}
    {role !== 'Student' && <form className={advisor ? 'student-search-panel advisor-schedule-search' : 'schedule-search'}
      role={advisor ? 'search' : undefined} onSubmit={event => {
      event.preventDefault(); setTarget(input.trim()); refresh();
    }}>
      {advisor ? <div className="student-search-heading"><h2><label htmlFor="schedule-student-id">{idLabel}</label></h2></div> :
        <label htmlFor="schedule-student-id">{idLabel}</label>}
      <div className={advisor ? 'search-bar-row' : undefined}>
        {advisor ? <div className="search-input-wrapper"><Icon name="search" className="search-icon" size={18} />{idInput}</div> : idInput}
        <ActionButton className={advisor ? 'primary search-btn' : 'primary'} disabled={loading || !validId} aria-busy={loading}
          title={!validId ? 'Enter a student ID in the format 64-12345' : undefined}>View schedule</ActionButton>
      </div>
      {!advisor && <p className="field-hint">Use the student ID format 64-12345.</p>}
    </form>}
    {!showToday && loading && <LoadingIndicator label="Loading weekly schedule" />}
    {!showToday && !loading && error && <p className="alert error" role="alert">{error}</p>}
    {!target && <p className="empty">Enter a student ID to view their current weekly schedule.</p>}
    {data && <div className="schedule-heading"><div>
      <h2>{data.student.fullName || data.student.studentId}</h2>
      <p className="muted">{data.student.studentId} · {data.student.studentType} student{data.term && ` · ${data.term.termCode}`}</p>
    </div><ActionButton type="button" className="secondary" onClick={refresh}>Refresh</ActionButton></div>}
    {showToday && <TodaySchedule request={request} date={date} emptyMessage="This student’s schedule is not available yet." />}
    {data && <>
      {!schedule ? !showToday && <p className="empty" role="status">{data.message}</p> : <>
        <ScheduleExportActions role={role} data={data} />
        <p><strong>{statusNames[schedule.status] || schedule.status}</strong> · {schedule.isFinal ? 'Final schedule' : schedule.status === 'ReadyForReview' ? 'Awaiting processing' : 'Draft — not final'}
          {schedule.groupNumber != null && ` · Study group ${schedule.groupNumber}`} · Read only</p>
        {schedule.issues.length > 0 && <div className="alert error" role="status">
          <strong>Some schedule details need attention.</strong>
          <ul>{schedule.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>}
        <p className="muted">{schedule.issues.length ? 'Days without assigned meetings' : 'Days off'}: {schedule.daysOff.length ? schedule.daysOff.join(', ') : 'None'}. Times are campus local time.</p>
        {role === 'Student' && <GoogleCalendarConnect />}
        <WeeklyCalendar schedule={schedule} title={advisor ? 'Weekly timetable' : undefined} />
        <RegisteredCourses registration={schedule.registeredCourses} />
        {schedule.slotChange?.options.length > 0 && <SlotChangeForm key={requestKey}
          slotChange={schedule.slotChange} version={schedule.version} onError={onError} onSubmitted={() => setSlotRevision(value => value + 1)} />}
      </>}
      {role === 'Student' && data.student.studentType === 'Advising' &&
        <SlotChangeRequests key={`slots:${requestKey}:${slotRevision}`} onError={onError}
          onWithdrawn={refresh} />}
    </>}
  </section>;
}
