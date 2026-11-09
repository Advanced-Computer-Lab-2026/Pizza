import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import WeeklyCalendar from './WeeklyCalendar';
import './SwapDestinations.css';

export default function SwapDestinations({ onError }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => { setRevision(value => value + 1); }, []);

  useEffect(() => {
    let active = true;
    api('/schedules/me/swap-destinations').then(data => {
      if (!active) return;
      setResult(data);
      setSelectedId(previous => data.groups?.some(group => group.id === previous) ? previous : '');
      setError('');
    }).catch(err => {
      if (!active) return;
      setResult(null);
      setError(err.message);
      if (err.status === 401) onError?.(err);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [onError, revision]);

  const groups = result?.groups || [];
  const group = groups.find(item => item.id === selectedId);
  return <section className="swap-destinations" aria-label="Whole-schedule swap destinations">
    <div className="swap-destinations-heading">
      <div><h2>Explore eligible swap groups</h2>
        <p className="muted">Compare complete weekly schedules for groups in your term with exactly your registered subjects.</p></div>
      <button type="button" className="swap-refresh" onClick={() => { setLoading(true); refresh(); }} disabled={loading}>Refresh groups</button>
    </div>
    {loading && <p role="status">Checking eligible destination groups…</p>}
    {!loading && error && <div role="alert" className="alert error">{error} <button type="button" onClick={() => { setLoading(true); refresh(); }}>Try again</button></div>}
    {!loading && !error && groups.length === 0 && <p role="status" className="swap-empty">{result?.message || 'No eligible destination groups are available right now.'}</p>}
    {!loading && !error && groups.length > 0 && <>
      <p className="swap-count" role="status">{groups.length} eligible {groups.length === 1 ? 'group' : 'groups'} found</p>
      <label htmlFor="swap-destination-group">Choose a destination group to preview</label>
      <select id="swap-destination-group" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Select a group</option>
        {groups.map(item => <option key={item.id} value={item.id}>Group {item.groupNumber} — {item.major}, semester {item.semester}</option>)}
      </select>
      {group ? <div className="swap-preview" key={group.id}>
        <h3>Group {group.groupNumber} · Complete weekly schedule</h3>
        <p><strong>Subjects:</strong> {group.courseCodes.join(', ')}</p>
        <p className="muted">Days off: {group.daysOff.length ? group.daysOff.join(', ') : 'None'} · Campus local time</p>
        <WeeklyCalendar schedule={group} />
        <p className="muted">Preview only — no swap request has been submitted.</p>
      </div> : <p className="muted">Select a group above to see all its lectures, tutorials, and labs.</p>}
    </>}
  </section>;
}
