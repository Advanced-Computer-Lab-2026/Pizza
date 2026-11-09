import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import WeeklyCalendar from './WeeklyCalendar';
import './OpenSwapRequests.css';

export default function OpenSwapRequests({ onError }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => { setLoading(true); setRevision(value => value + 1); }, []);

  useEffect(() => {
    let active = true;
    api('/schedules/me/open-swap-requests').then(result => {
      if (!active) return;
      setData(result);
      setError('');
      setSelectedId(previous => result.requests?.some(item => item.id === previous) ? previous : '');
    }).catch(err => {
      if (!active) return;
      setError(err.message);
      setData(null);
      if (err.status === 401) onError?.(err);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, onError]);

  const requests = data?.requests || [];
  const selected = requests.find(item => item.id === selectedId);
  return <section className="open-swap-requests" aria-label="Eligible open whole-schedule swap requests">
    <div className="open-swap-heading">
      <div><h2>Open whole-schedule swap requests</h2>
        <p className="muted">Only requests you are eligible to complete are shown. Requesters remain anonymous.</p></div>
      <button type="button" onClick={refresh} disabled={loading}>Refresh requests</button>
    </div>
    {loading && <p role="status">Checking open swap requests…</p>}
    {!loading && error && <div role="alert" className="alert error">{error} <button type="button" onClick={refresh}>Try again</button></div>}
    {!loading && !error && requests.length === 0 && <p role="status">{data?.message || 'No eligible open swap requests are available.'}</p>}
    {!loading && !error && requests.length > 0 && <>
      <p role="status">{requests.length} eligible open {requests.length === 1 ? 'request' : 'requests'} found</p>
      <label htmlFor="open-swap-choice">Choose a request to preview</label>
      <select id="open-swap-choice" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Select a request</option>
        {requests.map((item, index) => <option key={item.id} value={item.id}>Request {index + 1} — Group {item.currentGroup}</option>)}
      </select>
      {selected && <div className="open-swap-preview" key={selected.id}>
        <h3>Anonymous request · Current group {selected.currentGroup}</h3>
        <p><strong>Desired group options:</strong> {selected.desiredGroups.map(group => `Group ${group}`).join(', ')}</p>
        <p><strong>Registered subjects:</strong> {selected.courseCodes.join(', ')}</p>
        <p className="muted">Complete current weekly schedule · Days off: {selected.schedule.daysOff.length ? selected.schedule.daysOff.join(', ') : 'None'}</p>
        <WeeklyCalendar schedule={selected.schedule} />
        <p className="muted">View only — completing a swap is not part of Requirement 36.</p>
      </div>}
    </>}
  </section>;
}
