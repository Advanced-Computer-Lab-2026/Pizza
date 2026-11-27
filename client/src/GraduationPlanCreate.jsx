import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { planTerms, creditTotals } from './graduationPlanForm';
import './GraduationPlanCreate.css';

export default function GraduationPlanCreate({ studentId, onBack, onError }) {
  const path = '/graduation-plans/students/' + encodeURIComponent(studentId);
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [assignments, setAssignments] = useState({});
  const [errors, setErrors] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    api(path + '/options').then(data => { if (active) setResult({ data }); }).catch(error => {
      if (active) { setResult({ error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [path, revision, onError]);

  async function leave() {
    if (!dirty || await askToConfirm('Leave without creating this graduation plan?', { title: 'Unsaved graduation plan', confirmLabel: 'Discard changes', destructive: true })) onBack();
  }

  const data = result?.data;
  const totals = data ? creditTotals(data, assignments) : [];
  const overLimit = totals.some(total => total.hours > total.limit);
  const assignedCount = data ? data.courses.filter(c => Boolean(assignments[c.id])).length : 0;

  async function create(event) {
    event.preventDefault(); setBusy(true); setErrors([]); setMessage('');
    try {
      const response = await api(path, { method: 'POST', body: { terms: planTerms(data.terms, assignments) } });
      setCreated(response.plan); setMessage(response.message); setDirty(false);
    } catch (error) {
      setMessage(error.message); setErrors(error.errors || []);
      if (error.status === 401) onError(error);
    } finally { setBusy(false); }
  }

  return <section className="gpc-page" aria-label="Create graduation plan" aria-busy={busy}>
    <header className="gpc-hero">
      <div className="gpc-hero-copy">
        <div className="gpc-hero-pills">
          <span className="gpc-pill gpc-pill--gold"><Icon name="calendar" size={12} />Create graduation plan</span>
          {data?.student?.studentId && <span className="gpc-pill gpc-pill--mono">{data.student.studentId}</span>}
          {data && <span className={`gpc-pill ${data.probation ? 'gpc-pill--rot' : 'gpc-pill--glass'}`}>
            {data.allowedHours} hrs/term{data.probation ? ' · Probation' : ''}
          </span>}
        </div>
        <h2>{data ? data.student.fullName : 'Graduation plan builder'}</h2>
      </div>

      <div className="gpc-hero-actions">
        <ActionButton type="button" className="secondary gpc-hero-btn" disabled={busy} onClick={leave}>
          Back to profile
        </ActionButton>
        {!created && <ActionButton type="button" className="secondary gpc-hero-btn" disabled={busy} onClick={() => {
          setResult(null); setRevision(n => n + 1); setErrors([]); setMessage('');
        }}>
          <Icon name="refresh" size={14} />Refresh
        </ActionButton>}
      </div>
    </header>

    {!result && <LoadingIndicator label="Loading remaining courses and upcoming terms" />}
    {result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {message && <p className={created ? 'alert success' : 'alert error'} role={created ? 'status' : 'alert'}>{message}</p>}
    {errors.length > 0 && <div className="alert error" role="alert">
      <strong>Validation issues</strong>
      <ul aria-label="Graduation-plan validation issues">{errors.map(error => <li key={error}>{error}</li>)}</ul>
    </div>}

    {data && <>
      {data.terms.length !== 3 && <p className="alert error" role="status">
        An Administrator needs to configure the next Winter, Spring and Summer terms before a plan can be created.
      </p>}
      {data.currentRegistrationNote && <p className="gpc-note-banner">{data.currentRegistrationNote}</p>}

      {created && <div className="gpc-created-banner" role="status">
        <span className="gpc-created-icon"><Icon name="check" size={20} /></span>
        <div>
          <strong>Private draft created</strong>
          <p>Plan reference: <code>{created.id}</code> · Status: <strong>Draft</strong></p>
        </div>
      </div>}

      <div className="gpc-term-grid" aria-live="polite" aria-label="Planned term credit totals">
        {totals.map((total, index) => {
          const term = data.terms.find(t => t.id === total.term);
          const pct = total.limit > 0 ? Math.min(100, Math.round((total.hours / total.limit) * 100)) : 0;
          const isOver = total.hours > total.limit;
          return <div key={total.term} className={`gpc-term-card${isOver ? ' is-over' : ''}`} data-season={term?.season || ''} style={{ '--term-i': index }}>
            <div className="gpc-term-card-top">
              <span className="gpc-term-code">{term?.termCode || 'Term'}</span>
              <span className="gpc-term-season">{term?.season} {term?.year}</span>
            </div>
            <div className="gpc-term-hours">
              <strong>{total.hours}</strong>
              <span>/ {total.limit} hrs</span>
              {isOver && <span className="gpc-over-pill">Over limit</span>}
            </div>
            <div className="gpc-progress-track" aria-hidden="true">
              <span className="gpc-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>;
        })}
      </div>

      {!data.courses.length ? (
        <p className="empty">No remaining courses are listed in this student’s academic history.</p>
      ) : (
        <form className="gpc-form-card" onSubmit={create}>
          <header className="gpc-form-head">
            <h3><Icon name="book" size={17} />Assign remaining courses</h3>
            <span className="gpc-progress-badge">{assignedCount} of {data.courses.length} assigned</span>
          </header>

          <div className="gpc-table-scroll">
            <table className="gpc-table">
              <thead>
                <tr>
                  <th scope="col">Remaining course</th>
                  <th scope="col">Hours</th>
                  <th scope="col">Season &amp; prerequisites</th>
                  <th scope="col">Planned term</th>
                </tr>
              </thead>
              <tbody>
                {data.courses.map(course => {
                  const chosen = assignments[course.id] || '';
                  return <tr key={course.id} className={chosen ? 'is-assigned' : ''}>
                    <th scope="row">
                      <span className="gpc-code-chip">{course.courseCode}</span>
                      <span className="gpc-course-name">{course.title}</span>
                    </th>
                    <td><span className="gpc-credit-chip">{course.credits} cr</span></td>
                    <td>
                      <div className="gpc-season-cell">
                        <span className="gpc-season-pill" data-season={course.offeringSeason || ''}>
                          {course.offeringSeason || 'Not configured'}
                        </span>
                        <div className="gpc-prereq-row">
                          {course.prerequisites.length ? course.prerequisites.map(pre => (
                            <span key={pre} className="gpc-prereq-chip">{pre}</span>
                          )) : <span className="muted">No prerequisites</span>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <select
                        className={`gpc-term-select${chosen ? ' is-chosen' : ''}`}
                        aria-label={`Planned term for ${course.courseCode}`}
                        value={chosen}
                        required
                        disabled={busy || Boolean(created)}
                        onChange={event => {
                          setAssignments(previous => ({ ...previous, [course.id]: event.target.value }));
                          setDirty(true);
                        }}
                      >
                        <option value="">Select a term</option>
                        {data.terms.map(term => (
                          <option key={term.id} value={term.id} disabled={!course.availableTerms.includes(term.id)}>
                            {term.termCode} ({term.season}){!course.availableTerms.includes(term.id) ? ' · not offered' : ''}
                          </option>
                        ))}
                        {course.exitExamApproved && data.terms.map(term => (
                          <option key={term.id + ':exit'} value={term.id + ':exit'}>
                            {term.termCode} · Approved exit exam
                          </option>
                        ))}
                      </select>
                      {!course.availableTerms.length && !course.exitExamApproved && (
                        <p className="gpc-inline-err">No published offering in its season for the upcoming terms.</p>
                      )}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>

          {!created && <footer className="gpc-submit-bar">
            <span className="gpc-submit-meta">
              Standard allowance: <strong>{data.standardHours} hrs</strong> · Current allowance: <strong>{data.allowedHours} hrs</strong>
            </span>
            <ActionButton type="submit" className="primary" icon="check" disabled={busy || data.terms.length !== 3 || overLimit}>
              {busy ? 'Creating…' : 'Create graduation plan'}
            </ActionButton>
          </footer>}
        </form>
      )}
    </>}
  </section>;
}
