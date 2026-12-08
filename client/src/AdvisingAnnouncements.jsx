import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import CommunicationHeader from './CommunicationHeader';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisingAnnouncements.css';

const initialCriteria = { incompleteSchedule: false, pendingPayment: false, match: 'any' };
const initialForm = { title: '', body: '', delivery: 'now', scheduledAt: '' };
const maxMessageLength = 4000;
const timeLabel = value => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const audienceFilters = [
  { key: 'incompleteSchedule', icon: 'calendar', title: 'Incomplete schedules', description: 'Students without a processed schedule for the current term' },
  { key: 'pendingPayment', icon: 'wallet', title: 'Pending payments', description: 'Students with an outstanding extra-hours payment' }
];
const deliveryOptions = [
  { value: 'now', icon: 'send', title: 'Send now' },
  { value: 'scheduled', icon: 'clock', title: 'Schedule for later' }
];
const receiptStates = [
  ['read', 'Read', 'readCount'], ['unread', 'Unread', 'unreadCount'], ['pending', 'Pending', 'pendingCount'],
  ['skipped', 'Skipped', 'skippedCount'], ['failed', 'Failed', 'failedCount']
];

function AnnouncementCard({ item, cancelling, onCancel }) {
  const scheduled = item.status === 'Scheduled';
  const targeted = item.criteria?.incompleteSchedule || item.criteria?.pendingPayment;
  const status = item.status === 'CompletedWithFailures' ? 'Completed with failures' : item.status;
  return <li>
    <article className="announcement-card" data-status={item.status}>
      <header className="announcement-item-head">
        <div>
          <h3>{item.title}</h3>
          <p>{targeted ? 'Targeted audience' : 'All assigned advising students'}</p>
        </div>
        <span className="announcement-status">{status}</span>
      </header>
      <p className="announcement-item-body">{item.body}</p>
      <p className="announcement-delivery-date"><Icon name={scheduled ? 'calendar' : 'clock'} size={15} />
        <span>{scheduled ? 'Scheduled for' : 'Delivery time'} <time dateTime={item.scheduledAt}>{timeLabel(item.scheduledAt)}</time></span>
      </p>
      <div className="announcement-delivery-progress">
        <p><strong>{item.deliveredCount} of {item.recipientCount}</strong> delivered</p>
        {item.recipientCount > 0 && <div className="announcement-progress-bar" aria-hidden="true">
          {receiptStates.map(([tone, , key]) => item[key] > 0 &&
            <span key={key} data-receipt={tone} style={{ width: `${item[key] / item.recipientCount * 100}%` }} />)}
        </div>}
        <dl className="announcement-receipts">
          {receiptStates.map(([tone, label, key]) => <div data-receipt={tone} key={key}>
            <dt>{label}</dt><dd>{item[key]}</dd>
          </div>)}
        </dl>
      </div>
      {scheduled && <ActionButton type="button" className="secondary danger announcement-cancel" icon="close" loading={cancelling}
        disabled={cancelling} onClick={() => onCancel(item)}>Cancel scheduled announcement</ActionButton>}
    </article>
  </li>;
}

