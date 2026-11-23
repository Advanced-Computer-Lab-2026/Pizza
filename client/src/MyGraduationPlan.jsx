import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import './MyGraduationPlan.css';

const formatDate = value => value ? new Date(value).toLocaleDateString('en-GB', {
  day: '2-digit', month: 'long', year: 'numeric'
}) : 'Not recorded';

export default function MyGraduationPlan({ onError, onBack }) {
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);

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
  }, [revision, onError]);

  const plan = result?.data?.plan;

  return <section className="my-graduation-plan" aria-label="My accepted graduation plan" aria-busy={!result}>
    <ActionButton type="button" className="text-button" onClick={onBack}>← Back to home</ActionButton>
    <div className="list-heading">
      <div><h2>My graduation plan</h2><p className="muted">Accepted graduation plan · Read only</p></div>
      <ActionButton type="button" className="secondary" disabled={!result} onClick={() => { setResult(null); setRevision(value => value + 1); }}>
        Refresh plan
      </ActionButton>
    </div>
    {!result && <LoadingIndicator label="Loading your graduation plan" />}
    {result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {result?.data && !plan && <div className="empty" role="status">
      <h3>No accepted graduation plan yet</h3>
      <p>Your plan will appear here after the Coordinator accepts it.</p>
    </div>}
    {plan && <article className="profile-card my-graduation-plan-card">
      <h3>{plan.student?.fullName || 'Student'} · {plan.student?.studentId || 'Student ID unavailable'}</h3>
      <dl className="details">
        {plan.student?.email && <div><dt>Student email</dt><dd>{plan.student.email}</dd></div>}
        {plan.advisor && <div><dt>Advisor</dt><dd>{plan.advisor.fullName || 'Not recorded'}{plan.advisor.email && <><br />{plan.advisor.email}</>}</dd></div>}
        <div><dt>Status</dt><dd><span className="my-graduation-plan-status">{plan.status}</span></dd></div>
        <div><dt>Submitted</dt><dd>{formatDate(plan.submittedAt)}</dd></div>
        <div><dt>Accepted</dt><dd>{formatDate(plan.acceptedAt)}</dd></div>
      </dl>
      <section className="my-graduation-plan-terms" aria-label="Planned courses by term">
        <h4>Planned courses</h4>
        {!plan.terms?.length ? <p>No term assignments are recorded.</p> : <div className="my-graduation-plan-term-list">
          {plan.terms.map((group, index) => <section className="my-graduation-plan-term" key={`${group.term?.termCode || 'term'}-${index}`}>
            <h5>{group.term ? `${group.term.termCode} · ${group.term.season} ${group.term.year || ''}` : 'Academic term unavailable'}</h5>
            {group.term?.termStart && group.term?.termEnd && <p className="muted">{formatDate(group.term.termStart)} – {formatDate(group.term.termEnd)}</p>}
            {!group.courses?.length ? <p>No courses assigned.</p> : <ul>{group.courses.map((entry, courseIndex) => <li key={`${entry.course?.courseCode || 'course'}-${courseIndex}`}>
              <strong>{entry.course?.courseCode || 'Course unavailable'}</strong>
              {entry.course?.title && <> · {entry.course.title}</>}
              {Number.isFinite(entry.course?.credits) && <> · {entry.course.credits} credits</>}
              {entry.isExitExam && <span className="muted"> · Approved exit exam</span>}
            </li>)}</ul>}
          </section>)}
        </div>}
      </section>
      <p className="alert" role="note">This accepted plan is read only. Contact your Advisor if you have questions about the planned courses.</p>
    </article>}
  </section>;
}
