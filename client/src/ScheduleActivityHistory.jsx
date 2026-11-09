import { useEffect, useState } from 'react';
import { api } from './api';

export default function ScheduleActivityHistory({ studentId }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const path = studentId ? '/schedules/students/' + studentId + '/activity-history' : '/schedules/activity-history';
    api(path).then(data => {
      if (active) setEntries(data.entries);
    }).catch(err => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [studentId, attempt]);

  return <section className="profile-card" aria-label="Schedule activity history">
    {studentId && <h3>Schedule activity history</h3>}
    {error ? <div role="alert">{error} <button type="button" className="secondary" onClick={() => {
      setError('');
      setAttempt(value => value + 1);
    }}>Try again</button></div>
      : !entries ? <p role="status">Loading schedule activity…</p>
      : !entries.length ? <p>No processing or reopening actions recorded yet.</p>
      : <div className="table-container" tabIndex={0} role="region" aria-label="Schedule activity, newest first">
        <table className="management-table" aria-label="Schedule activity, newest first">
          <thead><tr>{['Date and time', 'Student ID', 'Action', 'Version', 'Staff member', 'Role', 'Reopening reason'].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{entries.map(entry => <tr key={entry._id}>
            <td><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></td>
            <td>{entry.studentIdSnapshot}</td><td>{entry.action}</td><td>{entry.version}</td>
            <td>{entry.actorNameSnapshot}<br/>{entry.actorEmailSnapshot}</td><td>{entry.actorRoleSnapshot}</td>
            <td>{entry.action === 'Reopened' ? entry.reopenReason : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}