export default function AdvisingAnnouncements({ socket }) {
  const [criteria, setCriteria] = useState(initialCriteria);
  const [previewResult, setPreviewResult] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(initialForm);
  const audienceQuery = new URLSearchParams(criteria).toString();
  const currentPreview = previewResult?.query === audienceQuery ? previewResult : null;
  const preview = currentPreview?.data;
  const targeted = criteria.incompleteSchedule || criteria.pendingPayment;
  const scheduled = form.delivery === 'scheduled';
  const titleLength = form.title.trim().length;
  const bodyLength = form.body.trim().length;
  const messageLength = titleLength + bodyLength + (titleLength || bodyLength ? 2 : 0);
  const canSend = !saving && preview?.eligibleCount > 0 && titleLength > 0 && bodyLength > 0 &&
    messageLength <= maxMessageLength && (!scheduled || Boolean(form.scheduledAt));

  const loadAnnouncements = useCallback(async (background = false) => {
    if (!background) setLoading(true);
    try {
      const data = await api('/advising-announcements', { readOnly: true });
      setAnnouncements(data.announcements || []);
      setHistoryError('');
    } catch (err) { setHistoryError(err.message); }
    finally { if (!background) setLoading(false); }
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
    api(`/advising-announcements/audience-preview?${audienceQuery}`, { readOnly: true })
      .then(data => { if (active) setPreviewResult({ query: audienceQuery, data }); })
      .catch(err => { if (active) setPreviewResult({ query: audienceQuery, error: err.message }); });
    return () => { active = false; };
  }, [audienceQuery]);

  const setCondition = (key, value) => setCriteria(current => ({ ...current, [key]: value }));
  const updateForm = (key, value) => setForm(current => ({ ...current, [key]: value }));
  async function submit(event) {
    event.preventDefault();
    if (!canSend) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const data = await api('/advising-announcements', { method: 'POST', body: {
        title: form.title, body: form.body, criteria,
        ...(scheduled ? { scheduledAt: new Date(form.scheduledAt).toISOString() } : {})
      } });
      setNotice(data.message || 'Announcement created.'); setForm(initialForm);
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

  return <section className="announcement-page" aria-labelledby="announcements-title">
    <CommunicationHeader title="Targeted announcements" titleId="announcements-title" icon="bell"
      description="Send updates to your assigned advising students." />
    {error && <p className="announcement-alert" role="alert">{error}</p>}
    {notice && <p className="announcement-notice" role="status">{notice}</p>}
    <div className="announcement-layout">
      <section className="announcement-panel" aria-labelledby="announcement-create-title">
        <header className="announcement-panel-head">
          <span className="announcement-icon"><Icon name="edit" size={18} /></span>
          <h2 id="announcement-create-title">New announcement</h2>
        </header>
        <form className="announcement-form" onSubmit={submit}>
          <div className="announcement-fields">
            <label className="announcement-field">Title
              <input required maxLength={120} placeholder="e.g. Review your draft timetable" value={form.title} onChange={event => updateForm('title', event.target.value)} />
            </label>
            <label className="announcement-field">Message
              <textarea required maxLength={maxMessageLength} rows={4} value={form.body} placeholder="Write your update…"
                aria-describedby="announcement-length" onChange={event => updateForm('body', event.target.value)} />
            </label>
            <p className="announcement-counter" id="announcement-length" data-over-limit={messageLength > maxMessageLength}>
              <span>{messageLength > maxMessageLength ? 'Shorten the title or message.' : 'Combined character limit'}</span>
              <strong>{messageLength.toLocaleString()} / {maxMessageLength.toLocaleString()}</strong>
            </p>
          </div>
          <fieldset className="announcement-audience">
            <legend>Audience</legend>
            <div className="announcement-options">
              {audienceFilters.map(({ key, icon, title, description }) => <label className="announcement-choice" key={key} data-choice={key}>
                <span className="announcement-choice-icon"><Icon name={icon} size={17} /></span>
                <span><strong>{title}</strong><small>{description}</small></span>
                <input type="checkbox" checked={criteria[key]} onChange={event => setCondition(key, event.target.checked)} />
              </label>)}
            </div>
            {criteria.incompleteSchedule && criteria.pendingPayment && <fieldset className="announcement-match">
              <legend>Match conditions</legend>
              {[['any', 'Any selected condition'], ['all', 'All selected conditions']].map(([value, label]) => <label key={value}>
                <input type="radio" name="announcement-match" checked={criteria.match === value} onChange={() => setCondition('match', value)} />
                {label}
              </label>)}
            </fieldset>}
            <div className="announcement-preview" data-error={Boolean(currentPreview?.error)} aria-live="polite">
              <span className="announcement-choice-icon"><Icon name="people" size={18} /></span>
              <p>{preview ? <><strong>{preview.eligibleCount} eligible student{preview.eligibleCount === 1 ? '' : 's'}</strong>
                <small>{targeted ? preview.term?.termCode : 'All active advising students assigned to you'}</small></>
                : <strong>{currentPreview?.error || 'Checking eligible audience…'}</strong>}</p>
            </div>
          </fieldset>
          <fieldset className="announcement-timing">
            <legend>Delivery</legend>
            <div className="announcement-options">
              {deliveryOptions.map(({ value, icon, title }) => <label className="announcement-choice" data-choice={value} key={value}>
                <input type="radio" name="announcement-delivery" checked={form.delivery === value} onChange={() => updateForm('delivery', value)} />
                <span className="announcement-choice-icon"><Icon name={icon} size={17} /></span><strong>{title}</strong>
              </label>)}
            </div>
            {scheduled && <label className="announcement-field announcement-date-field">Delivery date and time
              <input type="datetime-local" required value={form.scheduledAt} onChange={event => updateForm('scheduledAt', event.target.value)} />
              <small>Uses your browser’s time zone.</small>
            </label>}
          </fieldset>
          <div className="announcement-actions">
            <ActionButton type="submit" className="primary" icon={scheduled ? 'calendar' : 'send'} loading={saving} disabled={!canSend}>
              {scheduled ? 'Schedule announcement' : 'Send announcement'}
            </ActionButton>
          </div>
        </form>
      </section>
      <section className="announcement-panel announcement-history" aria-labelledby="announcement-history-title">
        <header className="announcement-panel-head">
          <span className="announcement-icon"><Icon name="inbox" size={18} /></span>
          <h2 id="announcement-history-title">Your announcements</h2>
          <ActionButton type="button" className="secondary announcement-refresh" icon="refresh" disabled={loading} onClick={() => loadAnnouncements()}>Refresh</ActionButton>
        </header>
        <div className="announcement-history-content" aria-busy={loading}>
          {historyError && <p className="announcement-alert" role="alert">{historyError}</p>}
          {announcements.length > 0 ? <ul className="announcement-list" role="list">{announcements.map(item =>
            <AnnouncementCard key={item.id} item={item} cancelling={cancelling === item.id} onCancel={cancel} />
          )}</ul> : loading ? <LoadingIndicator label="Loading announcements" /> : !historyError &&
            <div className="announcement-empty"><Icon name="inbox" size={24} /><strong>No announcements yet</strong><p>Sent and scheduled announcements will appear here.</p></div>}
        </div>
      </section>
    </div>
  </section>;
}
