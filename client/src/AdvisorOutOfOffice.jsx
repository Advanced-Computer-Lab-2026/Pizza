import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisorOutOfOffice.css';

function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function AdvisorOutOfOffice() {
  const [config, setConfig] = useState(null);
  const [form, setForm] = useState({ startAt: '', endAt: '', autoReply: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/advisor-out-of-office', { readOnly: true });
      const value = data.config;
      setConfig(value);
      if (value) setForm({ startAt: localDateTime(value.startAt), endAt: localDateTime(value.endAt), autoReply: value.autoReply });
      setError('');
    } catch (err) { setError(err.message || 'Out-of-office settings could not be loaded.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { Promise.resolve().then(load); }, [load]);

  async function save(event) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const data = await api('/advisor-out-of-office', { method: 'PUT', body: {
        startAt: new Date(form.startAt).toISOString(),
        endAt: new Date(form.endAt).toISOString(),
        autoReply: form.autoReply
      } });
      setConfig(data.config); setNotice(data.message || 'Out-of-office settings saved.');
    } catch (err) { setError(err.message || 'Out-of-office settings could not be saved.'); }
    finally { setSaving(false); }
  }

  async function toggleEnabled() {
    if (!config) return;
    setToggling(true); setError(''); setNotice('');
    try {
      const data = await api('/advisor-out-of-office/enabled', { method: 'PATCH', body: { enabled: !config.enabled } });
      setConfig(data.config); setNotice(data.message || 'Out-of-office status updated.');
    } catch (err) { setError(err.message || 'Out-of-office status could not be updated.'); }
    finally { setToggling(false); }
  }

  return <main className="ooo-page">
    <header className="ooo-heading">
      <div><h2>Out of office</h2><p>Schedule an automatic response while keeping incoming student messages in your inbox.</p></div>
      {config && <span className={`ooo-status ooo-status-${config.status.toLowerCase()}`}>{config.status}</span>}
    </header>
    <section className="ooo-panel" aria-labelledby="ooo-settings-title">
      <h3 id="ooo-settings-title">Automatic response period</h3>
      {loading ? <LoadingIndicator label="Loading out-of-office settings" /> : <form className="ooo-form" onSubmit={save}>
        <label className="ooo-field">Start date and time
          <input type="datetime-local" required value={form.startAt} onChange={event => setForm(current => ({ ...current, startAt: event.target.value }))} />
        </label>
        <label className="ooo-field">End date and time
          <input type="datetime-local" required value={form.endAt} onChange={event => setForm(current => ({ ...current, endAt: event.target.value }))} />
        </label>
        <p className="ooo-help">Times use your browser’s local time zone. The server stores scheduled times in UTC.</p>
        <label className="ooo-field">Automatic response
          <textarea required rows="5" maxLength="4000" value={form.autoReply} onChange={event => setForm(current => ({ ...current, autoReply: event.target.value }))}
            placeholder="Let students know when you will be available again." />
          <small>{form.autoReply.length}/4000 characters</small>
        </label>
        {error && <p className="ooo-alert" role="alert">{error}</p>}
        {notice && <p className="ooo-notice" role="status">{notice}</p>}
        <div className="ooo-actions">
          {config && <ActionButton type="button" className="secondary" onClick={toggleEnabled} loading={toggling} disabled={toggling || saving}>
            {config.enabled ? 'Disable period' : 'Enable period'}
          </ActionButton>}
          <ActionButton type="submit" loading={saving} disabled={loading || saving || toggling}>{config ? 'Save changes' : 'Save period'}</ActionButton>
        </div>
      </form>}
    </section>
    <section className="ooo-note" aria-label="Automatic response details">
      <strong>How automatic responses work</strong>
      <p>Students’ messages stay in the conversation. Each student conversation receives at most one automatic response during this scheduled period. Replies are labeled in the chat and never trigger another automatic response.</p>
    </section>
  </main>;
}
