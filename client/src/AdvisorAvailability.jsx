import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisorAvailability.css';

const weekdays = [
  { value: 1, label: 'Monday' }, { value: 2, label: 'Tuesday' }, { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' }, { value: 5, label: 'Friday' }, { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' }
];
const empty = () => ({ version: 0, timeZone: '', appointmentDurationMinutes: '', weeklyWindows: [], blockedPeriods: [] });
const utcInput = value => value ? new Date(value).toISOString().slice(0, 16) : '';

export default function AdvisorAvailability() {
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    api('/advisor-availability/me').then(data => {
      if (!active) return;
      const value = data.availability;
      setForm(value ? {
        ...value,
        weeklyWindows: value.weeklyWindows || [],
        blockedPeriods: (value.blockedPeriods || []).map(period => ({ ...period, startAt: utcInput(period.startAt), endAt: utcInput(period.endAt) }))
      } : empty());
    }).catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function update(field, value) { setForm(current => ({ ...current, [field]: value })); setNotice(''); }
  function updateWindow(index, field, value) {
    setForm(current => ({ ...current, weeklyWindows: current.weeklyWindows.map((window, i) => i === index ? { ...window, [field]: value } : window) }));
    setNotice('');
  }
  function updateBlocked(index, field, value) {
    setForm(current => ({ ...current, blockedPeriods: current.blockedPeriods.map((period, i) => i === index ? { ...period, [field]: value } : period) }));
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    const body = {
      expectedVersion: form.version,
      timeZone: form.timeZone.trim(),
      appointmentDurationMinutes: Number(form.appointmentDurationMinutes),
      weeklyWindows: form.weeklyWindows.map(({ weekday, startTime, endTime }) => ({ weekday: Number(weekday), startTime, endTime })),
      blockedPeriods: form.blockedPeriods.map(({ startAt, endAt, reason }) => ({
        startAt: new Date(`${startAt}:00Z`).toISOString(),
        endAt: new Date(`${endAt}:00Z`).toISOString(),
        ...(reason?.trim() && { reason: reason.trim() })
      }))
    };
    try {
      const result = await api('/advisor-availability/me', { method: 'PUT', body });
      const value = result.availability;
      setForm({ ...value, weeklyWindows: value.weeklyWindows || [], blockedPeriods: (value.blockedPeriods || []).map(period => ({ ...period, startAt: utcInput(period.startAt), endAt: utcInput(period.endAt) })) });
      setNotice(result.message || 'Availability saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingIndicator label="Loading your availability" />;

  return <section className="advisor-availability" aria-labelledby="availability-heading">
    <header className="advisor-availability-heading">
      <div><p className="eyebrow">Advisor settings</p><h1 id="availability-heading">My availability</h1>
        <p>Set the weekly times when students may request a consultation and the dates or times you are unavailable.</p></div>
    </header>
    <p className="alert info">Weekly windows are saved as local times in the timezone you select. Blocked periods are entered in UTC. Timezone-aware slot generation and daylight-saving handling are pending for REQ 145.</p>
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}

    <form className="advisor-availability-form" onSubmit={save}>
      <section className="advisor-availability-card" aria-labelledby="availability-settings-title">
        <h2 id="availability-settings-title">Timezone and appointment duration</h2>
        <div className="advisor-availability-fields">
          <label>Advisor IANA timezone
            <input name="timeZone" type="text" required disabled={saving} value={form.timeZone} onChange={event => update('timeZone', event.target.value)} placeholder="Africa/Cairo" autoComplete="off" />
            <span className="field-hint">Enter a timezone such as Africa/Cairo or Europe/Berlin.</span>
          </label>
          <label>Appointment duration (minutes)
            <input name="appointmentDurationMinutes" type="number" min="1" step="1" required disabled={saving} value={form.appointmentDurationMinutes} onChange={event => update('appointmentDurationMinutes', event.target.value)} />
          </label>
        </div>
      </section>

      <section className="advisor-availability-card" aria-labelledby="weekly-windows-title">
        <div className="advisor-availability-section-heading"><h2 id="weekly-windows-title">Recurring weekly windows</h2>
          <ActionButton type="button" className="secondary" disabled={saving} onClick={() => update('weeklyWindows', [...form.weeklyWindows, { weekday: 1, startTime: '', endTime: '' }])}>Add window</ActionButton></div>
        {!form.weeklyWindows.length ? <p className="muted">No weekly availability windows yet.</p> : form.weeklyWindows.map((window, index) => <div className="advisor-availability-row" key={`window-${index}`}>
          <label>Weekday<select aria-label={`Window ${index + 1} weekday`} disabled={saving} value={window.weekday} onChange={event => updateWindow(index, 'weekday', event.target.value)}>{weekdays.map(day => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label>
          <label>Start time<input aria-label={`Window ${index + 1} start time`} type="time" required disabled={saving} value={window.startTime} onChange={event => updateWindow(index, 'startTime', event.target.value)} /></label>
          <label>End time<input aria-label={`Window ${index + 1} end time`} type="time" required disabled={saving} value={window.endTime} onChange={event => updateWindow(index, 'endTime', event.target.value)} /></label>
          <ActionButton type="button" className="secondary" disabled={saving} aria-label={`Remove window ${index + 1}`} onClick={() => update('weeklyWindows', form.weeklyWindows.filter((_, i) => i !== index))}>Remove</ActionButton>
        </div>)}
      </section>

      <section className="advisor-availability-card" aria-labelledby="blocked-periods-title">
        <div className="advisor-availability-section-heading"><h2 id="blocked-periods-title">Blocked dates and times</h2>
          <ActionButton type="button" className="secondary" disabled={saving} onClick={() => update('blockedPeriods', [...form.blockedPeriods, { startAt: '', endAt: '', reason: '' }])}>Add blocked period</ActionButton></div>
        <p className="field-hint">Enter both timestamps in UTC. Existing appointments are not changed by availability edits.</p>
        {!form.blockedPeriods.length ? <p className="muted">No blocked periods yet.</p> : form.blockedPeriods.map((period, index) => <div className="advisor-availability-row advisor-availability-row--blocked" key={period.id || `blocked-${index}`}>
          <label>Start (UTC)<input aria-label={`Blocked period ${index + 1} start UTC`} type="datetime-local" step="60" required disabled={saving} value={period.startAt} onChange={event => updateBlocked(index, 'startAt', event.target.value)} /></label>
          <label>End (UTC)<input aria-label={`Blocked period ${index + 1} end UTC`} type="datetime-local" step="60" required disabled={saving} value={period.endAt} onChange={event => updateBlocked(index, 'endAt', event.target.value)} /></label>
          <label>Reason (optional)<input aria-label={`Blocked period ${index + 1} reason`} type="text" disabled={saving} value={period.reason || ''} onChange={event => updateBlocked(index, 'reason', event.target.value)} /></label>
          <ActionButton type="button" className="secondary" disabled={saving} aria-label={`Remove blocked period ${index + 1}`} onClick={() => update('blockedPeriods', form.blockedPeriods.filter((_, i) => i !== index))}>Remove</ActionButton>
        </div>)}
      </section>

      <div className="advisor-availability-actions"><ActionButton className="primary" disabled={saving} loading={saving}>Save availability</ActionButton></div>
    </form>
  </section>;
}
