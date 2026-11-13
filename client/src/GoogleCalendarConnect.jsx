
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';

export default function GoogleCalendarConnect() {
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;

    api('/calendar/google/status')
      .then(data => {
        if (active) setConnected(data.connected);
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
              ? 'Your Google account is connected.'
              : 'Connect Google Calendar to synchronize your university schedule.'}
        </p>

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

      {!loading && !connected && (
        <ActionButton
          type="button"
          className="primary"
          disabled={busy}
          onClick={connectGoogle}
        >
          {busy ? 'Connecting…' : 'Connect Google Calendar'}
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
