import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import './CourseOfferingDuplicate.css';

const seasons = ['Winter', 'Spring', 'Summer'];
const label = term => `${term.year} ${term.season} (${term.termCode})`;
const meetingsFor = slot => slot.meetings?.length ? slot.meetings : [slot];

export default function CourseOfferingDuplicate({ terms, initialTarget = '', onBack, onReview, onError }) {
  const [targetId, setTargetId] = useState(initialTarget);
  const [sourceYear, setSourceYear] = useState('');
  const [sourceSeason, setSourceSeason] = useState('');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const reportHeading = useRef(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (preview || result) reportHeading.current?.focus(); }, [preview, result]);

  const target = terms.find(t => t._id === targetId);
  const previousTerms = target ? terms.filter(t => seasons.includes(t.season) && new Date(t.termStart) < new Date(target.termStart)) : [];
  const years = [...new Set(previousTerms.map(t => t.year))].sort((a, b) => b - a);
  const source = previousTerms.find(t => String(t.year) === sourceYear && t.season === sourceSeason);
  const report = result || preview;
  const reset = () => { setPreview(null); setError(''); };

  async function loadPreview(event) {
    event.preventDefault();
    if (!source || !target || pending.current) return;
    pending.current = true; setBusy('preview'); setError(''); setPreview(null);
    try {
      const data = await api('/course-offerings/duplicate/preview', { method: 'POST', body: { sourceTerm: source._id, targetTerm: target._id }, readOnly: true });
      if (mounted.current) setPreview(data);
    } catch (err) { if (mounted.current) { setError(err.message); if (err.status === 401) onError?.(err); } }
    finally { pending.current = false; if (mounted.current) setBusy(''); }
  }

  async function duplicate() {
    if (!preview?.summary.toCopy || pending.current) return;
    pending.current = true; setBusy('copy'); setError('');
    try {
      const data = await api('/course-offerings/duplicate', { method: 'POST', body: {
        sourceTerm: preview.source._id, targetTerm: preview.target._id, previewToken: preview.previewToken
      } });
      if (mounted.current) setResult(data);
    } catch (err) {
      if (mounted.current) { setError(err.message); setPreview(null); if (err.status === 401) onError?.(err); }
    } finally { pending.current = false; if (mounted.current) setBusy(''); }
  }

  return <section className="offering-browser offering-duplicate" aria-busy={Boolean(busy)}>
    <ActionButton type="button" className="secondary" disabled={Boolean(busy)} onClick={onBack}>Back to course offerings</ActionButton>
    <div className="duplication-heading"><span className="duplication-kicker">TERM PREPARATION</span><h2>Duplicate course offerings</h2>
      <p className="muted">Reuse a previous term’s teaching structure, then review the new drafts before publishing.</p></div>
    <ol className="duplication-steps" aria-label="Duplication progress">
      {['Choose terms', 'Review preview', 'Review drafts'].map((step, i) => <li key={step} aria-current={(result ? 2 : preview ? 1 : 0) === i ? 'step' : undefined}><span>{i + 1}</span>{step}</li>)}
    </ol>
    {!result && <form className="profile-card duplication-form" onSubmit={loadPreview}>
      <h3>Choose the source and destination</h3>
      <div className="duplication-fields">
        <label>Target academic term<select required value={targetId} disabled={Boolean(busy)} onChange={e => { setTargetId(e.target.value); setSourceYear(''); setSourceSeason(''); reset(); }}>
          <option value="">Select target term</option>{terms.filter(t => seasons.includes(t.season)).map(t => <option key={t._id} value={t._id}>{label(t)}</option>)}</select></label>
        <label>Source academic year<select required value={sourceYear} disabled={!target || Boolean(busy)} onChange={e => { setSourceYear(e.target.value); setSourceSeason(''); reset(); }}>
          <option value="">Select previous year</option>{years.map(year => <option key={year} value={year}>{year}</option>)}</select></label>
        <label>Source season<select required value={sourceSeason} disabled={!sourceYear || Boolean(busy)} onChange={e => { setSourceSeason(e.target.value); reset(); }}>
          <option value="">Select season</option>{seasons.filter(season => previousTerms.some(t => String(t.year) === sourceYear && t.season === season)).map(season => <option key={season}>{season}</option>)}</select></label>
      </div>
      {source && <p className="duplication-source-label" role="status">Selected source: <strong>{label(source)}</strong></p>}
      {target && !previousTerms.length && <p className="alert info" role="status">No earlier Winter, Spring or Summer term is available. Choose a later target term.</p>}
      <div className="duplication-policy"><strong>Every copy starts as an unpublished draft.</strong>
        <p>Courses, instructors, eligible groups, meetings, rooms and maximum capacities are copied. Assigned students start at zero and remaining seats equal maximum capacity. Enrollments, schedules, requests and activity history are excluded.</p>
        <p>Courses already offered in the target term are skipped. Unavailable catalogue courses are listed and excluded. Room and instructor conflicts are flagged for review.</p></div>
      <div className="offering-actions"><ActionButton className="primary" type="submit" disabled={!source || Boolean(busy)} loading={busy === 'preview'} title={!source ? 'Choose a target term, source year and source season.' : undefined}>{preview ? 'Refresh preview' : 'Preview duplication'}</ActionButton>
        <ActionButton className="secondary" type="button" disabled={Boolean(busy)} onClick={onBack}>Cancel</ActionButton></div>
    </form>}
    {error && <p className="alert error" role="alert">{error} Preview again to check the latest source and target.</p>}
    {busy === 'copy' && <p role="status">Creating unpublished drafts… Keep this page open until the result appears.</p>}
    {report && <section className="profile-card duplication-report" aria-labelledby="duplication-report-heading">
      <div className="offering-browser-heading"><div><h3 id="duplication-report-heading" ref={reportHeading} tabIndex={-1}>{result ? 'Drafts created' : 'Review the duplication preview'}</h3>
        <p className="muted">{label(report.source)} → {label(report.target)}</p></div><span className="status-badge badge-inactive">Unpublished drafts</span></div>
      {result && <p className="alert success" role="status">{report.summary.copied} offering{report.summary.copied === 1 ? '' : 's'} copied. Review the drafts and resolve conflicts before publishing.</p>}
      <div className={`duplication-summary${report.summary.unavailable ? ' has-unavailable' : ''}`}>
        <div><strong>{result ? report.summary.copied : report.summary.toCopy}</strong><span>{result ? 'Copied' : 'To copy'}</span></div>
        <div><strong>{report.summary.skipped}</strong><span>Already in target · skipped</span></div>
        <div><strong>{report.summary.withConflicts}</strong><span>Copies needing conflict review</span></div>
        {!!report.summary.unavailable && <div><strong>{report.summary.unavailable}</strong><span>Unavailable catalogue courses · excluded</span></div>}
      </div>
      {!report.rows.length && <p className="empty">The source term has no course offerings. Choose another source.</p>}
      {!!report.rows.length && !report.summary.toCopy && <p className="alert info" role="status">{report.summary.unavailable ? 'No source offerings are available to copy. Review the unavailable catalogue courses and any existing target offerings below.' : 'All source courses already have offerings in the target term. No copies will be created.'}</p>}
      {!!report.summary.unavailable && <p className="alert warning" role="status">{report.summary.unavailable} source offering{report.summary.unavailable === 1 ? '' : 's'} refer{report.summary.unavailable === 1 ? 's' : ''} to unavailable catalogue courses and will be excluded. {result ? 'Only valid offerings were copied.' : 'You can copy the valid offerings shown below.'}</p>}
      {!!report.summary.withConflicts && <p className="alert warning" role="status">Conflicting offerings can be copied as drafts. Review their rooms and instructors before publishing them.</p>}
      <ul className="duplication-course-list">{report.rows.map(row => <li className="duplication-course" key={row.sourceOfferingId}>
        <div className="offering-browser-heading"><h4>{row.course.courseCode} <span>{row.course.title}</span></h4><span className={`status-badge ${row.action === 'Skip' ? 'badge-inactive' : row.action === 'Unavailable' || row.conflicts.length ? 'badge-status-approval' : 'badge-active'}`}>{row.action === 'Unavailable' ? 'Unavailable · excluded' : row.action === 'Skip' ? 'Skip existing' : row.conflicts.length ? 'Review conflicts' : result ? 'Copied' : 'Ready to copy'}</span></div>
        {row.action === 'Unavailable' ? <div className="duplication-unavailable"><p>{row.issue}</p><p className="muted">Source offering ID: <code>{row.sourceOfferingId}</code></p></div> : row.action === 'Skip' ? <p className="muted">This course already exists in the target term. Its offering and assignments are preserved.</p> : <>
          <p className="muted">{row.structure.slots.length} groups · Instructors: {row.structure.instructors.map(p => p.fullName || p.email).join(', ') || 'Not assigned'} · Eligible groups: {row.structure.eligibleGroups.map(g => `${g.major} / semester ${g.semester}`).join(', ') || 'None recorded'}</p>
          {!!row.conflicts.length && <ul className="duplication-conflicts" aria-label={`Conflicts for ${row.course.courseCode}`}>{row.conflicts.map((conflict, i) => <li key={i}><strong>{conflict.type} conflict:</strong> {conflict.resource}, {conflict.day} {conflict.startTime}–{conflict.endTime}, {conflict.group}; overlaps {conflict.withCourse} {conflict.withGroup}.</li>)}</ul>}
          <details><summary>Review groups and copied capacities</summary><div className="offering-table-scroll" tabIndex={0} role="region" aria-label={`${row.course.courseCode} group details`}><table className="management-table"><thead><tr><th scope="col">Group</th><th scope="col">Weekly meetings</th><th scope="col">Instructor</th><th scope="col">Maximum</th><th scope="col">Assigned</th><th scope="col">Remaining</th></tr></thead><tbody>
            {row.structure.slots.map(slot => <tr key={slot.slotId}><td>{slot.type} {slot.groupNumber}</td><td><ul className="offering-meetings">{meetingsFor(slot).map((meeting, i) => <li key={i}>{meeting.day} {meeting.startTime}–{meeting.endTime}<span>{meeting.room}{meeting.instructor && ` · ${meeting.instructor.fullName || meeting.instructor.email}`}</span></li>)}</ul></td><td>{slot.instructor?.fullName || slot.instructor?.email || 'Offering instructors'}</td><td>{slot.maxCapacity}</td><td>0</td><td>{slot.maxCapacity}</td></tr>)}
          </tbody></table></div></details>
        </>}
      </li>)}</ul>
      <div className="draft-actions">{result ? <ActionButton type="button" className="primary" onClick={() => onReview(result.target._id)}>Review target offerings</ActionButton> : <>
        <ActionButton type="button" className="primary" disabled={Boolean(busy) || !preview.summary.toCopy} onClick={duplicate} title={!preview.summary.toCopy ? 'No valid new offerings are available. Review excluded courses or choose another source.' : undefined}>Create {preview.summary.toCopy} unpublished draft{preview.summary.toCopy === 1 ? '' : 's'}</ActionButton>
        <ActionButton type="button" className="secondary" disabled={Boolean(busy)} onClick={onBack}>Cancel</ActionButton></>}
      </div>
    </section>}
  </section>;
}
