import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { homeLinksFor } from './workspaceNavigation';
import { campusDateFormat } from './calendarLayout';

const descriptions = {
  weeklySchedule: 'See meetings, rooms and available days',
  registeredCourses: 'Check your credit hours and assigned groups',
  swaps: 'Explore eligible groups and manage swap requests',
  notifications: 'Stay up to date with university updates',
  schedulingPreferences: 'Share the days and times that work for you',
  academicHistory: 'Review courses, results and transcripts',
  myGraduationPlan: 'View the graduation plan accepted for you',
  advisingStudents: 'Review student progress and prepare advising drafts',
  submittedGraduationPlans: 'View submitted plans and their current status',
  students: 'Find students and open their academic details',
  pendingWorkDashboard: 'Review student workflow status and open work',
  standardSchedules: 'Prepare templates and assign study groups',
  advisors: 'Manage the university’s advising team',
  courses: 'Manage curriculum and course offerings',
  academicTerms: 'Set teaching dates and advising deadlines',
  myExitExams: 'Check the latest decision and response',
  advisingRequests: 'Review requests and track their status',
  financialRecords: 'Find payments, deferred charges and reversals',
  scheduleActivity: 'Review processing and reopening history',
  wallet: 'Review your balance and transactions'
};
const welcome = {
  Administrator: 'Manage terms, catalogue courses, and the records that support academic scheduling.',
  Coordinator: 'Review open work, coordinate advising, and manage student schedules.',
  Advisor: 'Find your students, prepare schedules, and follow advising decisions.',
  Student: 'Check your timetable and stay up to date with your academic plans.'
};

export default function WorkspaceOverview({ profile, onNavigate, unread, scheduleStatus, date = new Date(), scheduleSummary, children }) {
  const links = homeLinksFor(profile);
  const primary = links[0];
  const firstName = profile.fullName?.trim().replace(/^(?:(?:prof|dr|mr|ms|mrs)\.?\s+)+/i, '').split(/\s+/)[0] || 'back';
  return <>
    <div className={scheduleSummary ? 'workspace-home-grid workspace-home-with-schedule' : 'workspace-home-grid'}>
      <section className="workspace-welcome">
        <div className="workspace-welcome-copy"><p><Icon name="calendar" size={15} />{campusDateFormat.format(date)}</p><h2>Welcome, {firstName}.</h2><p>{welcome[profile.role]}</p>
          {primary && <ActionButton type="button" className="workspace-hero-action" onClick={() => onNavigate(primary.tab)}>{primary.label}<Icon name="forward" size={18} /></ActionButton>}
        </div>
        <div aria-hidden="true" className="workspace-geometry"><i /><i /><i /></div>
      </section>
      {scheduleSummary || <section className="workspace-inbox-summary" aria-labelledby="workspace-inbox-title">
        <span className="workspace-inbox-icon"><Icon name="bell" size={21} /></span>
        <h2 id="workspace-inbox-title">Notifications</h2>
        <p className="workspace-inbox-count">{unread}<span> unread</span></p>
        <ActionButton type="button" className="workspace-inline-action" onClick={() => onNavigate('notifications')}>Open notifications <Icon name="forward" size={17} /></ActionButton>
      </section>}
    </div>
    {scheduleStatus && <div className="workspace-schedule-status"><Icon name="calendar" size={20} /><span>Schedule status</span><strong>{scheduleStatus}</strong></div>}
    {children}
    <section className="workspace-shortcuts" aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title">Quick access</h2>
      <div className="workspace-shortcut-grid">{links.map(item => <ActionButton type="button" key={item.tab} className="workspace-shortcut" onClick={() => onNavigate(item.tab)}>
        <span className="workspace-shortcut-icon"><Icon name={item.icon} size={20} /></span>
        <span><strong>{item.label}</strong><small>{descriptions[item.tab]}</small></span><Icon name="forward" size={18} />
      </ActionButton>)}</div>
    </section>
  </>;
}
