import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api, saveFile } from './api';
import { scheduleActivityCsv } from './scheduleActivityExport';
import { filterScheduleActivity } from './scheduleActivityFilters';
import ActionButton from './ui/ActionButton';
import RecordsFilters from './RecordsFilters';

const emptyFilters = { search: '', action: '', from: '', through: '' };

export default function ScheduleActivityHistory({ studentId, showFilters = true, themed = false }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState(emptyFilters);
  const { search, ...otherFilters } = filters;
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

  const setFilter = (key, value) => setFilters(current => ({ ...current, [key]: value }));
  const reset = () => setFilters(emptyFilters);
  const filterFields = <>
    <label>Action type<select value={filters.action} onChange={event => setFilter('action', event.target.value)}>
      <option value="">All actions</option><option>Processed</option><option>Reopened</option>
    </select></label>
    <label>From date<input type="date" value={filters.from} max={filters.through || undefined}
      onChange={event => setFilter('from', event.target.value)} /></label>
    <label>Through date<input type="date" value={filters.through} min={filters.from || undefined}
      onChange={event => setFilter('through', event.target.value)} /></label>
  </>;
  const exportAction = !error && !invalidRange && Boolean(visibleEntries?.length) &&
    <ActionButton type="button" className="secondary" icon={themed ? 'download' : undefined} onClick={() => saveFile({
      blob: scheduleActivityCsv(visibleEntries),
      filename: studentId ? 'schedule-activity-' + visibleEntries[0].studentIdSnapshot + '.csv' : 'schedule-activity-history.csv'
    })}>Export displayed history (CSV)</ActionButton>;

  const results = error ? <div className={themed ? 'alert error records-error' : undefined} role="alert">{error}
    <ActionButton type="button" className="secondary" onClick={() => {
      setError('');
      setAttempt(value => value + 1);
    }}>Try again</ActionButton></div>
      : !entries ? <LoadingIndicator label="Loading schedule activity" />
      : !entries.length ? <p className={themed ? 'empty' : undefined}>No processing or reopening actions recorded yet.</p>
      : invalidRange ? <p className={themed ? 'alert error' : undefined} role="alert">Choose a through date on or after the from date.</p>
      : !visibleEntries.length ? <p className={themed ? 'empty' : undefined} role="status">No schedule activity matches these filters.</p>
      : <>
        {themed && <p className="records-scroll-hint">Scroll for more columns</p>}
        <div className={themed ? 'records-table-scroll' : 'table-container'} tabIndex={0} role="region" aria-label="Schedule activity, newest first">
          <table className="management-table" aria-label="Schedule activity, newest first">
            <thead><tr>{['Date and time', 'Student ID', 'Action', 'Version', 'Staff member', 'Role', 'Reopening reason'].map(label =>
              <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{visibleEntries.map(entry => <tr key={entry._id}>
              <td><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></td>
              <td className="records-student-id">{entry.studentIdSnapshot}</td>
              <td>{themed ? <span className="records-status" data-status={entry.action}>{entry.action}</span> : entry.action}</td>
              <td>{entry.version}</td>
              <td>{entry.actorNameSnapshot}{themed ? <span className="records-email">{entry.actorEmailSnapshot}</span> : <><br />{entry.actorEmailSnapshot}</>}</td>
              <td>{entry.actorRoleSnapshot}</td>
              <td className="records-note">{entry.action === 'Reopened' ? entry.reopenReason : '—'}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>;

  return <section className={themed ? 'records-page' : 'profile-card'} aria-label="Schedule activity history">
    {studentId && <h3>Schedule activity history</h3>}
    {showFilters && (themed
      ? <RecordsFilters compact searchLabel="Search history" placeholder="ID, staff name, or email" search={search}
        onSearchChange={value => setFilter('search', value)} filterCount={Object.values(otherFilters).filter(Boolean).length} onClear={reset}>
        {filterFields}
      </RecordsFilters>
      : Boolean(entries?.length) && <div role="group" aria-label="Filter schedule activity" className="advising-filters">
        <label>Search history<input type="search" placeholder="Student ID, staff name or GUC email"
          value={search} onChange={event => setFilter('search', event.target.value)} /></label>
        {filterFields}
        <ActionButton type="button" className="secondary" disabled={!Object.values(filters).some(Boolean)} onClick={reset}>Clear filters</ActionButton>
      </div>)}
    {themed ? <section className="records-results" aria-label="Activity results" aria-busy={!entries && !error}>
      <div className="records-results-heading">
        <h2>Results</h2>
        {entries && !invalidRange && <span className="results-count-badge" role="status">{visibleEntries.length} of {entries.length} events</span>}
        {exportAction}
      </div>
      {results}
    </section> : <>{exportAction}{results}</>}
  </section>;
}
