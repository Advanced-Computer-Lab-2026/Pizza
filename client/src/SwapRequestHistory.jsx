import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import WeeklyCalendar from './WeeklyCalendar';
import {
  swapStatuses, swapStatusInfo, statusCounts, filterByStatus, groupLabel, groupList, termLabel,
  formatDateTime, requestSummary, relationLabel, groupRoleLabel
} from './swapRequestFormat';
import './SwapRequestHistory.css';

// REQ 38: the signed-in normal student's submitted or completed whole-schedule swap requests.
export default function SwapRequestHistory({ onError }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => { setLoading(true); setRevision(value => value + 1); }, []);

  useEffect(() => {
    let active = true;
    api('/schedules/me/swap-requests').then(result => {
      if (!active) return;
      setData(result);
      setError('');
    }).catch(err => {
      if (!active) return;
      setData(null);
      setError(err.message);
      if (err.status === 401) onError?.(err);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, onError]);

  const requests = data?.requests || [];
  const counts = statusCounts(requests);
  const shown = filterByStatus(requests, filter);

  return <section className="swap-history" aria-label="My whole-schedule swap requests">
    <div className="swap-history-heading">
      <div><h2>My swap requests</h2>
        <p className="muted">Whole-schedule swap requests you submitted or completed, with their groups and status.</p></div>
      <button type="button" className="swap-history-refresh" onClick={refresh} disabled={loading}>Refresh requests</button>
    </div>
    {loading && <p role="status">Loading your swap requests…</p>}
    {!loading && error && <div role="alert" className="alert error">{error} <button type="button" onClick={refresh}>Try again</button></div>}
    {!loading && !error && requests.length === 0 &&
      <p role="status" className="swap-history-empty">{data?.message || 'You have not submitted or completed any whole-schedule swap requests yet.'}</p>}
    {!loading && !error && requests.length > 0 && <>
      <div className="swap-history-filters" role="group" aria-label="Filter by status">
        {['All', ...swapStatuses].map(option => <button key={option} type="button" aria-pressed={filter === option}
          className={filter === option ? 'active' : ''} onClick={() => setFilter(option)}>
          {option} <span className="swap-history-count">{option === 'All' ? requests.length : counts[option]}</span>
        </button>)}
      </div>
      <p role="status" className="muted">{shown.length} {shown.length === 1 ? 'request' : 'requests'}{filter === 'All' ? '' : ` with status ${filter}`}</p>
      {shown.length === 0
        ? <p className="swap-history-empty">You have no {filter.toLowerCase()} swap requests.</p>
        : <ul className="swap-history-list">{shown.map(request => <SwapRequestCard key={request.id} request={request} />)}</ul>}
    </>}
  </section>;
}

function SwapRequestCard({ request }) {
  const info = swapStatusInfo[request.status] || {};
  const submitted = formatDateTime(request.submittedAt);
  const resolved = formatDateTime(request.resolvedAt);
  const deadline = formatDateTime(request.term?.swapDeadline);
  const resolvedLabel = { Completed: 'Completed', Withdrawn: 'Withdrawn', Expired: 'Expired' }[request.status];
  return <li className={`swap-history-card status-${request.status.toLowerCase()}`}>
    <div className="swap-history-card-head">
      <span className={`badge ${info.badge || 'badge-status-neutral'}`}>{request.status}</span>
      <span className="swap-history-relation">{relationLabel(request)}</span>
      <span className="muted">{termLabel(request.term)}</span>
    </div>
    <p className="swap-history-summary">{requestSummary(request)}</p>
    <dl className="swap-history-details">
      <div><dt>{request.relation === 'CompletedByYou' ? "Requester's group" : 'Current group'}</dt><dd>{groupLabel(request.currentGroup)}</dd></div>
      <div><dt>Desired {request.desiredGroups.length === 1 ? 'group' : 'groups'}</dt><dd>{groupList(request.desiredGroups)}</dd></div>
      {request.status === 'Completed' && <div><dt>Moved</dt>
        <dd>{request.outcome?.fromGroup && request.outcome?.toGroup
          ? `${groupLabel(request.outcome.fromGroup)} → ${groupLabel(request.outcome.toGroup)}`
          : request.outcome?.toGroup ? `Into ${groupLabel(request.outcome.toGroup)}`
            : `From ${groupLabel(request.outcome?.fromGroup)} into a desired group`}</dd></div>}
      <div><dt>Submitted</dt><dd>{submitted || 'Not recorded'}</dd></div>
      {resolvedLabel && <div><dt>{resolvedLabel}</dt><dd>{resolved || 'Not recorded'}</dd></div>}
      {request.status === 'Open' && <div><dt>Swap deadline</dt><dd>{deadline || 'Not set'}</dd></div>}
      {request.courseCodes.length > 0 && <div className="wide"><dt>Registered subjects</dt><dd>{request.courseCodes.join(', ')}</dd></div>}
    </dl>
    {request.note && <p className="swap-history-note"><strong>Note:</strong> {request.note}</p>}
    <p className="muted swap-history-hint">{info.hint}</p>
    <details className="swap-history-groups">
      <summary>View group details ({request.groups.length} {request.groups.length === 1 ? 'group' : 'groups'})</summary>
      {request.groups.map(group => <div key={`${group.role}-${group.groupNumber}`} className="swap-history-group">
        <h4>{groupLabel(group.groupNumber)} <span className="muted">· {groupRoleLabel(request, group)}</span></h4>
        {group.schedule ? <>
          <p className="muted">Subjects: {group.schedule.courseCodes.join(', ')} · Days off: {group.schedule.daysOff.length ? group.schedule.daysOff.join(', ') : 'None'} · Campus local time</p>
          <WeeklyCalendar schedule={group.schedule} />
        </> : <p className="muted">The published timetable for this group is not available for this term.</p>}
      </div>)}
    </details>
  </li>;
}
