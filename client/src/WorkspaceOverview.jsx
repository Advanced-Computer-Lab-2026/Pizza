import { useEffect, useState } from 'react';
import { api } from './api';
import Icon from './ui/Icon';
import { campusDateFormat } from './calendarLayout';
import './AdminHomeDashboard.css';

const welcome = {
  Administrator: 'Manage terms, catalogue courses, and the records that support academic scheduling.',
  Coordinator: 'Review open work, coordinate advising, and manage student schedules.',
  Advisor: 'Find your students, prepare schedules, and follow advising decisions.',
  Student: 'Check your timetable and stay up to date with your academic plans.'
};

function termTargetFor(profile) {
  if (profile.role === 'Administrator') return 'academicTerms';
  if (profile.role === 'Coordinator') return 'standardSchedules';
  if (profile.role === 'Advisor') return 'advisingStudents';
  if (profile.role === 'Student' && profile.student?.studentType === 'Advising') return 'weeklySchedule';
  return '';
}

export default function WorkspaceOverview({ profile, onNavigate, scheduleStatus, date = new Date(), scheduleSummary, currentTerm: providedTerm, children }) {
  const firstName = profile.fullName?.trim().replace(/^(?:(?:prof|dr|mr|ms|mrs)\.?\s+)+/i, '').split(/\s+/)[0] || 'back';
  const [fetchedTerm, setFetchedTerm] = useState(null);

  useEffect(() => {
    if (providedTerm) return undefined;
    let active = true;
    const loadTerm = async () => {
      try {
        if (profile.role === 'Administrator') {
          const data = await api('/academic-terms');
          const terms = data?.terms || [];
          if (active) setFetchedTerm(terms.find(term => term.isCurrent) || terms[0] || null);
        } else if (profile.role === 'Coordinator') {
          const data = await api('/pending-work-dashboard');
          if (active) setFetchedTerm(data?.term || null);
        } else if (profile.role === 'Advisor') {
          const data = await api('/advising-students');
          if (active) setFetchedTerm(data?.term || null);
        } else if (profile.role === 'Student') {
          const data = await api('/schedules/me');
          if (active) setFetchedTerm(data?.term || data?.schedule?.term || null);
        }
      } catch {
        // Optional semester badge; ignore if unavailable.
      }
    };
    loadTerm();
    return () => { active = false; };
  }, [profile.role, providedTerm]);

  const currentTerm = providedTerm || fetchedTerm;
  const semesterName = currentTerm ? [currentTerm.season, currentTerm.year].filter(Boolean).join(' ') || currentTerm.termCode : '';
  const termTarget = termTargetFor(profile);
  const semesterInner = <>
    <span className="admin-semester-icon"><Icon name="calendar" size={18} /></span>
    <span className="admin-semester-copy">
      <span className="admin-semester-label">Current semester</span>
      <strong>{semesterName}</strong>
      {currentTerm?.termCode && currentTerm.termCode !== semesterName && <span className="admin-semester-code">{currentTerm.termCode}</span>}
    </span>
  </>;

  const welcomeBanner = <section className="workspace-welcome admin-welcome">
    <div className="workspace-welcome-copy">
      <p><Icon name="calendar" size={15} />{campusDateFormat.format(date)}</p>
      <h2>Welcome, <span>{firstName}.</span></h2>
      <p>{welcome[profile.role]}</p>
    </div>
    {currentTerm && (termTarget
      ? <button type="button" className="admin-semester-card" onClick={() => onNavigate(termTarget)}>{semesterInner}</button>
      : <div className="admin-semester-card">{semesterInner}</div>)}
    <div aria-hidden="true" className="workspace-geometry"><i /><i /><i /></div>
  </section>;

  return <>
    {scheduleSummary
      ? <div className="workspace-home-grid workspace-home-with-schedule">{welcomeBanner}{scheduleSummary}</div>
      : welcomeBanner}
    {scheduleStatus && <div className="workspace-schedule-status"><Icon name="calendar" size={20} /><span>Schedule status</span><strong>{scheduleStatus}</strong></div>}
    {children}
  </>;
}
