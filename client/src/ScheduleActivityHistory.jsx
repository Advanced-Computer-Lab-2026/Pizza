import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api, saveFile } from './api';
import { scheduleActivityCsv } from './scheduleActivityExport';
import { filterScheduleActivity } from './scheduleActivityFilters';

const emptyFilters = { search: '', action: '', from: '', through: '' };

export default function ScheduleActivityHistory({ studentId, showFilters = true }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const invalidRange = showFilters && filters.from && filters.through && filters.from > filters.through;
  const visibleEntries = entries && filterScheduleActivity(entries, showFilters ? filters : emptyFilters);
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
    {showFilters && Boolean(entries?.length) && <div role="group" aria-label="Filter schedule activity" className="advising-filters">
      <label>Search history<input type="search" placeholder="Student ID, staff name or GUC email"
        value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })}/></label>
      <label>Action type<select value={filters.action} onChange={e => setFilters({ ...filters, action: e.target.value })}>
        <option value="">All actions</option><option>Processed</option><option>Reopened</option>
      </select></label>
      <label>From date<input type="date" value={filters.from} max={filters.through || undefined}
        onChange={e => setFilters({ ...filters, from: e.target.value })}/></label>
      <label>Through date<input type="date" value={filters.through} min={filters.from || undefined}
        onChange={e => setFilters({ ...filters, through: e.target.value })}/></label>
      <button type="button" className="secondary" disabled={!Object.values(filters).some(Boolean)}
        onClick={() => setFilters(emptyFilters)}>Clear filters</button>
    </div>}
    {!error && !invalidRange && Boolean(visibleEntries?.length) &&
      <button type="button" className="secondary" onClick={() => saveFile({
        blob: scheduleActivityCsv(visibleEntries),
        filename: studentId ? 'schedule-activity-' + visibleEntries[0].studentIdSnapshot + '.csv' : 'schedule-activity-history.csv'
      })}>Export displayed history (CSV)</button>}
    {error ? <div role="alert">{error} <button type="button" className="secondary" onClick={() => {
      setError('');
      setAttempt(value => value + 1);
    }}>Try again</button></div>
      : !entries ? <LoadingIndicator label="Loading schedule activity" />
      : !entries.length ? <p>No processing or reopening actions recorded yet.</p>
      : invalidRange ? <p role="alert">Choose a through date on or after the from date.</p>
      : !visibleEntries.length ? <p role="status">No schedule activity matches these filters.</p>
      : <div className="table-container" tabIndex={0} role="region" aria-label="Schedule activity, newest first">
        <table className="management-table" aria-label="Schedule activity, newest first">
          <thead><tr>{['Date and time', 'Student ID', 'Action', 'Version', 'Staff member', 'Role', 'Reopening reason'].map(label =>
            <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{visibleEntries.map(entry => <tr key={entry._id}>
            <td><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></td>
            <td>{entry.studentIdSnapshot}</td><td>{entry.action}</td><td>{entry.version}</td>
            <td>{entry.actorNameSnapshot}<br/>{entry.actorEmailSnapshot}</td><td>{entry.actorRoleSnapshot}</td>
            <td>{entry.action === 'Reopened' ? entry.reopenReason : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>;
}
