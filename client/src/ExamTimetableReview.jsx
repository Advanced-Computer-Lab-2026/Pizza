import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import { examDate } from './examPeriodForm';

const PAGE_SIZE = 6;

function Pager({ label, page, count, onChange, busy }) {
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (pages === 1) return null;
  return <nav className="exam-preparation-pagination" aria-label={label}>
    <ActionButton type="button" className="secondary" icon="arrow" disabled={busy || page === 1} onClick={() => onChange(page - 1)}>Previous</ActionButton>
    <span>Page {page} of {pages}</span>
    <ActionButton type="button" className="secondary" icon="chevron" disabled={busy || page === pages} onClick={() => onChange(page + 1)}>Next</ActionButton>
  </nav>;
}

function endTime(start, duration) {
  if (!start || !duration) return '';
  const [hour, minute] = start.split(':').map(Number);
  const end = hour * 60 + minute + Number(duration);
  if (end < 1 || end >= 1440) return '';
  return String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0');
}

function Exams({ entries, name, onEdit, busy, flagged = [] }) {
  const [page, setPage] = useState(1);
  const current = Math.min(page, Math.max(1, Math.ceil(entries.length / PAGE_SIZE)));
  if (!entries.length) return <p className="exam-empty">No exams in this draft.</p>;
  return <>
    <div className="exam-review-table-wrap"><table className="exam-review-table" aria-label={name}>
      <thead><tr><th scope="col">Course</th><th scope="col">Date and time (Cairo)</th><th scope="col">Duration</th>{onEdit && <th scope="col">Edit</th>}</tr></thead>
      <tbody>{entries.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(entry => <tr key={entry.courseId}>
        <td><strong>{entry.courseCode}</strong><span>{entry.title}</span>{flagged.includes(entry.courseId) && <strong className="exam-review-flag">Review needed</strong>}</td>
        <td>{examDate(entry.date)}<span>{entry.startTime}–{entry.endTime}</span></td><td>{entry.duration} min</td>
        {onEdit && <td><ActionButton type="button" className="secondary" icon="edit" disabled={busy} onClick={() => onEdit(entry)} aria-label={'Edit ' + entry.courseCode}>Edit</ActionButton></td>}
      </tr>)}</tbody>
    </table></div>
    <Pager label={name + ' pages'} page={current} count={entries.length} onChange={setPage} busy={busy} />
  </>;
}

