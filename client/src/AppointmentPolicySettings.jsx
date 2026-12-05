import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './AppointmentPolicySettings.css';

const emptyPolicy = () => ({ version: 0, bookingNotice: '', cancellationNotice: '', reminders: [] });
const minutesValue = value => value === '' ? NaN : Number(value);

export default function AppointmentPolicySettings() {
  const [form, setForm] = useState(emptyPolicy);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    api('/appointment-policies/current').then(({ policy }) => {
      if (!active) return;
      setForm(policy ? {
        version: policy.version,
        bookingNotice: String(policy.bookingNotice.minimumLeadTimeMinutes),
        cancellationNotice: String(policy.cancellationNotice.minimumLeadTimeMinutes),
        reminders: (policy.reminders || []).map(({ leadTimeMinutes }) => ({ leadTimeMinutes: String(leadTimeMinutes) }))
      } : emptyPolicy());
    }).catch(err => {
      if (active) {
        setError(err.message);
        setLoadFailed(true);
      }
    })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  function update(field, value) {
    setForm(current => ({ ...current, [field]: value }));
    setError(''); setNotice('');
  }

  function retryLoad() {
    setLoading(true);
    setLoadFailed(false);
    setError('');
    setLoadAttempt(attempt => attempt + 1);
  }

  async function save(event) {
    event.preventDefault();
    setError(''); setNotice('');
    const bookingNotice = minutesValue(form.bookingNotice);
    const cancellationNotice = minutesValue(form.cancellationNotice);
    const reminders = form.reminders.map(reminder => ({ leadTimeMinutes: minutesValue(reminder.leadTimeMinutes) }));
    if (![bookingNotice, cancellationNotice, ...reminders.map(item => item.leadTimeMinutes)]
      .every(value => Number.isSafeInteger(value) && value >= 0)) {
      setError('Enter a non-negative whole number of minutes for every policy value.');
      return;
    }

    setSaving(true);
    try {
      const result = await api('/appointment-policies/current', {
        method: 'PUT', body: { expectedVersion: form.version, bookingNotice: { minimumLeadTimeMinutes: bookingNotice },
          cancellationNotice: { minimumLeadTimeMinutes: cancellationNotice }, reminders }
      });
      const policy = result.policy;
      setForm({ version: policy.version, bookingNotice: String(policy.bookingNotice.minimumLeadTimeMinutes),
        cancellationNotice: String(policy.cancellationNotice.minimumLeadTimeMinutes),
        reminders: policy.reminders.map(({ leadTimeMinutes }) => ({ leadTimeMinutes: String(leadTimeMinutes) })) });
      setNotice(result.message || 'Appointment policy saved.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  if (loading) return <LoadingIndicator label="Loading appointment policy" />;

  if (loadFailed) return <section className="appointment-policy" aria-labelledby="appointment-policy-heading">
    <header><p className="eyebrow">Feature 3 settings</p><h1 id="appointment-policy-heading">Appointment policies</h1></header>
    <p className="alert error" role="alert">{error}</p>
    <div><ActionButton className="secondary" onClick={retryLoad}>Retry loading policy</ActionButton></div>
  </section>;

  return <section className="appointment-policy" aria-labelledby="appointment-policy-heading">
    <header><p className="eyebrow">Feature 3 settings</p><h1 id="appointment-policy-heading">Appointment policies</h1>
      <p>Configure the global notice periods and reminder lead times used by the appointment feature.</p></header>
    <p className="alert info">Values are in minutes before an appointment. This page stores policy configuration only; booking, cancellation, and reminder delivery are handled by their respective Feature 3 integrations.</p>
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {form.version === 0 && <p className="alert info">No global policy is configured yet. Enter the values approved by your team.</p>}
    <form onSubmit={save} className="appointment-policy-form">
      <section className="appointment-policy-card" aria-labelledby="notice-title">
        <h2 id="notice-title">Booking and cancellation notice</h2>
        <div className="appointment-policy-fields">
          <label>Minimum booking notice (minutes)
            <input type="number" min="0" step="1" required disabled={saving} value={form.bookingNotice}
              onChange={event => update('bookingNotice', event.target.value)} />
          </label>
          <label>Minimum cancellation notice (minutes)
            <input type="number" min="0" step="1" required disabled={saving} value={form.cancellationNotice}
              onChange={event => update('cancellationNotice', event.target.value)} />
          </label>
        </div>
      </section>
      <section className="appointment-policy-card" aria-labelledby="reminders-title">
        <div className="appointment-policy-heading"><h2 id="reminders-title">Reminder lead times</h2>
          <ActionButton type="button" className="secondary" disabled={saving}
            onClick={() => update('reminders', [...form.reminders, { leadTimeMinutes: '' }])}>Add reminder</ActionButton></div>
        {!form.reminders.length ? <p className="muted">No reminder lead times configured.</p> : form.reminders.map((reminder, index) =>
          <div className="appointment-policy-reminder" key={`reminder-${index}`}>
            <label>Reminder {index + 1} (minutes before appointment)
              <input type="number" min="0" step="1" required disabled={saving} value={reminder.leadTimeMinutes}
                onChange={event => update('reminders', form.reminders.map((item, i) => i === index ? { leadTimeMinutes: event.target.value } : item))} />
            </label>
            <ActionButton type="button" className="secondary" disabled={saving} aria-label={`Remove reminder ${index + 1}`}
              onClick={() => update('reminders', form.reminders.filter((_, i) => i !== index))}>Remove</ActionButton>
          </div>) }
      </section>
      <div className="appointment-policy-actions"><ActionButton className="primary" disabled={saving} loading={saving}>Save appointment policy</ActionButton></div>
    </form>
  </section>;
}
