import { useEffect, useState } from 'react';
import { api } from './api';
import WeeklyCalendar from './WeeklyCalendar';

export default function SwapDestinations({ onError }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState('');

  useEffect(() => {
    let active = true;
    api('/schedules/me/swap-destinations').then(data => {
      if (active) setResult(data);
    }).catch(err => {
      if (!active) return;
      setError(err.message);
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [onError]);

  const group = result?.groups.find(item => item.id === selectedId);
  return <section className="registered-courses" aria-label="Whole-schedule swap destinations">
    <h2>Whole-schedule swap destinations</h2>
    <p className="muted">Browse other published groups in your term with exactly the same subjects as your registered courses.</p>
    {!result && !error && <p role="status">Loading destination groups…</p>}
    {error && <p className="alert error" role="alert">{error}</p>}
    {result && !result.groups.length && <p role="status">{result.message}</p>}
    {result?.groups.length > 0 && <label>
      Destination study group
      <select value={selectedId} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Select a group to view its complete schedule</option>
        {result.groups.map(item => <option key={item.id} value={item.id}>
          Group {item.groupNumber} — {item.major}, semester {item.semester}
        </option>)}
      </select>
    </label>}
    {group && <>
      <h3>Study group {group.groupNumber}</h3>
      <p>Subjects: {group.courseCodes.join(', ')}</p>
      <p className="muted">Days off: {group.daysOff.length ? group.daysOff.join(', ') : 'None'}. Times are campus local time.</p>
      <WeeklyCalendar schedule={group} />
    </>}
  </section>;
}