export default function ExamTimetableReview({ periodId, initialData, onError, onBusyChange, onCandidates }) {
  const [data, setData] = useState(initialData);
  const [reload, setReload] = useState(0);
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState(null);
  const [issuePage, setIssuePage] = useState(1);
  const mounted = useRef(false);
  const editorRef = useRef(null);
  const path = '/exam-preparation/' + encodeURIComponent(periodId) + '/timetable';
  const busy = Boolean(action);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (reload === 0 && initialData) return undefined;
    let active = true;
    api(path).then(result => {
      if (active) setData(result);
    }).catch(error => {
      if (active) { setError(error.message); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [path, reload, onError, initialData]);

  const draft = data?.draft;
  const published = data?.published;
  const report = draft?.validation;
  const issues = report?.issues || [];
  const currentIssuePage = Math.min(issuePage, Math.max(1, Math.ceil(issues.length / PAGE_SIZE)));
  const unscheduled = draft ? data.courses.filter(course => !draft.entries.some(exam => exam.courseId === course.id)) : [];
  const editorOpen = Boolean(editor);

  useEffect(() => {
    if (editorOpen) editorRef.current?.focus();
  }, [editorOpen]);

  async function change(nextAction, extra = {}, method = 'POST', confirmation) {
    if (busy) return;
    setAction(nextAction);
    onBusyChange(true);
    try {
      if (confirmation && !await askToConfirm(confirmation.message, confirmation.options)) return;
      if (!mounted.current) return;
      setError('');
      setNotice('');
      const response = await api(path + nextAction, { method, notify: false, body: {
        expectedPeriodVersion: data.periodVersion, expectedDraftId: draft?.id || null,
        expectedDraftVersion: draft?.version || 0, expectedPublicationRevision: data.publicationRevision, ...extra,
      } });
      if (!mounted.current) return;
      setData(response);
      setNotice(nextAction === '/publish' ? response.message : '');
      setEditor(null);
      setIssuePage(1);
    } catch (error) {
      if (mounted.current) { setError(error.message); if (error.status === 401) onError(error); }
    } finally {
      if (mounted.current) setAction('');
      onBusyChange(false);
    }
  }

  function openEditor(entry) {
    setEditor(entry ? { ...entry, existing: true } : {
      courseId: unscheduled[0]?.id || '', date: data.configuration.startDate,
      startTime: data.configuration.timeSlots[0]?.startTime || '', duration: data.configuration.defaultDuration, existing: false,
    });
  }

  return <section className="exam-review-panel" aria-label="Timetable review and publication" aria-busy={(!data && !error) || busy}>
    <header className="exam-section-heading">
      <h3>Edit &amp; publish</h3>
      <ActionButton type="button" className="secondary" disabled={busy || editorOpen}
        onClick={() => { setError(''); setNotice(''); setData(null); setReload(value => value + 1); }}>Reload timetable</ActionButton>
    </header>
    {!data && !error && <LoadingIndicator label="Loading examination timetable" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {data && <>
      {data.sourceError && <p className="alert error" role="alert">{data.sourceError}</p>}
      {data.review?.needsReview && <details className="exam-draft-issues">
        <summary>Published timetable needs review</summary>
        {data.review.error && <p>{data.review.error}</p>}
        <ul>{data.review.validation?.issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul>
        <p>{data.review.courseIds?.map(id => data.courses.find(course => course.id === id)?.courseCode ||
          published?.entries.find(entry => entry.courseId === id)?.courseCode).filter(Boolean).join(', ')}</p>
      </details>}
      {draft && <>
        <div className="exam-draft-heading">
          <div><h4>{draft.label}</h4><span>Draft {draft.revision} · {draft.entries.length} exams</span></div>
          {unscheduled.length > 0 && <ActionButton type="button" className="secondary" icon="plus"
            disabled={busy || editorOpen || Boolean(data.sourceError)} onClick={() => openEditor(null)}>Place unscheduled course</ActionButton>}
        </div>
        <Exams key={draft.id} entries={draft.entries} name="Review draft examinations" onEdit={openEditor} busy={busy || editorOpen || Boolean(data.sourceError)} />
        {editor && <form className="exam-review-editor" aria-label="Edit draft examination" onSubmit={event => {
          event.preventDefault();
          void change('/entries/' + encodeURIComponent(editor.courseId), {
            entry: { date: editor.date, startTime: editor.startTime, duration: Number(editor.duration) },
          }, 'PUT');
        }}>
          <h4>{editor.existing ? 'Edit ' + editor.courseCode : 'Place unscheduled course'}</h4>
          <div className="exam-review-fields">
            {!editor.existing && <label>Course<select required disabled={busy} value={editor.courseId} onChange={event => setEditor({ ...editor, courseId: event.target.value })}>
              {unscheduled.map(course => <option key={course.id} value={course.id}>{course.courseCode} · {course.title}</option>)}
            </select></label>}
            <label>Examination date<input ref={editorRef} required type="date" value={editor.date} disabled={busy} onChange={event => setEditor({ ...editor, date: event.target.value })} /></label>
            <label>Start time<input required type="time" value={editor.startTime} disabled={busy} onChange={event => setEditor({ ...editor, startTime: event.target.value })} /></label>
            <label>Duration (minutes)<input required type="number" min="1" max="1439" step="1" value={editor.duration} disabled={busy} onChange={event => setEditor({ ...editor, duration: event.target.value })} /></label>
            <label>End time<input type="time" value={endTime(editor.startTime, editor.duration)} readOnly /></label>
          </div>
          <p className="exam-note">{data.configuration.allowedDays.join(', ')} · {data.configuration.timeSlots.map(slot => slot.startTime + '–' + slot.endTime).join(', ')} Cairo</p>
          <div className="exam-action-row">
            <ActionButton type="submit" className="primary" disabled={busy} loading={busy}>Save examination</ActionButton>
            <ActionButton type="button" className="secondary" disabled={busy} onClick={() => setEditor(null)}>Cancel</ActionButton>
            {editor.existing && <ActionButton type="button" className="secondary" icon="trash" showLabel disabled={busy} onClick={() => void change(
              '/entries/' + encodeURIComponent(editor.courseId), {}, 'DELETE', {
                message: 'Remove ' + editor.courseCode + ' from this draft?',
                options: { title: 'Remove examination', destructive: true, confirmLabel: 'Remove examination' },
              })}>Remove from draft</ActionButton>}
          </div>
        </form>}
        <div className="exam-review-validation" data-valid={report.canPublish} aria-label="Timetable validation" aria-live="polite">
          <div className="exam-section-heading">
            <div>
              <h4><Icon name={report.canPublish ? 'check' : 'shield'} size={18} />
                {report.canPublish ? 'Ready to publish' : issues.length + (issues.length === 1 ? ' issue to resolve' : ' issues to resolve')}
              </h4>
              {report.metrics && <p>{report.metrics.scheduledCourses}/{report.metrics.requiredCourses} courses · {report.metrics.studentClashes} clashes · {report.metrics.affectedStudents} affected students</p>}
            </div>
            <div className="exam-action-row">
              <ActionButton type="button" className="secondary" disabled={busy || editorOpen || Boolean(data.sourceError)}
                onClick={() => void change('/validate')}>Validate</ActionButton>
              <ActionButton type="button" className="primary" disabled={busy || editorOpen || !report.canPublish}
                loading={action === '/publish'} onClick={() => void change('/publish', { expectedValidationFingerprint: report.fingerprint }, 'POST', {
                  message: 'Publish ' + draft.entries.length + ' examinations for students?',
                  options: { title: 'Publish timetable', confirmLabel: 'Confirm publication' },
                })}>Publish timetable</ActionButton>
            </div>
          </div>
          {issues.length > 0 && <ul>{issues.slice((currentIssuePage - 1) * PAGE_SIZE, currentIssuePage * PAGE_SIZE)
            .map((issue, index) => <li key={issue.code + ':' + index}>{issue.message}</li>)}</ul>}
          <Pager label="Validation issue pages" page={currentIssuePage} count={issues.length} onChange={setIssuePage} busy={busy} />
        </div>
      </>}
      {published && <details className="exam-current-publication" open={draft ? undefined : true}>
        <summary><Icon name="check" size={18} /> Published · Revision {published.publicationRevision} · {published.entries.length} exams</summary>
        <Exams key={published.id} entries={published.entries} name="Published examinations" flagged={data.review?.courseIds} busy={busy} />
        <ActionButton type="button" className="secondary" icon="edit" showLabel disabled={busy || editorOpen || Boolean(data.sourceError)}
          onClick={() => void change('/revise', {}, 'POST', draft ? {
            message: 'Replace the current draft with a copy of this publication?',
            options: { title: 'Replace review draft', confirmLabel: 'Replace draft' },
          } : undefined)}>Revise publication</ActionButton>
      </details>}
      {!draft && !published && <div className="exam-empty">
        <p>Choose a candidate to start a review draft.</p>
        {!data.sourceError && <ActionButton type="button" className="secondary" onClick={onCandidates}>Choose a draft</ActionButton>}
      </div>}
    </>}
  </section>;
}
