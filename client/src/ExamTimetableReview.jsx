import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import { examDate } from './examPeriodForm';

const PAGE_SIZE = 5;
function Pager({ label, page, count, onChange, busy }) {
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (pages === 1) return null;
  return <nav className="exam-preparation-pagination" aria-label={label}>
    <ActionButton type="button" className="secondary" disabled={busy || page === 1} onClick={() => onChange(page - 1)}>Previous</ActionButton>
    <span>Page {page} of {pages} · {count} items</span>
    <ActionButton type="button" className="secondary" disabled={busy || page === pages} onClick={() => onChange(page + 1)}>Next</ActionButton>
  </nav>;
}
function endTime(start, duration) {
  if (!start || !duration) return '';
  const [hour, minute] = start.split(':').map(Number), end = hour * 60 + minute + Number(duration);
  return end < 1440 ? `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` : '';
}
function Exams({ entries, name, onEdit, busy, flagged = [] }) {
  const [page, setPage] = useState(1), current = Math.min(page, Math.max(1, Math.ceil(entries.length / PAGE_SIZE)));
  return <>
    <div className="exam-review-table-wrap"><table className="exam-review-table" aria-label={name}>
      <thead><tr><th>Course</th><th>Date and time (Cairo)</th><th>Duration</th><th>Location</th>{onEdit && <th>Actions</th>}</tr></thead>
      <tbody>{entries.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(entry => <tr key={entry.courseId}>
        <td><strong>{entry.courseCode}</strong><span>{entry.title}</span>{flagged.includes(entry.courseId) && <strong className="exam-review-flag">Review needed</strong>}</td>
        <td>{examDate(entry.date)}<span>{entry.startTime}–{entry.endTime}</span></td><td>{entry.duration} min</td><td>{entry.location || 'Location pending'}</td>
        {onEdit && <td><ActionButton type="button" className="secondary" icon="edit" disabled={busy} onClick={() => onEdit(entry)} aria-label={`Edit ${entry.courseCode}`}>Edit</ActionButton></td>}
      </tr>)}</tbody>
    </table></div>
    {!entries.length && <p className="exam-preparation-note">No examinations placed yet. Add an eligible course below.</p>}
    <Pager label={`${name} pages`} page={current} count={entries.length} onChange={setPage} busy={busy} />
  </>;
}

