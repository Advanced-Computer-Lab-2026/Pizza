import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { creditTotals } from './graduationPlanForm';
import { draftAssignments, draftTerms, editorOptions } from './graduationDraftForm';
import './GraduationPlanCreate.css';
import './GraduationPlanDrafts.css';

export default function GraduationPlanDraftEditor({ studentId, planId, onBack, onDeleted, onChanged, onError }) {
  const path = `/graduation-plans/students/${encodeURIComponent(studentId)}/plans/${encodeURIComponent(planId)}`;
  const [details, setDetails] = useState(null);
  const [assignments, setAssignments] = useState({});
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submissionErrors, setSubmissionErrors] = useState(null);

  useEffect(() => {
    let active = true;
    api(path).then(result => {
      if (!active) return;
      setDetails(result); setAssignments(draftAssignments(result.plan)); setDirty(false); setError(''); setLoading(false); setSubmissionErrors(null);
    }).catch(err => { if (active) { setError(err.message); setLoading(false); if (err.status === 401) onError(err); } });
    return () => { active = false; };
  }, [path, revision, onError]);

  const data = details ? editorOptions(details) : null;
  const editable = details?.plan.status === 'Draft';
  const issues = submissionErrors || details?.errors || [];
  const disabled = Boolean(busy) || loading;
  const totals = data ? creditTotals(data, assignments) : [];
  const assignedCount = data ? data.courses.filter(c => Boolean(assignments[c.id])).length : 0;

  async function discard() {
    return !dirty || await askToConfirm('Discard your unsaved graduation-plan edits?', {
      title: 'Unsaved graduation plan', destructive: true, confirmLabel: 'Discard edits', cancelLabel: 'Keep editing'
    });
  }

  async function action(name, work) {
    setBusy(name); setError(''); setNotice('');
    try { await work(); }
    catch (err) { setError(err.message); if (err.errors?.length) setSubmissionErrors(err.errors); if (err.status === 401) onError(err); }
    finally { setBusy(''); }
  }

  function accept(result) {
    setDetails(result); setAssignments(draftAssignments(result.plan)); setDirty(false); setSubmissionErrors(null);
    setNotice(result.message); onChanged();
  }

  return <section className="gpc-page gpd-editor" aria-label="Graduation-plan draft editor" aria-busy={disabled}>
    <header className="gpc-hero">
      <div className="gpc-hero-copy">
        <div className="gpc-hero-pills">
          <span className="gpc-pill gpc-pill--gold"><Icon name="edit" size={12} />{editable ? 'Private draft' : details?.plan.status || 'Graduation plan'}</span>
          {data?.student?.studentId && <span className="gpc-pill gpc-pill--mono">{data.student.studentId}</span>}
          {details?.plan?.id && <span className="gpc-pill gpc-pill--glass">{details.plan.id}</span>}
        </div>
        <h2>{data ? data.student.fullName : 'Graduation plan editor'}</h2>
      </div>

      <div className="gpc-hero-actions">
        <ActionButton type="button" className="secondary gpc-hero-btn" disabled={disabled} onClick={async () => { if (await discard()) onBack(); }}>
          Back to drafts
        </ActionButton>
        <ActionButton type="button" className="secondary gpc-hero-btn" disabled={disabled} onClick={async () => {
          if (!await discard()) return;
          setLoading(true); setRevision(n => n + 1);
        }}>
          <Icon name="refresh" size={14} />Refresh
        </ActionButton>
      </div>
    </header>

    {loading && <LoadingIndicator label="Loading your graduation plan" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}

    {details && data && <>
      {editable ? (
        <p className="gpc-note-banner" role="status">
          Private draft — save unfinished progress anytime, and resolve all validation issues before submitting.
        </p>
      ) : (
        <div className="gpc-created-banner" role="status">
          <span className="gpc-created-icon"><Icon name="check" size={20} /></span>
          <div>
            <strong>Read-only ({details.plan.status})</strong>
            <p>{details.plan.submittedAt ? `Submitted ${new Date(details.plan.submittedAt).toLocaleString('en-GB')}. ` : ''}Awaiting or completed Coordinator review.</p>
          </div>
        </div>
      )}

      {details.plan.responseNote && <p className="alert">Coordinator response: {details.plan.responseNote}</p>}

      {details.plan.decisionHistory?.length > 0 && <section className="gpd-history-card" aria-label="Graduation-plan decision history">
        <h3><Icon name="clock" size={16} />Decision history</h3>
        <ol className="gpd-history-list">{details.plan.decisionHistory.map((entry, index) => (
          <li key={`${entry.decidedAt || entry.status}-${index}`}>
            <div>
              <strong>{entry.status} by Coordinator</strong>
              {entry.decidedAt && <time dateTime={entry.decidedAt}>{new Date(entry.decidedAt).toLocaleString('en-GB')}</time>}
            </div>
            {entry.responseNote && <p>{entry.responseNote}</p>}
          </li>
        ))}</ol>
      </section>}

      {editable && data.terms.filter(term => !term.savedOnly).length !== 3 && (
        <p className="alert error" role="status">Future terms are not fully configured. You can still save this draft and continue later.</p>
      )}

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

      <section className="gpc-form-card">
        <header className="gpc-form-head">
          <h3><Icon name="book" size={17} />Planned course assignments</h3>
          <span className="gpc-progress-badge">{assignedCount} of {data.courses.length} assigned</span>
        </header>

        <div className="gpc-table-scroll">
          <table className="gpc-table">
            <thead><tr><th scope="col">Course</th><th scope="col">Hours &amp; prerequisites</th><th scope="col">Planned term</th></tr></thead>
            <tbody>{data.courses.map(course => {
              const placement = assignments[course.id] || '';
              const selectedTerm = data.terms.find(term => term.id === placement.split(':')[0]);
              return <tr key={course.id} className={placement ? 'is-assigned' : ''}>
                <th scope="row">
                  <span className="gpc-code-chip">{course.courseCode}</span>
                  <span className="gpc-course-name">{course.title}</span>
                  {course.noLongerRemaining && <p className="gpc-inline-err">No longer in remaining curriculum — unassign before submission.</p>}
                </th>
                <td>
                  <div className="gpc-season-cell">
                    <span className="gpc-credit-chip">{course.credits} cr</span>
                    <div className="gpc-prereq-row">
                      {course.prerequisites.length ? course.prerequisites.map(pre => (
                        <span key={pre} className="gpc-prereq-chip">{pre}</span>
                      )) : <span className="muted">No prerequisites</span>}
                    </div>
                  </div>
                </td>
                <td>
                  <select
                    className={`gpc-term-select${placement ? ' is-chosen' : ''}`}
                    aria-label={`Draft term for ${course.courseCode}`}
                    value={placement}
                    disabled={disabled || !editable}
                    onChange={event => { setAssignments(previous => ({ ...previous, [course.id]: event.target.value })); setDirty(true); }}
                  >
                    <option value="">{course.exitExamApproved ? 'Unassigned · approved exam can cover this course' : 'Unassigned'}</option>
                    {data.terms.map(term => <option key={term.id} value={term.id}
                      disabled={term.savedOnly || !course.availableTerms.includes(term.id)}>
                      {term.termCode}{term.savedOnly ? ' · saved previous term' : !course.availableTerms.includes(term.id) ? ' · not offered' : ''}
                    </option>)}
                    {course.exitExamApproved && data.terms.filter(term => !term.savedOnly).map(term => (
                      <option key={term.id + ':exit'} value={term.id + ':exit'}>{term.termCode} · Approved exit exam</option>
                    ))}
                    {placement.endsWith(':exit') && (!course.exitExamApproved || selectedTerm?.savedOnly) && (
                      <option value={placement} disabled>{selectedTerm?.termCode || 'Saved term'} · Saved exam; approval needs recheck</option>
                    )}
                  </select>
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>

        {editable && issues.length > 0 && <div className="alert error" role="status">
          <strong>Saved-plan issues to resolve before submission</strong>
          <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
        </div>}

        {editable && <footer className="gpc-submit-bar">
          <div className="gpd-dirty-wrap">
            {dirty ? <span className="draft-unsaved" role="status">Unsaved edits — save to refresh validation</span> : <span className="muted">Draft is up to date</span>}
          </div>
          <div className="gpd-editor-actions">
            <ActionButton type="button" className="secondary" icon="save" disabled={disabled} onClick={() => action('save', async () => {
              accept(await api(path, { method: 'PUT', body: { terms: draftTerms(assignments), expectedVersion: details.plan.version } }));
            })}>{busy === 'save' ? 'Saving…' : 'Save private draft'}</ActionButton>
            <ActionButton type="button" className="primary" icon="check" disabled={disabled || dirty || issues.length > 0} onClick={async () => {
              if (!await askToConfirm('Submit the saved graduation plan for the Coordinator’s decision? It will become read-only and you will no longer be able to edit or delete it.', {
                title: 'Submit graduation plan', confirmLabel: 'Submit plan', cancelLabel: 'Keep private draft'
              })) return;
              action('submit', async () => accept(await api(path + '/submit', { method: 'POST', body: { expectedVersion: details.plan.version } })));
            }}>{busy === 'submit' ? 'Submitting…' : 'Submit graduation plan'}</ActionButton>
            <ActionButton type="button" className="secondary danger" showLabel disabled={disabled} onClick={async () => {
              if (!await askToConfirm('Delete this private graduation-plan draft? Its saved and unsaved work will be discarded.', {
                title: 'Delete graduation-plan draft', destructive: true, confirmLabel: 'Delete draft', cancelLabel: 'Keep draft'
              })) return;
              action('delete', async () => { const result = await api(path, { method: 'DELETE', body: { expectedVersion: details.plan.version } }); onDeleted(result.message); });
            }}>{busy === 'delete' ? 'Deleting…' : 'Delete draft'}</ActionButton>
          </div>
        </footer>}
      </section>
    </>}
  </section>;
}
