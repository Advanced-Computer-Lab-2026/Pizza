import Icon from './ui/Icon';
import './StudentProfile.css';

export default function StudentProfileView({ record, headingRef, workflowStatus, workflowClass, standingClass, advisorId, scheduleFacts, scheduleActions, children }) {
  const { student, user } = record;
  const name = user.fullName || 'Student profile';
  const initials = user.fullName?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('');
  const advisor = student.assignedAdvisor;

  return <article className="student-profile" aria-labelledby="student-profile-title">
    <header className="student-profile-hero">
      <span className="student-profile-avatar" aria-hidden="true">{initials || <Icon name="user" size={24} />}</span>
      <div>
        <h1 id="student-profile-title" ref={headingRef} tabIndex={-1}>{name}</h1>
        <div className="student-profile-identity">
          <span className="student-profile-id">{student.studentId}</span>
          <span>{student.studentType} student</span>
          {user.accountStatus && <span className={`status-badge ${user.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>{user.accountStatus}</span>}
        </div>
      </div>
    </header>

    <div className="student-profile-overview">
      <section className="student-profile-panel" aria-labelledby="student-academic-details-title">
        <h2 id="student-academic-details-title"><Icon name="book" size={18} />Academic details</h2>
        <dl className="student-profile-facts">
          <div><dt>GUC email</dt><dd>{user.email ? <a href={`mailto:${user.email}`}>{user.email}</a> : 'Not recorded'}</dd></div>
          <div><dt>Major</dt><dd>{student.major || 'Not recorded'}</dd></div>
          <div><dt>Current semester</dt><dd>{student.currentSemester ?? 'Not recorded'}</dd></div>
          <div><dt>Academic standing</dt><dd><span className={`status-badge ${standingClass}`}>{student.academicStanding || 'Not recorded'}</span></dd></div>
        </dl>
      </section>

      <section className="student-profile-panel student-profile-scheduling" aria-labelledby="student-scheduling-title">
        <h2 id="student-scheduling-title"><Icon name="calendar" size={18} />Scheduling</h2>
        <dl className="student-profile-facts">
          <div><dt>Workflow status</dt><dd><span className={`status-badge ${workflowClass}`}>{workflowStatus || 'Not recorded'}</span></dd></div>
          <div><dt>Blocking step</dt><dd>{student.blockingStep || 'None'}</dd></div>
          {student.studentType === 'Advising' && <div className="student-profile-advisor"><dt>Assigned advisor</dt><dd>{advisor
            ? <>{advisor.fullName}{advisorId && advisor.id === advisorId && <span className="you-tag"> (you)</span>}
              {advisor.email && <a href={`mailto:${advisor.email}`}>{advisor.email}</a>}</>
            : 'Not assigned'}</dd></div>}
          {scheduleFacts}
        </dl>
        <div className="student-profile-actions">{scheduleActions}</div>
      </section>
    </div>
    {children}
  </article>;
}
