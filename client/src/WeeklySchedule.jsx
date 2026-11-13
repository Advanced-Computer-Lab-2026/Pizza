import ActionButton from './ui/ActionButton';
import GoogleCalendarConnect from './GoogleCalendarConnect';
import { useEffect, useState } from 'react';
import { api } from './api';
import { showToast } from './ui/feedback';
import RegisteredCourses from './RegisteredCourses';
import './WeeklySchedule.css';

import WeeklyCalendar from './WeeklyCalendar';
import SwapDestinations from './SwapDestinations';
import OpenSwapRequests from './OpenSwapRequests';
import SwapRequestHistory from './SwapRequestHistory';
import SlotChangeForm from './SlotChangeForm';
import SlotChangeRequests from './SlotChangeRequests';
import { canExportSchedule, downloadSchedule, printSchedule } from './scheduleExport';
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
  const [input, setInput] = useState(studentId);
  const [target, setTarget] = useState(role === 'Student' ? 'me' : studentId);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  // REQ 35-39: a new or withdrawn swap request only reloads the swap sections; a completed swap reloads the schedule.
  const [swapRevision, setSwapRevision] = useState(0);
  // REQ 40-41: a new slot-change request reloads only the request list.
  // REQ 42: a withdrawal reloads the schedule too, so that component can be requested again.
  const [slotRevision, setSlotRevision] = useState(0);
  const requestKey = `${target}:${revision}`;
  const swapKey = `${requestKey}:${swapRevision}`;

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
    {onBack && <ActionButton type="button" className="secondary back-action" onClick={onBack}>← {role === 'Advisor' ? 'Back to student details' : 'Return to student list'}</ActionButton>}
    {role !== 'Student' && <form className="schedule-search" onSubmit={event => {
      event.preventDefault(); setError(''); setTarget(input.trim()); setRevision(value => value + 1);
    }}>
      <label htmlFor="schedule-student-id">Student ID{role === 'Advisor' ? ' (advising students)' : ''}</label>
      <div><input id="schedule-student-id" required pattern="[0-9]{2}-[0-9]{5}" maxLength={8} value={input} onChange={event => setInput(event.target.value)} placeholder="64-12345" />
        <ActionButton className="primary" disabled={Boolean(loading) || !/^[0-9]{2}-[0-9]{5}$/.test(input.trim())} title={loading ? 'Loading the selected schedule' : !/^[0-9]{2}-[0-9]{5}$/.test(input.trim()) ? 'Enter a student ID in the format 64-12345' : undefined}>View schedule</ActionButton></div>
      <p className="field-hint">Use the student ID format 64-12345.</p>
    </form>}
    {loading && <p role="status">Loading weekly schedule…</p>}
    {!loading && error && <p className="alert error" role="alert">{error}</p>}
    {!target && <p className="empty">Enter a student ID to view their current weekly schedule.</p>}
    {data && <>
      <div className="schedule-heading"><div>
        <h2>{data.student.fullName || data.student.studentId}</h2>
        <p className="muted">{data.student.studentId} · {data.student.studentType} student{data.term && ` · ${data.term.termCode}`}</p>
      </div><ActionButton type="button" className="secondary" onClick={() => { setError(''); setRevision(value => value + 1); }}>Refresh</ActionButton></div>
      {!schedule ? <p className="empty" role="status">{data.message}</p> : <>
        {canExportSchedule(role, data) && <div className="schedule-export-actions">
          <ActionButton type="button" className="secondary" onClick={() => {
            setError('');
            try { downloadSchedule(data); showToast('Your schedule download is ready.'); } catch (err) { setError(err.message); showToast(err.message, 'error'); }
          }}>Download schedule (HTML)</ActionButton>
          <ActionButton type="button" className="primary" onClick={() => {
            setError('');
            try { printSchedule(data, err => setError(err.message)); } catch (err) { setError(err.message); }
          }}>Print / Save as PDF</ActionButton>
          <p className="muted">The download opens in your browser. To save a PDF, select Save as PDF in the print dialog.</p>
        </div>}
        <p><strong>{statusNames[schedule.status] || schedule.status}</strong> · {schedule.isFinal ? 'Final schedule' : schedule.status === 'ReadyForReview' ? 'Awaiting processing' : 'Draft — not final'}
          {schedule.groupNumber != null && ` · Study group ${schedule.groupNumber}`} · Read only</p>
        {schedule.issues.length > 0 && <div className="alert error" role="status">
          <strong>Some schedule details need attention.</strong>
          <ul>{schedule.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>}
        <p className="muted">{schedule.issues.length ? 'Days without assigned meetings' : 'Days off'}: {schedule.daysOff.length ? schedule.daysOff.join(', ') : 'None'}. Times are campus local time.</p>
        {role === 'Student' && <GoogleCalendarConnect />}
        <WeeklyCalendar schedule={schedule} />
        <RegisteredCourses registration={schedule.registeredCourses} />
        {schedule.slotChange?.options.length > 0 && <SlotChangeForm key={requestKey}
          slotChange={schedule.slotChange} version={schedule.version} onError={onError} onSubmitted={() => setSlotRevision(value => value + 1)} />}
        {role === 'Student' && data.student.studentType === 'Normal' && schedule.isFinal &&
          <><SwapDestinations key={swapKey} onError={onError} onSubmitted={() => setSwapRevision(value => value + 1)} />
            <OpenSwapRequests key={`open:${swapKey}`} onError={onError} onCompleted={() => setRevision(value => value + 1)} /></>}
      </>}
      {role === 'Student' && data.student.studentType === 'Advising' &&
        <SlotChangeRequests key={`slots:${requestKey}:${slotRevision}`} onError={onError}
          onWithdrawn={() => setRevision(value => value + 1)} />}
      {role === 'Student' && data.student.studentType === 'Normal' &&
        <SwapRequestHistory key={`history:${swapKey}`} onError={onError} onWithdrawn={() => setSwapRevision(value => value + 1)} />}
    </>}
  </section>;
}
