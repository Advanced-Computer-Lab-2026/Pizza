import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import Icon from './ui/Icon';
import './MyGraduationPlan.css';

const formatDate = value => value ? new Date(value).toLocaleDateString('en-GB', {
  day: '2-digit', month: 'long', year: 'numeric'
}) : 'Not recorded';

export default function MyGraduationPlan({ onError }) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    api('/my-graduation-plan').then(data => {
      if (active) setResult({ data });
    }).catch(error => {
      if (!active) return;
      setResult({ error: error.message });
      if (error.status === 401) onError(error);
    });
    return () => { active = false; };
  }, [onError]);

  const plan = result?.data?.plan;
  const totalCourses = (plan?.terms || []).reduce((sum, group) => sum + (group.courses?.length || 0), 0);

  return <section className="my-graduation-plan" aria-label="My accepted graduation plan" aria-busy={!result}>
    {!result && <LoadingIndicator label="Loading your graduation plan" />}
    {result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {result?.data && !plan && <div className="empty my-grad-empty" role="status">
      <span className="my-grad-empty-icon"><Icon name="calendar" size={24} /></span>
      <strong>No accepted graduation plan yet</strong>
      <p>Your plan will appear here after the Coordinator accepts it.</p>
    </div>}
    {plan && <article className="my-grad-shell">
      <header className="my-grad-hero">
        <div className="my-grad-hero-copy">
          <div className="my-grad-hero-pills">
            <span className="my-grad-pill my-grad-pill--gold"><Icon name="calendar" size={12} />Graduation plan</span>
            <span className="my-grad-pill my-grad-pill--status">{plan.status}</span>
            <span className="my-grad-pill my-grad-pill--meta">{totalCourses} {totalCourses === 1 ? 'course' : 'courses'}</span>
          </div>
          <h3>
            <span>{plan.student?.fullName || 'Student'}</span>
            {plan.student?.studentId && <span className="my-grad-student-id">{plan.student.studentId}</span>}
          </h3>
        </div>
      </header>

      <dl className="my-grad-facts">
        {plan.student?.email && <div><dt>Student email</dt><dd>{plan.student.email}</dd></div>}
        {plan.advisor && <div><dt>Advisor</dt><dd>{plan.advisor.fullName || 'Not recorded'}{plan.advisor.email && <small>{plan.advisor.email}</small>}</dd></div>}
        <div className="my-grad-fact--gold"><dt>Submitted</dt><dd>{formatDate(plan.submittedAt)}</dd></div>
        <div className="my-grad-fact--emerald"><dt>Accepted</dt><dd>{formatDate(plan.acceptedAt)}</dd></div>
      </dl>

      <section className="my-grad-terms-panel" aria-label="Planned courses by term">
        <div className="my-grad-section-head">
          <h4><Icon name="book" size={16} />Planned courses</h4>
        </div>
        {!plan.terms?.length ? <p className="empty">No term assignments are recorded.</p> : <div className="my-grad-term-grid">
          {plan.terms.map((group, index) => <section className="my-grad-term-card" key={`${group.term?.termCode || 'term'}-${index}`} style={{ '--term-i': index }}>
            <header className="my-grad-term-head">
              <h5>{group.term ? `${group.term.termCode} · ${group.term.season} ${group.term.year || ''}` : 'Academic term unavailable'}</h5>
              {group.term?.termStart && group.term?.termEnd && <span className="my-grad-term-dates">{formatDate(group.term.termStart)} – {formatDate(group.term.termEnd)}</span>}
            </header>
            {!group.courses?.length ? <p className="my-grad-term-empty">No courses assigned.</p> : <ul className="my-grad-course-list" role="list">
              {group.courses.map((entry, courseIndex) => <li key={`${entry.course?.courseCode || 'course'}-${courseIndex}`}>
                <div className="my-grad-course-info">
                  <span className="my-grad-course-code">{entry.course?.courseCode || 'Course'}</span>
                  <strong>{entry.course?.title || 'Course details unavailable'}</strong>
                  {entry.isExitExam && <span className="my-grad-exit-badge">Approved exit exam</span>}
                </div>
                {Number.isFinite(entry.course?.credits) && <span className="my-grad-credit-chip">{entry.course.credits} cr</span>}
              </li>)}
            </ul>}
          </section>)}
        </div>}
      </section>
    </article>}
  </section>;
}
