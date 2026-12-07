import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import ExamCourseExemptions from './ExamCourseExemptions';
import { EXAM_DAYS, newExamPeriod, editExamPeriod, examPeriodForType, examSlotEnd, examPeriodBody, examPeriodProblems, examDate } from './examPeriodForm';
import './AcademicTermsView.css';
import './ExamPeriodsView.css';

export default function ExamPeriodsView({ onError }) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [termFilter, setTermFilter] = useState('');
  const [editor, setEditor] = useState(null);
  const [coursePeriodId, setCoursePeriodId] = useState('');
  const [form, setForm] = useState(() => newExamPeriod());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dialogRef = useRef(null);
  const loading = result?.revision !== revision;
  const data = loading ? null : result?.data;
  const problems = examPeriodProblems(form);

  useEffect(() => {
    let active = true;
    Promise.all([api('/exam-periods'), api('/academic-terms')]).then(([periods, terms]) => {
      if (active) setResult({ revision, data: { periods: periods.periods, terms: terms.terms } });
    }).catch(err => {
      if (active) {
        setResult({ revision, error: err.message });
        if (err.status === 401) onError(err);
      }
    });
    return () => { active = false; };
  }, [revision, onError]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (editor && !dialog.open) dialog.showModal();
    if (!editor && dialog.open) dialog.close();
  }, [editor]);

  function openEditor(period) {
    setForm(period ? editExamPeriod(period) : newExamPeriod(termFilter || data?.terms[0]?._id || ''));
    setEditor(period ? { id: period._id, version: period.__v } : {});
    setError('');
    setNotice('');
  }

  function closeEditor() {
    if (busy) return;
    setEditor(null);
    setError('');
  }

  async function save(event) {
    event.preventDefault();
    if (busy || problems.length) return;
    setBusy(true);
    setError('');
    try {
      const response = await api('/exam-periods' + (editor.id ? '/' + editor.id : ''), {
        method: editor.id ? 'PATCH' : 'POST', body: examPeriodBody(form, editor.version), notify: false
      });
      setNotice(response.message);
      setEditor(null);
      setRevision(value => value + 1);
    } catch (err) {
      setError([err.message, ...(err.errors || []).map(item => item.message)].join(' '));
      if (err.status === 401) onError(err);
    } finally { setBusy(false); }
  }

  function changeSlot(index, startTime) {
    setForm(previous => ({ ...previous, timeSlots: previous.timeSlots.map((slot, i) => i === index
      ? { startTime, endTime: examSlotEnd(startTime, previous.type) } : slot) }));
  }

  async function removePeriod(period) {
    if (busy || loading) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const label = `${period.term?.termCode || 'this term'} ${period.type}`;
      if (!await askToConfirm(`Delete the ${label} examination period (${examDate(period.startDate)} to ${examDate(period.endDate)})? This cannot be undone.`, {
        title: 'Delete examination period', destructive: true, confirmLabel: 'Delete period', cancelLabel: 'Keep period'
      })) return;
      const response = await api('/exam-periods/' + encodeURIComponent(period._id), {
        method: 'DELETE', body: { expectedVersion: period.__v }, notify: false
      });
      setNotice(response.message);
      setRevision(value => value + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally { setBusy(false); }
  }

  if (coursePeriodId) return <ExamCourseExemptions key={coursePeriodId} periodId={coursePeriodId} onError={onError}
    onBack={() => setCoursePeriodId('')} onChanged={() => setRevision(value => value + 1)} />;

  const periods = data?.periods || [];
  const visible = periods.filter(period => !termFilter || (period.term?._id || period.term) === termFilter);
  return <section className="terms-page exam-periods-page" aria-label="Examination period management" aria-busy={loading || busy}>
    <dialog ref={dialogRef} className="terms-editor-dialog exam-editor-dialog" aria-labelledby="exam-editor-title"
      onCancel={event => { event.preventDefault(); closeEditor(); }}>
      {editor && <form className="terms-editor-form" onSubmit={save}>
        <header className="terms-editor-header">
          <div>
            <span className={`terms-editor-mode-pill${editor.id ? ' editing' : ''}`}>{editor.id ? 'Editing examination period' : 'New examination period'}</span>
            <h2 id="exam-editor-title">{editor.id ? 'Edit examination period' : 'Create examination period'}</h2>
            <p>Set the examination dates and the daily slots available for scheduling.</p>
          </div>
          <ActionButton type="button" className="secondary terms-editor-close" icon="close" aria-label="Close" disabled={busy} onClick={closeEditor} />
        </header>
        <div className={`terms-editor-body${error ? ' has-error' : ''}`}>
          {error && <p className="alert error" role="alert">{error}</p>}
          <fieldset className="terms-field-group group-identity" disabled={busy}>
            <legend><Icon name="calendar" size={13} />Period details</legend>
            <div className="terms-field-grid">
              <div><label htmlFor="exam-term">Academic term</label>
                <select id="exam-term" required value={form.term} onChange={event => setForm({ ...form, term: event.target.value })}>
                  <option value="">Select an academic term</option>
                  {(data?.terms || []).map(term => <option key={term._id} value={term._id}>{term.termCode} · {term.season} {term.year}</option>)}
                </select>
              </div>
              <div><label htmlFor="exam-type">Examination type</label>
                <select id="exam-type" value={form.type} onChange={event => {
                  const type = event.target.value;
                  setForm(previous => examPeriodForType(previous, type));
                }}>
                  <option>Midterm</option><option>Final</option>
                </select>
              </div>
              <div><label htmlFor="exam-duration">Default duration (minutes)</label>
                <input id="exam-duration" type="number" readOnly value={form.defaultDuration} />
              </div>
            </div>
          </fieldset>
          <fieldset className="terms-field-group group-calendar" disabled={busy}>
            <legend><Icon name="calendar" size={13} />Examination dates</legend>
            <div className="terms-field-grid">
              <div><label htmlFor="exam-start">Start date</label>
                <input id="exam-start" type="date" required value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} />
              </div>
              <div><label htmlFor="exam-end">End date</label>
                <input id="exam-end" type="date" required min={form.startDate || undefined} value={form.endDate} onChange={event => setForm({ ...form, endDate: event.target.value })} />
              </div>
            </div>
          </fieldset>
          <fieldset className="terms-field-group exam-weekdays-group" disabled={busy}>
            <legend><Icon name="check" size={13} />Allowed weekdays</legend>
            <div className="exam-days">{EXAM_DAYS.map(day => <label key={day}>
              <input type="checkbox" checked={form.allowedDays.includes(day)} onChange={event => setForm({ ...form,
                allowedDays: event.target.checked ? [...form.allowedDays, day] : form.allowedDays.filter(value => value !== day) })} />{day}
            </label>)}</div>
          </fieldset>
          <fieldset className="terms-field-group group-deadlines" disabled={busy}>
            <legend><Icon name="clock" size={13} />Daily time slots</legend>
            <p className="exam-hint">Times use the university's local clock. End times are calculated automatically from the examination type.</p>
            {form.timeSlots.map((slot, index) => <div className="exam-slot-row" key={index}>
              <div><label htmlFor={`exam-slot-start-${index}`}>Slot {index + 1} start</label>
                <input id={`exam-slot-start-${index}`} type="time" required value={slot.startTime} onChange={event => changeSlot(index, event.target.value)} />
              </div>
              <div><label htmlFor={`exam-slot-end-${index}`}>Slot {index + 1} end</label>
                <input id={`exam-slot-end-${index}`} type="time" readOnly value={slot.endTime} />
              </div>
              <ActionButton type="button" className="secondary" aria-label={`Remove slot ${index + 1}`} onClick={() => setForm({ ...form, timeSlots: form.timeSlots.filter((_, i) => i !== index) })}>Remove slot {index + 1}</ActionButton>
            </div>)}
            <ActionButton type="button" className="secondary" onClick={() => setForm({ ...form, timeSlots: [...form.timeSlots, { startTime: '', endTime: '' }] })}>Add daily slot</ActionButton>
          </fieldset>
          <p id="exam-save-reason" className={`terms-validation-bar ${problems.length ? 'is-invalid' : 'is-valid'}`} role="status">
            <Icon name={problems.length ? 'clock' : 'check'} size={15} />{problems[0] || 'The examination period is ready to save.'}
          </p>
          <div className="terms-editor-actions">
            <ActionButton type="submit" className="primary" loading={busy} disabled={busy || problems.length > 0} aria-describedby="exam-save-reason">
              {editor.id ? 'Save examination period' : 'Create examination period'}
            </ActionButton>
            <ActionButton type="button" className="secondary" disabled={busy} onClick={closeEditor}>Cancel</ActionButton>
          </div>
        </div>
      </form>}
    </dialog>

    <header className="terms-hero">
      <div className="terms-hero-copy"><span className="terms-hero-icon" aria-hidden="true"><Icon name="calendar" size={24} /></span>
        <div><h2>Examination periods</h2><p>Configure midterm and final examination dates and daily time slots.</p></div>
      </div>
      <div className="terms-hero-actions">
        <ActionButton type="button" className="primary terms-create-btn" disabled={busy || !data?.terms.length || loading} onClick={() => openEditor()}>Create examination period</ActionButton>
        <ActionButton type="button" className="secondary terms-refresh-btn" disabled={loading || busy} onClick={() => setRevision(value => value + 1)}>Refresh</ActionButton>
      </div>
    </header>
    {notice && <p className="alert success" role="status">{notice}</p>}
    {error && !editor && <p className="alert error" role="alert">{error}</p>}
    {loading ? <LoadingIndicator label="Loading examination periods" /> : result?.error ? <p className="alert error" role="alert">{result.error} Use Refresh to try again.</p> : data && <>
      <div className="terms-toolbar">
        <label className="exam-filter">Academic term
          <select value={termFilter} disabled={busy} onChange={event => setTermFilter(event.target.value)}>
            <option value="">All academic terms</option>
            {data.terms.map(term => <option key={term._id} value={term._id}>{term.termCode} · {term.season} {term.year}</option>)}
          </select>
        </label>
        <span className="terms-count-pill" role="status">{visible.length} of {periods.length} periods</span>
      </div>
      {!data.terms.length ? <div className="terms-empty"><h3>Create an academic term first</h3><p>Use Academic terms in the Administration menu, then return here to configure its examination period.</p></div>
        : !visible.length ? <div className="terms-empty"><span className="terms-empty-icon" aria-hidden="true"><Icon name="calendar" size={24} /></span><h3>No examination periods found</h3><p>Create a midterm or final period for an existing academic term.</p></div>
          : <div className="terms-grid">{visible.map(period => <article className="term-card" data-season={period.term?.season} key={period._id}>
            <div className="term-card-header"><div className="term-card-title">
              <h3 className="term-card-code">{period.term?.termCode || 'Unavailable term'} · {period.type}</h3>
              <span className="term-card-year">{period.term?.season} {period.term?.year}</span>
            </div><div className="exam-period-actions">
              <ActionButton type="button" className="secondary" disabled={busy} aria-label={`Edit ${period.term?.termCode || 'period'} ${period.type}`} onClick={() => openEditor(period)}>Edit examination period</ActionButton>
              <ActionButton type="button" className="secondary danger" disabled={busy} aria-label={`Delete ${period.term?.termCode || 'period'} ${period.type}`} onClick={() => removePeriod(period)}>Delete examination period</ActionButton>
            </div></div>
            <dl className="term-card-dates">
              <div className="term-date-tile"><dt>Start date</dt><dd>{examDate(period.startDate)}</dd></div>
              <div className="term-date-tile"><dt>End date</dt><dd>{examDate(period.endDate)}</dd></div>
              <div className="term-date-tile tile-wide"><dt>Allowed weekdays</dt><dd>{period.allowedDays.join(', ')}</dd></div>
              <div className="term-date-tile tile-wide"><dt>Daily slots · {period.defaultDuration} minute exams</dt><dd>{period.timeSlots.map(slot => <span className="exam-slot-label" key={slot.startTime}>{slot.startTime}–{slot.endTime}</span>)}</dd></div>
            </dl>
            <ActionButton type="button" className="secondary exam-course-manage" icon="book" disabled={busy}
              aria-label={`Course exemptions for ${period.term?.termCode || 'period'} ${period.type}`}
              onClick={() => { setError(''); setNotice(''); setCoursePeriodId(period._id); }}>
              Course exemptions · {period.excludedCourses?.length || 0} saved
            </ActionButton>
          </article>)}</div>}
    </>}
  </section>;
}
