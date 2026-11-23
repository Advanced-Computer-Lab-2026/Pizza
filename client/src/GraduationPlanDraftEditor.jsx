import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { creditTotals } from './graduationPlanForm';
import { draftAssignments, draftTerms, editorOptions } from './graduationDraftForm';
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

  return <section className="graduation-drafts" aria-label="Graduation-plan draft editor" aria-busy={disabled}>
    <ActionButton type="button" className="text-button" disabled={disabled} onClick={async () => { if (await discard()) onBack(); }}>← Back to my draft plans</ActionButton>
    <div className="list-heading"><h2>{editable ? 'Edit my private graduation plan' : 'Graduation plan'}</h2>
      <ActionButton type="button" className="secondary" disabled={disabled} onClick={async () => {
        if (!await discard()) return;
        setLoading(true); setRevision(n => n + 1);
      }}>Refresh saved plan</ActionButton></div>
    {loading && <LoadingIndicator label="Loading your graduation plan" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {details && data && <>
      <p><strong>{data.student.fullName}</strong> · {data.student.studentId} · {details.plan.status}</p>
      <p className="muted">Plan reference: {details.plan.id}</p>
      {editable ? <p className="alert" role="status">Only you can see this private draft. You can save it unfinished; resolve all issues before submitting.</p>
        : <p className="alert" role="status">This plan is read-only.{details.plan.submittedAt && ` Submitted ${new Date(details.plan.submittedAt).toLocaleString('en-GB')}.`} It is awaiting the Coordinator’s decision when its status is Submitted.</p>}
      {details.plan.responseNote && <p className="alert">Coordinator response: {details.plan.responseNote}</p>}
      {details.plan.decisionHistory?.length > 0 && <section className="graduation-plan-decision-history" aria-label="Graduation-plan decision history">
        <h3>Decision history</h3>
        <ol>{details.plan.decisionHistory.map((entry, index) => <li key={`${entry.decidedAt || entry.status}-${index}`}>
          <strong>{entry.status} by Coordinator</strong>
          {entry.decidedAt && <time dateTime={entry.decidedAt}>{new Date(entry.decidedAt).toLocaleString('en-GB')}</time>}
          <p>{entry.responseNote}</p>
        </li>)}</ol>
      </section>}
      {editable && data.terms.filter(term => !term.savedOnly).length !== 3 && <p className="alert error" role="status">Future terms are not fully configured. You can still save this draft and continue later.</p>}
      <div className="graduation-drafts-scroll"><table className="student-table">
        <thead><tr><th scope="col">Course</th><th scope="col">Hours / prerequisites</th><th scope="col">Planned term</th></tr></thead>
        <tbody>{data.courses.map(course => {
          const placement = assignments[course.id] || '';
          const selectedTerm = data.terms.find(term => term.id === placement.split(':')[0]);
          return <tr key={course.id}>
            <th scope="row">{course.courseCode}<br /><span className="muted">{course.title}</span>
              {course.noLongerRemaining && <p className="alert error">This saved course is no longer in the remaining curriculum. Unassign it before submission.</p>}</th>
            <td>{course.credits} hours<br /><span className="muted">Prerequisites: {course.prerequisites.join(', ') || 'None'}</span></td>
            <td><select aria-label={`Draft term for ${course.courseCode}`} value={placement} disabled={disabled || !editable}
              onChange={event => { setAssignments(previous => ({ ...previous, [course.id]: event.target.value })); setDirty(true); }}>
              <option value="">{course.exitExamApproved ? 'Unassigned · approved exam can cover this course' : 'Unassigned'}</option>
              {data.terms.map(term => <option key={term.id} value={term.id}
                disabled={term.savedOnly || !course.availableTerms.includes(term.id)}>
                {term.termCode}{term.savedOnly ? ' · saved previous term' : !course.availableTerms.includes(term.id) ? ' · not offered' : ''}
              </option>)}
              {course.exitExamApproved && data.terms.filter(term => !term.savedOnly).map(term => <option key={term.id + ':exit'} value={term.id + ':exit'}>{term.termCode} · Approved exit exam</option>)}
              {placement.endsWith(':exit') && (!course.exitExamApproved || selectedTerm?.savedOnly) &&
                <option value={placement} disabled>{selectedTerm?.termCode || 'Saved term'} · Saved exam; approval needs recheck</option>}
            </select></td>
          </tr>;
        })}</tbody>
      </table></div>
      <div className="graduation-drafts-totals" aria-live="polite">{creditTotals(data, assignments).map(total => <p key={total.term}>
        <strong>{data.terms.find(term => term.id === total.term)?.termCode}:</strong> {total.hours} / {total.limit} hours{total.hours > total.limit ? ' · Over limit' : ''}
      </p>)}</div>
      {editable && issues.length > 0 && <div className="alert error" role="status"><strong>Saved-plan issues to resolve before submission</strong>
        <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
      {editable && dirty && <p role="status">You have unsaved edits. Save the draft to update its validation results.</p>}
      {editable && <div className="graduation-drafts-actions">
        <ActionButton type="button" className="primary" disabled={disabled} onClick={() => action('save', async () => {
          accept(await api(path, { method: 'PUT', body: { terms: draftTerms(assignments), expectedVersion: details.plan.version } }));
        })}>{busy === 'save' ? 'Saving…' : 'Save private draft'}</ActionButton>
        <ActionButton type="button" className="primary" disabled={disabled || dirty || issues.length > 0} onClick={async () => {
          if (!await askToConfirm('Submit the saved graduation plan for the Coordinator’s decision? It will become read-only and you will no longer be able to edit or delete it.', {
            title: 'Submit graduation plan', confirmLabel: 'Submit plan', cancelLabel: 'Keep private draft'
          })) return;
          action('submit', async () => accept(await api(path + '/submit', { method: 'POST', body: { expectedVersion: details.plan.version } })));
        }}>{busy === 'submit' ? 'Submitting…' : 'Submit graduation plan'}</ActionButton>
        <ActionButton type="button" className="secondary" disabled={disabled} onClick={async () => {
          if (!await askToConfirm('Delete this private graduation-plan draft? Its saved and unsaved work will be discarded.', {
            title: 'Delete graduation-plan draft', destructive: true, confirmLabel: 'Delete draft', cancelLabel: 'Keep draft'
          })) return;
          action('delete', async () => { const result = await api(path, { method: 'DELETE', body: { expectedVersion: details.plan.version } }); onDeleted(result.message); });
        }}>{busy === 'delete' ? 'Deleting…' : 'Delete draft'}</ActionButton>
      </div>}
    </>}
  </section>;
}