export default function ExamTimetableReview({ periodId, onError, onCandidates }) {
  const [data, setData] = useState(null), [candidates, setCandidates] = useState(null);
  const [reload, setReload] = useState(0), [candidateId, setCandidateId] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [editor, setEditor] = useState(null), [confirmation, setConfirmation] = useState('');
  const [issuePage, setIssuePage] = useState(1);
  const mounted = useRef(false);
  const path = '/exam-preparation/' + encodeURIComponent(periodId) + '/timetable';
  useEffect(() => {
    let active = true; mounted.current = true;
    Promise.allSettled([api(path), api('/exam-preparation/' + encodeURIComponent(periodId) + '/candidates')]).then(([context, generated]) => {
      if (!active) return;
      if (context.status === 'rejected') throw context.reason;
      setData(context.value);
      if (generated.status === 'fulfilled') { setCandidates(generated.value); setCandidateId(generated.value.generation?.candidates[0]?.id || ''); }
      else { setCandidates(null); setCandidateId(''); if (generated.reason.status === 401) onError(generated.reason); }
    }).catch(err => { if (active) { setError(err.message); if (err.status === 401) onError(err); } });
    return () => { active = false; mounted.current = false; };
  }, [path, periodId, reload, onError]);

  function tokens() {
    return { expectedPeriodVersion: data.periodVersion, expectedDraftId: data.draft?.id || null,
      expectedDraftVersion: data.draft?.version || 0, expectedPublicationRevision: data.publicationRevision };
  }
  async function change(action, extra = {}, method = 'POST') {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api(path + action, { method, notify: false, body: { ...tokens(), ...extra } });
      if (!mounted.current) return;
      setData(response); setNotice(response.message); setEditor(null); setConfirmation(''); setIssuePage(1);
    } catch (err) { if (mounted.current) { setError(err.message); if (err.status === 401) onError(err); } }
    finally { if (mounted.current) setBusy(false); }
  }
  function openEditor(entry) {
    setConfirmation(''); setEditor(entry ? { ...entry, existing: true } : { courseId: data.courses.find(course => !data.draft.entries.some(exam => exam.courseId === course.id))?.id || '',
      date: data.configuration.startDate, startTime: data.configuration.timeSlots[0]?.startTime || '', duration: data.configuration.defaultDuration, location: '', existing: false });
  }
  const draft = data?.draft, published = data?.published, report = draft?.validation;
  const issues = report?.issues || [], pages = Math.max(1, Math.ceil(issues.length / PAGE_SIZE)), currentIssuePage = Math.min(issuePage, pages);
  const choices = candidates?.generation?.candidates || [];
  const locked = busy || Boolean(editor) || Boolean(confirmation);
  return <section className="exam-review-panel" aria-label="Timetable review and publication" aria-busy={!data || busy}>
    <header className="exam-priority-heading"><div><h3>Review and publish</h3><p>Save a candidate, edit examinations and resolve every blocking issue.</p></div>
      <ActionButton type="button" className="secondary" disabled={locked} onClick={() => { setError(''); setNotice(''); setReload(value => value + 1); }}>Reload timetable</ActionButton></header>
    {!data && !error && <LoadingIndicator label="Loading examination timetable" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {data && <>
      {data.sourceError && <p className="alert error" role="alert">Current registration validation is unavailable: {data.sourceError} Saved timetable previews remain available. Resolve this issue before editing or publishing.</p>}
      {data.review?.needsReview && <div className="alert error" role="alert"><strong>Published examinations need coordinator review.</strong>
        <p>Confirmed registrations or period settings changed, or validation found blocking issues. The published timetable has not been changed.</p>
        {data.review.error && <p>{data.review.error}</p>}
        {data.review.validation?.metrics && <p>{data.review.validation.metrics.studentClashes} student clashes · {data.review.validation.metrics.affectedStudents} affected students.
          {' '}{data.review.courseIds.map(id => data.courses.find(course => course.id === id)?.courseCode || published?.entries.find(entry => entry.courseId === id)?.courseCode).filter(Boolean).join(', ')}</p>
        }
        {data.review.validation?.issues.length > 0 && <details><summary>Published validation issues ({data.review.validation.issues.length})</summary>
          <ul>{data.review.validation.issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul></details>}
      </div>}
      <div className="exam-review-selection">
        <label>Candidate to review<select value={candidateId} disabled={locked || !choices.length} onChange={event => setCandidateId(event.target.value)}>
          {!choices.length && <option value="">Generate candidate timetables first</option>}
          {choices.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
        </select></label>
        <ActionButton type="button" className="secondary" disabled={locked || !candidateId || !candidates?.generation?.isCurrent}
          onClick={() => draft ? setConfirmation('replace') : change('/draft', { candidateId, expectedGenerationRevision: candidates.generationRevision })}>Save candidate as review draft</ActionButton>
        {!choices.length && <ActionButton type="button" className="secondary" disabled={Boolean(data.sourceError)} onClick={onCandidates}>Open candidate timetables</ActionButton>}
      </div>
      {choices.length > 0 && !candidates.generation.isCurrent && <p className="alert">Candidates use older registrations or settings. Review priorities and regenerate them before selecting a new draft. Existing review drafts can still be edited and validated.</p>}
      {published && <details className="exam-review-published"><summary>Current publication · Revision {published.publicationRevision} · {published.entries.length} examinations</summary>
        <p className="exam-preparation-note">Published {new Date(published.publishedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo). It remains current until a validated replacement is published.</p>
        <Exams entries={published.entries} name="Published examinations" flagged={data.review?.courseIds} busy={busy} />
      </details>}
      {published && <ActionButton type="button" className="secondary" disabled={locked || Boolean(data.sourceError)}
        onClick={() => draft ? setConfirmation('revise') : change('/revise')}>Create draft from published timetable</ActionButton>}
      {!draft && <div className="terms-empty"><h4>No review draft</h4><p>Select a saved candidate{published ? ' or create a revision of the current publication' : ''} to begin review.</p></div>}
      {draft && <>
        <div className="exam-priority-result-heading"><h4>{draft.label} · Review draft {draft.revision}</h4><span className="exam-priority-source">Source priorities: {draft.priorities.mode} · {draft.priorities.model || 'non-AI'}</span></div>
        <p className="exam-preparation-note">{data.configuration.allowedDays.join(', ')} · {examDate(data.configuration.startDate)}–{examDate(data.configuration.endDate)} · Allowed daily slots: {data.configuration.timeSlots.map(slot => `${slot.startTime}–${slot.endTime}`).join(', ')}. Friday is a day off.</p>
        <Exams entries={draft.entries} name="Review draft examinations" onEdit={openEditor} busy={locked || Boolean(data.sourceError)} />
        <div className="exam-priority-actions">
          <ActionButton type="button" className="secondary" disabled={locked || !data.courses.some(course => !draft.entries.some(entry => entry.courseId === course.id))} onClick={() => openEditor(null)}>Place unscheduled course</ActionButton>
          <ActionButton type="button" className="secondary" disabled={locked || Boolean(data.sourceError)} onClick={() => change('/validate')}>Validate timetable</ActionButton>
          <ActionButton type="button" className="primary" disabled={locked || !report.canPublish} onClick={() => setConfirmation('publish')}>Publish timetable</ActionButton>
        </div>
        {editor && <form className="exam-review-editor" aria-label="Edit draft examination" onSubmit={event => { event.preventDefault(); change('/entries/' + encodeURIComponent(editor.courseId), {
          entry: { date: editor.date, startTime: editor.startTime, duration: Number(editor.duration), location: editor.location } }, 'PUT'); }}>
          <h4>{editor.existing ? 'Edit examination' : 'Place unscheduled course'}</h4>
          <div className="exam-review-fields">
            <label>Course<select required disabled={busy || editor.existing} value={editor.courseId} onChange={event => setEditor({ ...editor, courseId: event.target.value })}>
              {data.courses.filter(course => editor.existing ? course.id === editor.courseId : !draft.entries.some(entry => entry.courseId === course.id)).map(course => <option key={course.id} value={course.id}>{course.courseCode} · {course.title}</option>)}
            </select></label>
            <label>Examination date<input required type="date" value={editor.date} disabled={busy} onChange={event => setEditor({ ...editor, date: event.target.value })} /></label>
            <label>Start time<input required type="time" value={editor.startTime} disabled={busy} onChange={event => setEditor({ ...editor, startTime: event.target.value })} /></label>
            <label>Duration (minutes)<input required type="number" min="1" max="1439" step="1" value={editor.duration} disabled={busy} onChange={event => setEditor({ ...editor, duration: event.target.value })} /></label>
            <label>End time<input type="time" value={endTime(editor.startTime, editor.duration)} readOnly aria-readonly="true" /></label>
            <label>Location<input maxLength="120" value={editor.location} disabled={busy} placeholder="e.g. C5.101" onChange={event => setEditor({ ...editor, location: event.target.value })} /></label>
          </div>
          <p className="exam-preparation-note">The period default remains fixed. This draft examination may use a shorter duration that fits an allowed daily slot.</p>
          <div className="exam-priority-actions"><ActionButton type="submit" className="primary" disabled={busy} loading={busy}>Save examination</ActionButton>
            <ActionButton type="button" className="secondary" disabled={busy} onClick={() => setEditor(null)}>Cancel edit</ActionButton>
            {editor.existing && <ActionButton type="button" className="secondary" icon="trash" disabled={busy} onClick={() => setConfirmation('remove')}>Remove from draft</ActionButton>}</div>
        </form>}
        <div className="exam-review-validation" aria-label="Timetable validation" aria-live="polite">
          <h4>{report.canPublish ? 'Ready for publication' : `${issues.length} blocking validation issue${issues.length === 1 ? '' : 's'}`}</h4>
          {report.metrics && <p>{report.metrics.scheduledCourses}/{report.metrics.requiredCourses} courses scheduled · {report.metrics.studentClashes} student clashes · {report.metrics.affectedStudents} affected students · {report.metrics.locationClashes} location overlaps</p>}
          <ul>{issues.slice((currentIssuePage - 1) * PAGE_SIZE, currentIssuePage * PAGE_SIZE).map((issue, index) => <li key={`${issue.code}:${index}`}>{issue.message}</li>)}</ul>
          <Pager label="Validation issue pages" page={currentIssuePage} count={issues.length} onChange={setIssuePage} busy={busy} />
          <p className="exam-preparation-note">Checked {new Date(report.checkedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo). Publication revalidates current registrations and settings.</p>
          {report.unscheduledCourses.length > 0 && <p className="exam-preparation-note">Place the missing courses manually above, or ask an Administrator for additional examination slots and regenerate candidates.</p>}
        </div>
      </>}
      {confirmation && <div className="exam-review-confirm" role="group" aria-label="Confirm timetable action">
        <p>{confirmation === 'publish' ? `Publish ${draft.entries.length} examinations as revision ${data.publicationRevision + 1}? ${published ? 'This will replace the current publication after validation.' : 'This will make the validated timetable current for students.'}`
          : confirmation === 'remove' ? 'Remove this examination from the review draft? It will be listed as unscheduled.' : 'Replace the current review draft with a new draft revision? The current publication remains visible.'}</p>
        <div className="exam-priority-actions"><ActionButton type="button" className="primary" disabled={busy} loading={busy} onClick={() => {
          if (confirmation === 'publish') change('/publish', { expectedValidationFingerprint: draft.validation.fingerprint });
          else if (confirmation === 'remove') change('/entries/' + encodeURIComponent(editor.courseId), {}, 'DELETE');
          else if (confirmation === 'revise') change('/revise');
          else change('/draft', { candidateId, expectedGenerationRevision: candidates.generationRevision });
        }}>{confirmation === 'publish' ? 'Confirm publication' : 'Confirm'}</ActionButton>
          <ActionButton type="button" className="secondary" disabled={busy} onClick={() => setConfirmation('')}>Cancel</ActionButton></div>
      </div>}
    </>}
  </section>;
}
