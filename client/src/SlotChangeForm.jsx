import { useState } from 'react';
import ActionButton from './ui/ActionButton';
import { api } from './api';
import { NOTE_LIMIT, optionKey, optionLabel, meetingSummary, requestBlocker, requestBody } from './slotChangeRequest';

// REQ 40: an advising student asks staff to change one assigned lecture, tutorial or lab group in their
// completed schedule. The schedule itself is not changed here.
export default function SlotChangeForm({ slotChange, version, onError, onSubmitted }) {
  const [selection, setSelection] = useState('');
  const [preferenceNote, setPreferenceNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  // Components requested in this visit, until the schedule is reloaded with their pending flag.
  const [submitted, setSubmitted] = useState([]);
  const componentKey = option => `${option.course}:${option.type}`;
  const isSubmitted = option => submitted.includes(componentKey(option));
  const selected = slotChange.options.find(option => optionKey(option) === selection);
  const blocker = requestBlocker({ option: selected, note: preferenceNote, busy, submitted: selected ? isSubmitted(selected) : false });
  const deadline = slotChange.deadline ? new Date(slotChange.deadline) : null;

  async function submit(event) {
    event.preventDefault();
    if (blocker) return;
    setBusy(true);
    setResult(null);
    try {
      const { message } = await api('/schedules/me/slot-changes', { method: 'POST', body: requestBody(slotChange, version, selected, preferenceNote) });
      setResult({ message });
      setSubmitted(keys => [...keys, componentKey(selected)]);
      setSelection('');
      setPreferenceNote('');
      onSubmitted?.();
    } catch (error) {
      setResult({ message: error.message, error: true });
      if (error.status === 401) onError?.(error);
    } finally {
      setBusy(false);
    }
  }

  return <section className="registered-courses" aria-labelledby="slot-change-heading">
    <h2 id="slot-change-heading">Request a slot change</h2>
    <p className="muted">Choose one assigned lecture, tutorial or lab group. Your advisor reviews the request; your current
      assignment stays in place while it is pending.
      {deadline && !Number.isNaN(deadline.getTime()) && <> Requests close at the advising deadline:{' '}
        <strong>{deadline.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</strong>.</>}
    </p>
    <form className="advisor-form" onSubmit={submit}>
      <label>Assigned group
        <select required value={selection} disabled={busy} onChange={event => { setSelection(event.target.value); setResult(null); }}>
          <option value="">Select a group</option>
          {slotChange.options.map(option => <option key={optionKey(option)} value={optionKey(option)}
            disabled={option.pendingRequest || isSubmitted(option)}>{optionLabel(option, isSubmitted(option))}</option>)}
        </select>
      </label>
      {selected && <dl className="slot-change-current" aria-label="Selected current group">
        <div><dt>Course</dt><dd>{selected.courseCode}{selected.courseName ? ` — ${selected.courseName}` : ''}</dd></div>
        <div><dt>Component</dt><dd>{selected.type}</dd></div>
        <div><dt>Current group</dt><dd>Group {selected.groupNumber}: {meetingSummary(selected.meetings)}</dd></div>
      </dl>}
      <label>Preference note (optional)
        <textarea rows={3} maxLength={NOTE_LIMIT} disabled={busy} value={preferenceNote} onChange={event => setPreferenceNote(event.target.value)}
          placeholder="For example, a preferred group or day" />
      </label>
      <p className="muted">{preferenceNote.length}/{NOTE_LIMIT.toLocaleString('en-US')} characters</p>
      <ActionButton type="submit" className="primary" disabled={Boolean(blocker)} title={blocker || undefined}>
        {busy ? 'Submitting…' : 'Submit slot-change request'}
      </ActionButton>
    </form>
    {result && <p className={`alert${result.error ? ' error' : ''}`} role={result.error ? 'alert' : 'status'}>{result.message}</p>}
  </section>;
}
