import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';

function linksFor(profile) {
  if (profile.role === 'Student') return [
    { tab: 'weeklySchedule', icon: 'calendar', title: 'Your weekly schedule', copy: 'See your classes and available days' },
    { tab: 'notifications', icon: 'bell', title: 'University updates', copy: 'Stay up to date with your account' },
    profile.student?.studentType === 'Advising'
      ? { tab: 'schedulingPreferences', icon: 'clock', title: 'Scheduling preferences', copy: 'Make your academic week work for you' }
      : { tab: 'profile', icon: 'user', title: 'Academic information', copy: 'Your student details, in one place' }
  ];
  if (profile.role === 'Advisor') return [
    { tab: 'advisingStudents', icon: 'people', title: 'Advising students', copy: 'Find students and review their progress' },
    { tab: 'weeklySchedule', icon: 'calendar', title: 'Weekly schedules', copy: 'Explore a student’s academic week' },
    { tab: 'notifications', icon: 'bell', title: 'University updates', copy: 'Review your latest notifications' }
  ];
  return [
    { tab: 'students', icon: 'people', title: 'Student directory', copy: 'Find students and manage advising' },
    { tab: 'courses', icon: 'book', title: 'Course catalogue', copy: 'Manage curriculum and course offerings' },
    { tab: 'academicTerms', icon: 'calendar', title: 'Academic terms', copy: 'Plan term dates and deadlines' }
  ];
}

export default function WorkspaceOverview({ profile, onNavigate }) {
  return <>
    <section className="overview-hero">
      <div><p className="eyebrow">YOUR ACADEMIC WORKSPACE</p><h2>Welcome, {profile.fullName?.split(' ')[0]}.</h2>
        <p>{profile.role === 'Student' ? 'A little more clarity for your academic journey. Your schedule, university updates and next steps, together.' : 'Bring every academic detail into focus. Manage schedules, support students and keep the term moving.'}</p>
      </div>
      <ActionButton type="button" className="secondary" onClick={() => onNavigate('weeklySchedule')}><Icon name="calendar"/>Open weekly schedule</ActionButton>
    </section>
    <div className="quick-links">{linksFor(profile).map(item =>
      <ActionButton type="button" key={item.tab} className="quick-link" onClick={() => onNavigate(item.tab)}>
        <Icon name={item.icon} size={20}/><span><strong>{item.title}</strong><small>{item.copy}</small></span><Icon name="chevron" size={15}/>
      </ActionButton>
    )}</div>
  </>;
}
