import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { egp, extraHoursDraft } from './extraHoursRequest';

export default function ExtraHoursRequestForm({ studentId, onChanged }) {
  const [options, setOptions] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [hours, setHours] = useState({});
  const [bachelorOverride, setBachelorOverride] = useState(null);
  const [search, setSearch] = useState('');
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const resultRef = useRef(null);
  const base = `/schedules/students/${encodeURIComponent(studentId)}/extra-hours`;
  useEffect(() => {
    let active = true;
    api(`${base}/options`).then(data => {
      if (!Array.isArray(data?.courses) || (!data.probation && !data.graduation)) {
        throw new Error('Extra-hours eligibility is unavailable. Try loading it again.');
      }
      if (active) { setOptions(data); setLoadError(''); }
    })
      .catch(error => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [base, revision]);

  const canRequestCompanions = Boolean(options?.bachelorEligible && options?.bachelorSeason);
  const bachelor = canRequestCompanions && bachelorOverride !== false;
  const draft = extraHoursDraft(options, hours, bachelor);
  const change = callback => { callback(); setQuote(null); setResult(null); };
  const reset = () => { setHours({}); setQuote(null); setSearch(''); setResult(null); };
  async function review(event) {
    event.preventDefault();
    if (draft.blocker || busy) return;
    setBusy('review'); setResult(null);
    try { setQuote(await api(`${base}/preview`, { method: 'POST', body: draft.body, readOnly: true })); }
    catch (error) { setResult({ error: true, text: error.message }); }
    finally { setBusy(''); }
  }
  async function submit() {
    if (!quote || busy) return;
    setBusy('submit'); setResult(null);
    try {
      const saved = await api(base, { method: 'POST', body: { ...draft.body, expectedTotalCost: quote.totalCost } });
      setResult({ text: `Request submitted for ${saved.totalHours} hours (${egp(saved.totalCost)}). Track the Coordinator’s decision in Advising requests.` });
      setQuote(null); setHours({}); setRevision(value => value + 1); onChanged?.();
    } catch (error) {
      setResult({ error: true, text: error.message }); setQuote(null); setRevision(value => value + 1);
    } finally {
      setBusy('');
      resultRef.current?.focus();
    }
  }

  if (loadError) return <div className="extra-hours-request"><p className="alert error" role="alert">{loadError}</p>
    <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Retry eligibility</ActionButton></div>;
  if (!options) return <LoadingIndicator label="Loading extra-hours eligibility" />;
  const shown = options.courses.filter(course => `${course.courseCode} ${course.title}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="extra-hours-request" aria-busy={Boolean(busy)}>
    <p className="muted">Select whole courses for the request. Their full credit hours are billed at EGP 800/hour for new courses or EGP 1,000/hour for repeated courses. The increase above the allowance is calculated from your saved draft and requested courses.</p>
    <dl className="extra-hours-metrics">
      <div><dt>Current allowance</dt><dd>{options.allowedHours} hours</dd></div>
      <div><dt>Already committed</dt><dd>{options.committedHours} extra hours</dd></div>
      <div><dt>Maximum total</dt><dd>{options.maximumTotalHours} hours</dd></div>
      <div><dt>Available to request</dt><dd>{bachelor ? options.bachelorAvailableHours : options.availableHours} hours</dd></div>
    </dl>
    {!options.probation && <p className="extra-hours-policy">{options.graduation.explanation}{options.graduation.expectedCompletion &&
      <> Expected completion: {new Date(options.graduation.expectedCompletion).toLocaleDateString()}.</>}</p>}
    <div ref={resultRef} tabIndex={-1}>{result && <p className={`alert${result.error ? ' error' : ''}`} role={result.error ? 'alert' : 'status'}>{result.text}</p>}</div>
    {options.blockedReason && <p className="alert info" role="status">{options.blockedReason}</p>}
    {!options.blockedReason && !quote && <form onSubmit={review}>
      <label className="extra-hours-companions"><input type="checkbox" checked={bachelor} disabled={Boolean(busy) || !canRequestCompanions}
        onChange={event => change(() => setBachelorOverride(event.target.checked))}/>
        <span>Bachelor-project companion courses<small>{canRequestCompanions
          ? 'Select all companion courses before reviewing the request. All companion hours require approval.'
          : 'Save the project season in the draft to request companion courses.'}</small></span></label>
      <label>Find an eligible course<input type="search" value={search} disabled={Boolean(busy)} onChange={event => setSearch(event.target.value)} placeholder="Course code or name" /></label>
      <fieldset disabled={Boolean(busy)} className="extra-hours-courses"><legend>Courses and requested hours</legend>
        {shown.map(course => {
          const selected = Object.hasOwn(hours, course.course);
          return <div className={`extra-hours-course${selected ? ' is-selected' : ''}`} key={course.course}>
            <label className="extra-hours-course-choice"><input type="checkbox" checked={selected} disabled={Boolean(course.blockedReason)}
              onChange={event => change(() => setHours(previous => {
                const next = { ...previous };
                if (event.target.checked) next[course.course] = String(course.credits);
                else delete next[course.course];
                return next;
              }))}/><span><strong>{course.courseCode}</strong> · {course.title}<small>{course.credits} credit hours · {course.courseCategory} · {egp(course.pricePerHour)}/hour</small>
              {course.blockedReason && <small>{course.blockedReason}</small>}</span></label>
            {selected && <label className="extra-hours-course-input">Requested hours for {course.courseCode}
              <input type="number" required min="0.01" max={course.credits} step="0.01" value={hours[course.course]} readOnly
                onChange={event => change(() => setHours(previous => ({ ...previous, [course.course]: event.target.value })))}/></label>}
          </div>;
        })}
        {!shown.length && <p className="muted">{options.courses.length ? 'No eligible courses match your search.' : 'No eligible published courses are available for this student and term.'}</p>}
      </fieldset>
      <p className="extra-hours-estimate" role="status">Selected courses <strong>{draft.items.length}</strong> · Course hours <strong>{draft.totalHours}</strong> · Planned total <strong>{draft.projectedTotalHours}</strong> · Allowance increase <strong>{draft.additionalHours}</strong> · Estimated cost <strong>{egp(draft.totalCost)}</strong></p>
      <p className="muted" id={`extra-hours-help-${studentId}`}>{draft.blocker || 'Review the itemized cost before submitting. No payment is taken when you submit.'}</p>
      <div className="draft-actions">
        <ActionButton type="submit" className="primary" disabled={Boolean(busy || draft.blocker)} loading={busy === 'review'} title={draft.blocker} aria-describedby={`extra-hours-help-${studentId}`}>
          Review request</ActionButton>
        <ActionButton type="button" className="secondary" disabled={Boolean(busy) || !Object.keys(hours).length} onClick={reset}>Clear selection</ActionButton>
      </div>
    </form>}
    {quote && <section className="extra-hours-review" aria-label="Review extra-hours request">
      <h4>Review your request</h4>
      <p className="extra-hours-estimate">Requested: <strong>{quote.totalHours} hours</strong> · Total cost: <strong>{egp(quote.totalCost)}</strong></p>
      <p className="muted">Full course hours: {quote.totalHours}. Additional allowance requested: {quote.additionalHours} hours.</p>
      <p className="extra-hours-scroll-hint muted">Scroll the table sideways to view all prices.</p>
      <div className="extra-hours-table" tabIndex={0} role="region" aria-label="Itemized extra-hours cost"><table>
        <thead><tr><th scope="col">Course</th><th scope="col">Category</th><th scope="col">Hours</th><th scope="col">Per hour</th><th scope="col">Subtotal</th></tr></thead>
        <tbody>{quote.items.map(item => <tr key={item.course}><td>{item.courseCode}<small>{item.title}</small></td><td>{item.courseCategory}</td><td>{item.hours}</td><td>{egp(item.pricePerHour)}</td><td>{egp(item.subtotal)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Total</th><td>{quote.totalHours}</td><td></td><td>{egp(quote.totalCost)}</td></tr></tfoot>
      </table></div>
      <p className="muted">Authorized total if approved: {quote.eligibility.projectedTotalHours} of {quote.eligibility.maximumTotalHours} hours. The Coordinator reviews this request before the student chooses payment or installment deferral.</p>
      <div className="draft-actions"><ActionButton type="button" className="secondary" disabled={Boolean(busy)} onClick={() => setQuote(null)}>Back to request</ActionButton>
        <ActionButton type="button" className="primary" disabled={Boolean(busy)} onClick={submit}>{busy === 'submit' ? 'Submitting request…' : 'Submit extra-hours request'}</ActionButton></div>
    </section>}
  </div>;
}
