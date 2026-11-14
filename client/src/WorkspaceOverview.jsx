import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { homeLinksFor } from './workspaceNavigation';

const descriptions = {
  weeklySchedule: 'See meetings, rooms and available days',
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
  academicTerms: 'Plan teaching dates and academic deadlines'
};
const guidance = {
  Administrator: ['Prepare the academic term', 'Set dates and deadlines, maintain catalogue courses, and review offering availability before scheduling begins.'],
  Coordinator: ['Keep advising moving', 'Review student progress, coordinate advisor assignments, and prepare standard schedules for normal students.'],
  Advisor: ['Support the next academic step', 'Open a student by name, review their academic history and preferences, then prepare an advising draft.'],
  Student: ['Make time for what comes next', 'Check your timetable and university updates regularly. Your account and academic details are available from your name at the top right.']
};

export default function WorkspaceOverview({ profile, onNavigate }) {
  const links = homeLinksFor(profile);
  const primary = links[0];
  const firstName = profile.fullName?.trim().replace(/^(?:(?:prof|dr|mr|ms|mrs)\.?\s+)+/i, '').split(/\s+/)[0] || 'back';
  const [title, description] = guidance[profile.role] || guidance.Student;
  return <>
    <section className="overview-hero">
      <div><p className="eyebrow">YOUR {profile.role.toUpperCase()} WORKSPACE</p><h2>Welcome, {firstName}.</h2>
        <p>{profile.role === 'Student' ? 'Your academic week starts here. Find your schedule, follow university updates and plan your next step.' : 'Your starting point for academic planning, student support and a well-organized term.'}</p>
      </div>
      {primary && <ActionButton type="button" className="secondary" onClick={() => onNavigate(primary.tab)}><Icon name={primary.icon}/>{primary.label}</ActionButton>}
    </section>
    <div className="quick-links">{links.map(item =>
      <ActionButton type="button" key={item.tab} className="quick-link" onClick={() => onNavigate(item.tab)}>
        <Icon name={item.icon} size={20}/><span><strong>{item.label}</strong><small>{descriptions[item.tab]}</small></span><Icon name="chevron" size={15}/>
      </ActionButton>
    )}</div>
    <section className="home-guidance"><span className="home-guidance-icon"><Icon name="shield" size={23}/></span><div><p className="eyebrow">NEXT STEPS</p><h2>{title}</h2><p className="muted">{description}</p></div></section>
  </>;
}
