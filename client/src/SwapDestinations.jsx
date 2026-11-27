import LoadingIndicator from './ui/LoadingIndicator';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import WeeklyCalendar from './WeeklyCalendar';
import { toggleGroup, keepEligible, submitBlocker, reviewSummary, activeRequestSummary } from './swapSubmission';
import './SwapDestinations.css';

// REQ 34: preview eligible destination groups. REQ 35: request a whole-schedule swap to one or more of them.
export default function SwapDestinations({ onError, onSubmitted }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [revision, setRevision] = useState(0);
  const [desired, setDesired] = useState([]);
  const [reviewing, setReviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const refresh = useCallback(() => { setRevision(value => value + 1); }, []);

  useEffect(() => {
    let active = true;
    api('/schedules/me/swap-destinations').then(data => {
      if (!active) return;
      setResult(data);
      setSelectedId(previous => data.groups?.some(group => group.id === previous) ? previous : '');
      setDesired(previous => keepEligible(previous, data.groups));
      setError('');
    }).catch(err => {
      if (!active) return;
      setResult(null);
      setError(err.message);
      if (err.status === 401) onError?.(err);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [onError, revision]);

  const groups = result?.groups || [];
  const group = groups.find(item => item.id === selectedId);
  const submission = result?.submission;
  const currentGroup = result?.currentGroup;
  const blocker = submitBlocker({ submission, selected: desired, currentGroup, submitting });

  const submit = async () => {
    if (blocker) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await api('/schedules/me/swap-requests', { method: 'POST', body: { desiredGroups: desired } });
      setDesired([]);
      setReviewing(false);
      onSubmitted?.();
    } catch (err) {
      setSubmitError(err.message);
      if (err.status === 401) onError?.(err);
      // The deadline, eligibility or an existing request may have changed: reload the options.
      if (err.status === 409) { setLoading(true); refresh(); }
    } finally {
      setSubmitting(false);
    }
  };

  return <section className="swap-destinations" aria-label="Whole-schedule swap destinations">
    <div className="swap-destinations-heading">
      <div><h2>Explore eligible swap groups</h2>
        <p className="muted">Compare complete weekly schedules for groups in your term with exactly your registered subjects.</p></div>
      <button type="button" className="swap-refresh" onClick={() => { setLoading(true); refresh(); }} disabled={loading}>Refresh groups</button>
    </div>
    {loading && <LoadingIndicator label="Checking eligible destination groups" />}
    {!loading && error && <div role="alert" className="alert error">{error} <button type="button" onClick={() => { setLoading(true); refresh(); }}>Try again</button></div>}
    {!loading && !error && groups.length === 0 && <p role="status" className="swap-empty">{result?.message || 'No eligible destination groups are available right now.'}</p>}
    {!loading && !error && groups.length > 0 && <>
      <p className="swap-count" role="status">{groups.length} eligible {groups.length === 1 ? 'group' : 'groups'} found</p>
      <label htmlFor="swap-destination-group">Choose a destination group to preview</label>
      <select id="swap-destination-group" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Select a group</option>
        {groups.map(item => <option key={item.id} value={item.id}>Group {item.groupNumber} — {item.major}, semester {item.semester}</option>)}
      </select>
      {group ? <div className="swap-preview" key={group.id}>
        <h3>Group {group.groupNumber} · Complete weekly schedule</h3>
        <p><strong>Subjects:</strong> {group.courseCodes.join(', ')}</p>
        <p className="muted">Days off: {group.daysOff.length ? group.daysOff.join(', ') : 'None'} · Campus local time</p>
        <WeeklyCalendar schedule={group} />
        <p className="muted">Preview only. Use the request form below to ask for a swap.</p>
      </div> : <p className="muted">Select a group above to see all its lectures, tutorials, and labs.</p>}

      {submission && <div className="swap-request-form" aria-label="Request a whole-schedule swap">
        <h3>Request a whole-schedule swap</h3>
        <dl className="swap-request-current">
          <div><dt>Your current group</dt><dd>Group {currentGroup}</dd></div>
          <div><dt>Your current schedule</dt><dd>Attached automatically from your processed schedule</dd></div>
          {submission.swapDeadline && <div><dt>Swap deadline</dt><dd>{new Date(submission.swapDeadline).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>}
        </dl>
        {!submission.canSubmit ? <div className="alert info" role="status">
          <strong>{submission.reason}</strong>
          {submission.activeRequest && <p>{activeRequestSummary(submission.activeRequest)} You can follow or withdraw it under <em>My swap requests</em> below.</p>}
        </div> : <>
          <fieldset className="swap-request-groups" disabled={submitting}>
            <legend>Desired groups (select one or more)</legend>
            {groups.map(item => <label key={item.id} className="swap-request-option">
              <input type="checkbox" checked={desired.includes(item.groupNumber)}
                onChange={() => { setDesired(previous => toggleGroup(previous, item.groupNumber)); setReviewing(false); setSubmitError(''); }} />
              Group {item.groupNumber} <span className="muted">— {item.major}, semester {item.semester}</span>
            </label>)}
          </fieldset>
          {submitError && <p className="alert error" role="alert">{submitError}</p>}
          {!reviewing
            ? <ActionButton type="button" className="primary" icon="check" disabled={Boolean(blocker)} title={blocker || undefined}
              onClick={() => setReviewing(true)}>Review request</ActionButton>
            : <div className="swap-request-review" role="region" aria-label="Review your swap request">
              <p>{reviewSummary(currentGroup, desired)}</p>
              <p className="muted">You can have only one active swap request. It stays open until another student completes it or the deadline passes.</p>
              <div className="swap-request-actions">
                <ActionButton type="button" className="primary" icon="check" disabled={Boolean(blocker)} title={blocker || undefined} onClick={submit}>
                  {submitting ? 'Submitting request…' : 'Submit swap request'}</ActionButton>
                <ActionButton type="button" className="secondary" icon="arrow" disabled={submitting} onClick={() => setReviewing(false)}>Back to group selection</ActionButton>
              </div>
            </div>}
          {!reviewing && blocker && desired.length === 0 && <p className="muted">{blocker}</p>}
        </>}
      </div>}
    </>}
  </section>;
}
