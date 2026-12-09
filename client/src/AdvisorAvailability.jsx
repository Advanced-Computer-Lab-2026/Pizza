import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisorAvailability.css';

const weekdays = [
  { value: 1, label: 'Monday' }, { value: 2, label: 'Tuesday' }, { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' }, { value: 5, label: 'Friday' }, { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' }
];
const empty = () => ({ version: 0, appointmentDurationMinutes: '', weeklyWindows: [], blockedPeriods: [] });

export default function AdvisorAvailability() {
  const [form, setForm] = useState(empty);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    api('/advisor-availability/me').then(({ availability }) => {
      if (active) setForm(availability || empty());
    }).catch(err => { if (active) setLoadError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  function update(field, value) { setForm(current => ({ ...current, [field]: value })); setNotice(''); }
  function updateWindow(index, field, value) {
    setForm(current => ({ ...current, weeklyWindows: current.weeklyWindows.map((window, i) => i === index ? { ...window, [field]: value } : window) }));
    setNotice('');
  }
  function updateBlocked(index, field, value) {
    setForm(current => ({
      ...current,
      blockedPeriods: current.blockedPeriods.map((period, i) => i === index
        ? { ...period, [field]: value, partialDay: field === 'reason' && period.partialDay }
        : period)
    }));
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    const body = {
      expectedVersion: form.version,
      appointmentDurationMinutes: Number(form.appointmentDurationMinutes),
      weeklyWindows: form.weeklyWindows.map(({ weekday, startTime, endTime }) => ({ weekday: Number(weekday), startTime, endTime })),
      blockedPeriods: form.blockedPeriods.map(({ id, startDate, endDate, reason, partialDay }) => ({
        startDate,
        endDate: endDate || startDate,
        ...(reason?.trim() && { reason: reason.trim() }),
        ...(partialDay && { id })
      }))
    };
    try {
      const result = await api('/advisor-availability/me', { method: 'PUT', body });
      setForm(result.availability);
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
      <span className="advisor-availability-hero-icon"><Icon name="calendar" size={25} /></span>
      <div>
        <h1 id="availability-heading">My availability</h1>
        <p>Set your weekly consultation hours and block dates when you’re away.</p>
      </div>
      <span className="advisor-availability-zone"><Icon name="clock" size={16} />Cairo time</span>
    </header>
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {loadError ? <div className="alert error" role="alert">
      <span>{loadError}</span>{' '}
      <ActionButton type="button" className="secondary" icon="refresh" onClick={() => {
        setLoadError('');
        setLoading(true);
        setLoadAttempt(attempt => attempt + 1);
      }}>Retry</ActionButton>
    </div> :
    <form className="advisor-availability-form" onSubmit={save}>
      <section className="advisor-availability-card advisor-availability-card--duration" aria-labelledby="availability-settings-title">
        <div className="advisor-availability-card-copy">
          <span className="advisor-availability-card-icon"><Icon name="clock" size={21} /></span>
          <div>
            <h2 id="availability-settings-title">Appointment duration</h2>
            <p>Choose how long each student consultation lasts.</p>
          </div>
        </div>
        <label className="advisor-availability-duration">Minutes
          <input name="appointmentDurationMinutes" type="number" min="1" step="1" required disabled={saving} value={form.appointmentDurationMinutes} onChange={event => update('appointmentDurationMinutes', event.target.value)} />
        </label>
      </section>

      <section className="advisor-availability-card advisor-availability-card--weekly" aria-labelledby="weekly-windows-title">
        <div className="advisor-availability-section-heading">
          <div className="advisor-availability-card-copy">
            <span className="advisor-availability-card-icon"><Icon name="calendar" size={21} /></span>
            <div>
              <h2 id="weekly-windows-title">Recurring weekly windows</h2>
              <p>Students can book within these hours each week.</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary advisor-availability-add" disabled={saving} onClick={() => update('weeklyWindows', [...form.weeklyWindows, { weekday: 1, startTime: '', endTime: '' }])}>Add window</ActionButton>
        </div>
        {!form.weeklyWindows.length ? <p className="advisor-availability-empty">Add a window to open your first consultation slots.</p> : form.weeklyWindows.map((window, index) => <div className="advisor-availability-row" key={`window-${index}`}>
          <label>Weekday<select aria-label={`Window ${index + 1} weekday`} disabled={saving} value={window.weekday} onChange={event => updateWindow(index, 'weekday', event.target.value)}>{weekdays.map(day => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label>
          <label>Start time<input aria-label={`Window ${index + 1} start time`} type="time" required disabled={saving} value={window.startTime} onChange={event => updateWindow(index, 'startTime', event.target.value)} /></label>
          <label>End time<input aria-label={`Window ${index + 1} end time`} type="time" required disabled={saving} value={window.endTime} onChange={event => updateWindow(index, 'endTime', event.target.value)} /></label>
          <ActionButton type="button" className="secondary advisor-availability-remove" disabled={saving} aria-label={`Remove window ${index + 1}`} onClick={() => update('weeklyWindows', form.weeklyWindows.filter((_, i) => i !== index))}>Remove</ActionButton>
        </div>)}
      </section>

      <section className="advisor-availability-card advisor-availability-card--blocked" aria-labelledby="blocked-periods-title">
        <div className="advisor-availability-section-heading">
          <div className="advisor-availability-card-copy">
            <span className="advisor-availability-card-icon"><Icon name="calendar" size={21} /></span>
            <div>
              <h2 id="blocked-periods-title">Blocked dates</h2>
              <p>Block whole days, including the last date. For a single day, enter just the first date.</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary advisor-availability-add" disabled={saving} onClick={() => update('blockedPeriods', [...form.blockedPeriods, { startDate: '', endDate: '', reason: '' }])}>Add blocked dates</ActionButton>
        </div>
        {!form.blockedPeriods.length ? <p className="advisor-availability-empty">No dates are blocked.</p> : form.blockedPeriods.map((period, index) => <div className="advisor-availability-row advisor-availability-row--blocked" key={period.id || `blocked-${index}`}>
          {period.partialDay && <p className="advisor-availability-legacy">Existing partial-day block. Editing its dates makes it a full-day block.</p>}
          <label>First date<input aria-label={`Blocked period ${index + 1} first date`} type="date" required disabled={saving} value={period.startDate} onChange={event => updateBlocked(index, 'startDate', event.target.value)} /></label>
          <label>Last date (optional)<input aria-label={`Blocked period ${index + 1} last date`} type="date" min={period.startDate || undefined} disabled={saving} value={period.endDate} onChange={event => updateBlocked(index, 'endDate', event.target.value)} /></label>
          <label>Reason (optional)<input aria-label={`Blocked period ${index + 1} reason`} type="text" disabled={saving} value={period.reason || ''} onChange={event => updateBlocked(index, 'reason', event.target.value)} /></label>
          <ActionButton type="button" className="secondary advisor-availability-remove" disabled={saving} aria-label={`Remove blocked period ${index + 1}`} onClick={() => update('blockedPeriods', form.blockedPeriods.filter((_, i) => i !== index))}>Remove</ActionButton>
        </div>)}
      </section>

      <div className="advisor-availability-actions"><ActionButton className="primary advisor-availability-save" disabled={saving} loading={saving}>Save availability</ActionButton></div>
    </form>}
  </section>;
}
