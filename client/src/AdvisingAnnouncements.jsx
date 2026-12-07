import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisingAnnouncements.css';

const initialCriteria = { incompleteSchedule: false, pendingPayment: false, match: 'any' };
const timeLabel = value => value ? new Date(value).toLocaleString() : '—';

export default function AdvisingAnnouncements({ socket }) {
  const [criteria, setCriteria] = useState(initialCriteria);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({ title: '', body: '', scheduledAt: '' });

  const loadAnnouncements = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    try {
      const data = await api('/advising-announcements', { readOnly: true });
      setAnnouncements(data.announcements || []);
      setError('');
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { Promise.resolve().then(() => loadAnnouncements()); }, [loadAnnouncements]);
  useEffect(() => {
    const timer = window.setInterval(() => loadAnnouncements(true), 15000);
    const refresh = () => loadAnnouncements(true);
    socket?.on('announcement:updated', refresh);
    return () => { window.clearInterval(timer); socket?.off('announcement:updated', refresh); };
  }, [socket, loadAnnouncements]);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(criteria).map(([key, value]) => [key, String(value)])) });
    Promise.resolve().then(() => {
      if (active) setPreviewLoading(true);
      return api(`/advising-announcements/audience-preview?${query}`, { readOnly: true });
    })
      .then(data => { if (active) { setPreview(data); setError(''); } })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; };
  }, [criteria]);

  const setCondition = (key, value) => setCriteria(current => ({ ...current, [key]: value }));
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const data = await api('/advising-announcements', { method: 'POST', body: {
        title: form.title, body: form.body, criteria,
        ...(form.scheduledAt ? { scheduledAt: new Date(form.scheduledAt).toISOString() } : {})
      } });
      setNotice(data.message || 'Announcement created.'); setForm({ title: '', body: '', scheduledAt: '' });
      await loadAnnouncements(true);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  async function cancel(item) {
    setCancelling(item.id); setError(''); setNotice('');
    try { const data = await api(`/advising-announcements/${item.id}/cancel`, { method: 'POST' });
      setNotice(data.message || 'Announcement cancelled.'); await loadAnnouncements(true);
    } catch (err) { setError(err.message); }
    finally { setCancelling(''); }
  }

  return <div className="announcement-page">
    <header className="announcement-heading"><div><h2>Targeted announcements</h2><p>Send a message to eligible advising students assigned to you, now or at a scheduled time.</p></div></header>
    {error && <p className="announcement-alert" role="alert">{error}</p>}
    {notice && <p className="announcement-notice" role="status">{notice}</p>}
    <section className="announcement-panel" aria-labelledby="announcement-create-title">
      <h3 id="announcement-create-title">Create announcement</h3>
      <form className="announcement-form" onSubmit={submit}>
        <label className="announcement-field">Title<input required maxLength={120} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /></label>
        <label className="announcement-field">Message<textarea required maxLength={4000} rows={5} value={form.body} onChange={event => setForm({ ...form, body: event.target.value })} /><small>Title and message together may contain up to 4,000 characters.</small></label>
        <fieldset className="announcement-audience"><legend>Eligible audience conditions</legend>
          <label><input type="checkbox" checked={criteria.incompleteSchedule} onChange={event => setCondition('incompleteSchedule', event.target.checked)} /> Students without a processed schedule for the current term</label>
          <label><input type="checkbox" checked={criteria.pendingPayment} onChange={event => setCondition('pendingPayment', event.target.checked)} /> Students with an outstanding extra-hours payment</label>
          {(criteria.incompleteSchedule && criteria.pendingPayment) && <div className="announcement-match"><span>Match conditions</span><label><input type="radio" name="announcement-match" checked={criteria.match === 'any'} onChange={() => setCondition('match', 'any')} /> Any selected condition</label><label><input type="radio" name="announcement-match" checked={criteria.match === 'all'} onChange={() => setCondition('match', 'all')} /> All selected conditions</label></div>}
          <p className="announcement-muted">With no conditions selected, the audience is all active advising students currently assigned to you. Recipient identities are not shown here.</p>
          <p className="announcement-preview" aria-live="polite">{previewLoading ? 'Checking eligible audience…' : preview ? `${preview.eligibleCount} eligible student${preview.eligibleCount === 1 ? '' : 's'}${preview.term?.termCode ? ` · ${preview.term.termCode}` : ''}` : 'Audience count unavailable.'}</p>
        </fieldset>
        <label className="announcement-field">Schedule delivery (optional)<input type="datetime-local" value={form.scheduledAt} onChange={event => setForm({ ...form, scheduledAt: event.target.value })} /><small>Leave blank to queue the announcement for delivery now.</small></label>
        <div className="announcement-actions"><ActionButton type="submit" disabled={saving || previewLoading || !preview?.eligibleCount}>{saving ? 'Creating…' : form.scheduledAt ? 'Schedule announcement' : 'Send announcement'}</ActionButton></div>
      </form>
    </section>
    <section className="announcement-panel" aria-labelledby="announcement-history-title">
      <div className="announcement-list-heading"><h3 id="announcement-history-title">Your announcements</h3><button type="button" className="announcement-refresh" onClick={() => loadAnnouncements()}>Refresh</button></div>
      {loading ? <LoadingIndicator label="Loading announcements" /> : announcements.length === 0 ? <div className="announcement-empty"><strong>No announcements yet</strong><p>Created announcements and delivery totals will appear here.</p></div> : <ul className="announcement-list">{announcements.map(item => <li key={item.id}>
        <div className="announcement-item-head"><div><h4>{item.title}</h4><p>{item.criteria?.incompleteSchedule || item.criteria?.pendingPayment ? 'Targeted audience' : 'All assigned advising students'} · {item.recipientCount} recipients</p></div><span className={`announcement-status status-${item.status.toLowerCase()}`}>{item.status}</span></div>
        <p className="announcement-item-body">{item.body}</p><dl><div><dt>Delivery</dt><dd>{timeLabel(item.scheduledAt)}</dd></div><div><dt>Recipients</dt><dd>{item.recipientCount}</dd></div><div><dt>Delivered</dt><dd>{item.deliveredCount}</dd></div><div><dt>Read</dt><dd>{item.readCount}</dd></div><div><dt>Unread</dt><dd>{item.unreadCount}</dd></div><div><dt>Skipped</dt><dd>{item.skippedCount}</dd></div><div><dt>Pending</dt><dd>{item.pendingCount}</dd></div><div><dt>Failed</dt><dd>{item.failedCount}</dd></div></dl>
        {item.status === 'Scheduled' && <button type="button" className="announcement-cancel" disabled={cancelling === item.id} onClick={() => cancel(item)}>{cancelling === item.id ? 'Cancelling…' : 'Cancel scheduled announcement'}</button>}
      </li>)}</ul>}
    </section>
  </div>;
}
