import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { campusDateFormat } from './calendarLayout';

const welcome = {
  Administrator: 'Manage terms, catalogue courses, and the records that support academic scheduling.',
  Coordinator: 'Review open work, coordinate advising, and manage student schedules.',
  Advisor: 'Find your students, prepare schedules, and follow advising decisions.',
  Student: 'Check your timetable and stay up to date with your academic plans.'
};

export default function WorkspaceOverview({ profile, onNavigate, unread, scheduleStatus, date = new Date(), scheduleSummary, children }) {
  const firstName = profile.fullName?.trim().replace(/^(?:(?:prof|dr|mr|ms|mrs)\.?\s+)+/i, '').split(/\s+/)[0] || 'back';
  const coordinator = profile.role === 'Coordinator';
  return <>
    <div className={scheduleSummary ? 'workspace-home-grid workspace-home-with-schedule' : 'workspace-home-grid'}>
      <section className={coordinator ? 'workspace-welcome coordinator-welcome' : 'workspace-welcome'}>
        <div className="workspace-welcome-copy">
          <p><Icon name="calendar" size={15} />{campusDateFormat.format(date)}</p>
          <h2>Welcome, {coordinator ? <span>{firstName}.</span> : `${firstName}.`}</h2>
          <p>{welcome[profile.role]}</p>
        </div>
        <div aria-hidden="true" className="workspace-geometry"><i /><i /><i /></div>
      </section>
      {scheduleSummary || (!coordinator && <section className="workspace-inbox-summary" aria-labelledby="workspace-inbox-title">
        <span className="workspace-inbox-icon"><Icon name="notification" size={21} /></span>
        <h2 id="workspace-inbox-title">Notifications</h2>
        <p className="workspace-inbox-count">{unread}<span> unread</span></p>
        <ActionButton type="button" className="workspace-inline-action" onClick={() => onNavigate('notifications')}>Open notifications <Icon name="forward" size={17} /></ActionButton>
      </section>)}
    </div>
    {scheduleStatus && <div className="workspace-schedule-status"><Icon name="calendar" size={20} /><span>Schedule status</span><strong>{scheduleStatus}</strong></div>}
    {children}
  </>;
}
