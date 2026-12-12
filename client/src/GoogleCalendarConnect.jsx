
import { useEffect, useId, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

export default function GoogleCalendarConnect({ compact = false, appointments = false }) {
  const headingId = useId();
  const [connected, setConnected] = useState(false);
  const [accountEmail, setAccountEmail] = useState('');
  const [calendarUrl, setCalendarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const busy = Boolean(pendingAction);

  useEffect(() => {
    let active = true;

    api('/calendar/google/status')
      .then(data => {
        if (active) {
          setConnected(data.connected);
          setAccountEmail(data.accountEmail || '');
          setCalendarUrl(data.calendarUrl || '');
        }
      })
      .catch(err => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function connectGoogle() {
    setPendingAction('connect');
    setError('');
    setSuccess('');

    try {
      const data = await api('/calendar/google/connect', {
        method: 'POST', notify: !compact
      });

      if (!data.url) {
        throw new Error('Google authorization URL was not returned.');
      }

      window.location.assign(data.url);
    } catch (err) {
      setError(err.message);
      setPendingAction('');
    }
  }

  async function syncGoogle() {
    setPendingAction('sync');
    setError('');
    setSuccess('');

    try {
      const data = await api(appointments ? '/appointments/calendar-sync' : '/calendar/google/sync', {
        method: 'POST', notify: !compact
      });

      setSuccess(appointments ? data.message : compact ? 'Schedule synced.' : data.message || 'Google Calendar synchronized successfully.');
      if (data.accountEmail) setAccountEmail(data.accountEmail);
      if (data.calendarUrl) setCalendarUrl(data.calendarUrl);
    } catch (err) {
      setError(err.message || 'Calendar synchronization failed.');
    } finally {
      setPendingAction('');
    }
  }

  if (compact) return <section className="google-calendar-connect google-calendar-card" aria-labelledby={headingId}>
    <div className="google-calendar-identity">
      <span className="google-calendar-icon"><Icon name="calendar" size={21} /></span>
      <div>
        <h3 id={headingId}>Google Calendar</h3>
        {loading ? <LoadingIndicator label="Checking Google Calendar connection" variant="inline" /> :
          (connected || !error) && <p className="google-calendar-status" role="status">{connected ? accountEmail || 'Connected' : 'Not connected'}</p>}
      </div>
    </div>
    {!loading && <div className="google-calendar-actions">
      {connected && <ActionButton type="button" className="primary" icon="refresh"
        disabled={busy} aria-busy={pendingAction === 'sync'} onClick={syncGoogle}>
        {pendingAction === 'sync' ? 'Syncing…' : 'Sync now'}
      </ActionButton>}
      <ActionButton type="button" className={connected ? 'secondary' : 'primary'} icon={connected ? 'user' : 'external'}
        aria-label={!connected && !busy ? 'Connect Google Calendar' : undefined}
        disabled={busy} aria-busy={pendingAction === 'connect'} onClick={connectGoogle}>
        {pendingAction === 'connect' ? 'Opening Google…' : connected ? 'Change account' : 'Connect'}
      </ActionButton>
      {connected && calendarUrl && <a className="google-calendar-link" href={calendarUrl} target="_blank" rel="noreferrer">
        Open calendar <Icon name="external" size={14} />
      </a>}
    </div>}
    {error && <p className="google-calendar-feedback google-calendar-error" role="alert">{error}</p>}
    {success && <p className="google-calendar-feedback google-calendar-success" role="status"><Icon name="check" size={15} />{success}</p>}
  </section>;

  return (
    <section className="google-calendar-connect">
      <div>
        <h3>Google Calendar</h3>

        {loading ? <LoadingIndicator label="Checking Google Calendar connection" /> :
          <p>{connected
              ? accountEmail ? `Connected to ${accountEmail}.` : 'Your Google account is connected. Sync to show its address.'
              : appointments ? 'Connect Google Calendar to synchronize your confirmed consultations.' : 'Connect Google Calendar to synchronize your university schedule.'}</p>}
        {connected && <p className="muted">Sync uses this saved connection. To use another Google account, choose Change Google account.</p>}
        {appointments && <p className="muted">Confirmed appointments sync automatically. Cancellation and rescheduling update your calendar. If a sync fails, it will retry; your booking stays confirmed.</p>}
        <p className="muted">On Google's consent screen, select the Calendar access permission before continuing.</p>
        {connected && calendarUrl && <p><a href={calendarUrl} target="_blank" rel="noreferrer">Open connected Google Calendar</a></p>}

        {error && (
          <p className="alert error" role="alert">
            {error}
          </p>
        )}

        {success && (
          <p className="alert success" role="status">
            {success}
          </p>
        )}
      </div>

      {!loading && (
        <ActionButton
          type="button"
          className={connected ? 'secondary' : 'primary'}
          disabled={busy}
          onClick={connectGoogle}
        >
          {busy ? 'Please wait…' : connected ? 'Change Google account' : 'Connect Google Calendar'}
        </ActionButton>
      )}

      {!loading && connected && (
        <ActionButton
          type="button"
          className="primary"
          disabled={busy}
          onClick={syncGoogle}
        >
          {busy ? 'Synchronizing…' : appointments ? 'Sync appointments' : 'Sync Google Calendar'}
        </ActionButton>
      )}
    </section>
  );
}
