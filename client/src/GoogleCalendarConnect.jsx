
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';

export default function GoogleCalendarConnect() {
  const [connected, setConnected] = useState(false);
  const [accountEmail, setAccountEmail] = useState('');
  const [calendarUrl, setCalendarUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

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
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const data = await api('/calendar/google/connect', {
        method: 'POST'
      });

      if (!data.url) {
        throw new Error('Google authorization URL was not returned.');
      }

      window.location.assign(data.url);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function syncGoogle() {
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const data = await api('/calendar/google/sync', {
        method: 'POST'
      });

      setSuccess(data.message || 'Google Calendar synchronized successfully.');
      setAccountEmail(data.accountEmail || '');
      setCalendarUrl(data.calendarUrl || '');
    } catch (err) {
      setError(err.message || 'Calendar synchronization failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="google-calendar-connect">
      <div>
        <h3>Google Calendar</h3>

        <p>
          {loading
            ? 'Checking connection…'
            : connected
              ? accountEmail ? `Connected to ${accountEmail}.` : 'Your Google account is connected. Sync to show its address.'
              : 'Connect Google Calendar to synchronize your university schedule.'}
        </p>
        {connected && <p className="muted">Sync uses this saved connection. To use another Google account, choose Change Google account.</p>}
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
          {busy ? 'Synchronizing…' : 'Sync Google Calendar'}
        </ActionButton>
      )}
    </section>
  );
}
