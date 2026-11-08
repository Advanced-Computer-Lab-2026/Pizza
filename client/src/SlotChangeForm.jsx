import { useState } from 'react';
import ActionButton from './ui/ActionButton';
import { api } from './api';

export default function SlotChangeForm({ slotChange, version, onError }) {
  const [selection, setSelection] = useState('');
  const [preferenceNote, setPreferenceNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const selected = slotChange.options[selection];

  async function submit(event) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const { message } = await api('/schedules/me/slot-changes', {
        method: 'POST', body: {
          scheduleId: slotChange.scheduleId, expectedVersion: version,
          offering: selected.offering, fromSlotId: selected.slotId, preferenceNote
        }
      });
      setResult({ message });
      setSelection('');
      setPreferenceNote('');
    } catch (error) {
      setResult({ message: error.message, error: true });
      if (error.status === 401) onError?.(error);
    } finally {
      setBusy(false);
    }
  }

  return <section className="registered-courses" aria-labelledby="slot-change-heading">
    <h2 id="slot-change-heading">Request a slot change</h2>
    <p className="muted">Choose one assigned group. Your current assignment stays in place while the request is pending.</p>
    <form className="advisor-form" onSubmit={submit}>
      <label>Assigned group
        <select required value={selection} disabled={busy} onChange={event => setSelection(event.target.value)}>
          <option value="">Select a group</option>
          {slotChange.options.map((slot, index) => <option key={JSON.stringify([slot.offering, slot.slotId])} value={index}>
            {slot.courseCode} · {slot.type} · Group {slot.groupNumber}
          </option>)}
        </select>
      </label>
      <label>Preference note (optional)
        <textarea rows={3} maxLength={2000} disabled={busy} value={preferenceNote} onChange={event => setPreferenceNote(event.target.value)}
          placeholder="For example, a preferred group or day" />
      </label>
      <ActionButton type="submit" className="primary" disabled={busy || !selected}>
        {busy ? 'Submitting…' : 'Submit slot-change request'}
      </ActionButton>
    </form>
    {result && <p className={`alert${result.error ? ' error' : ''}`} role={result.error ? 'alert' : 'status'}>{result.message}</p>}
  </section>;
}
