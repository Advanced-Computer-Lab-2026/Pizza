import Icon from './ui/Icon';
import './MyProfile.css';

export default function MyProfileView({ profile, scheduleStatus, scheduleClass, standingClass }) {
  const { fullName, email, role, student } = profile;
  const initials = fullName?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('');
  const advisor = student?.assignedAdvisor;

  return <div className="my-profile-view">
    <article className="my-profile" aria-labelledby="my-profile-name">
      <header className="my-profile-identity">
        <span className="my-profile-avatar" aria-hidden="true">{initials || <Icon name="user" size={26} />}</span>
        <div>
          <h2 id="my-profile-name">{fullName || 'My account'}</h2>
          <span className="my-profile-role">{role}</span>
        </div>
      </header>

      <div className="my-profile-info">
        <section className="my-profile-contact" aria-labelledby="my-profile-email">
          <h2 id="my-profile-email">GUC email</h2>
          <p>{email ? <a href={`mailto:${email}`}>{email}</a> : 'Not recorded'}</p>
        </section>

        {student && <section className="my-profile-academic" aria-labelledby="my-profile-academic-title">
          <h2 id="my-profile-academic-title"><Icon name="book" size={18} />Academic profile</h2>
          <dl className="my-profile-facts">
            <div><dt>Student ID</dt><dd className="my-profile-student-id">{student.studentId || 'Not recorded'}</dd></div>
            <div><dt>Student type</dt><dd>{student.studentType || 'Not recorded'}</dd></div>
            <div><dt>Major</dt><dd>{student.major || 'Not recorded'}</dd></div>
            <div><dt>Current semester</dt><dd>{student.currentSemester ?? 'Not recorded'}</dd></div>
            <div><dt>Academic standing</dt><dd><span className={`status-badge ${standingClass}`}>{student.academicStanding || 'Not recorded'}</span></dd></div>
            <div><dt>Schedule status</dt><dd><span className={`status-badge ${scheduleClass}`}>{scheduleStatus || 'Not recorded'}</span></dd></div>
            <div className="my-profile-advisor"><dt>Assigned advisor</dt><dd>{advisor
              ? <>{advisor.fullName}{advisor.email && <a href={`mailto:${advisor.email}`}>{advisor.email}</a>}</>
              : 'Not assigned'}</dd></div>
          </dl>
        </section>}
      </div>
    </article>
  </div>;
}
