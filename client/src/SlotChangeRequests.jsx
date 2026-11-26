import LoadingIndicator from './ui/LoadingIndicator';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import {
  slotChangeStatuses, slotChangeStatusInfo, statusCounts, filterByStatus, requestTitle, slotLabel,
  replacementLabel, responderLabel, responseText, termLabel, formatDateTime, canWithdraw, withdrawConfirmation
} from './slotChangeRequestFormat';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import './SwapRequestHistory.css';

// REQ 41: the signed-in advising student's slot-change requests, their statuses and the staff response.
// REQ 42: a Pending request can be withdrawn from its card.
// The shared request-history styles keep it consistent with the other request lists.
export default function SlotChangeRequests({ onError, onWithdrawn, embedded = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('All');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => { setLoading(true); setRevision(value => value + 1); }, []);
  const [withdrawingId, setWithdrawingId] = useState('');
  const [withdrawError, setWithdrawError] = useState({ id: '', message: '' });

  const withdraw = async request => {
    if (withdrawingId) return;
    const confirmed = await askToConfirm(withdrawConfirmation(request), {
      title: 'Withdraw slot-change request?', destructive: true, confirmLabel: 'Withdraw request', cancelLabel: 'Keep request'
    });
    if (!confirmed) return;
    setWithdrawingId(request.id);
    setWithdrawError({ id: '', message: '' });
    try {
      // The shared API helper shows the success message; the schedule and this list then reload.
      await api(`/schedules/me/slot-changes/${encodeURIComponent(request.id)}/withdraw`, { method: 'POST' });
      if (onWithdrawn) onWithdrawn(); else refresh();
    } catch (err) {
      if (err.status === 401) { onError?.(err); return; }
      // The request may have been decided or withdrawn meanwhile: show why, then its current status.
      setWithdrawError({ id: request.id, message: err.message });
      if (err.status === 409 || err.status === 404) refresh();
    } finally {
      setWithdrawingId('');
    }
  };

  useEffect(() => {
    let active = true;
    api('/schedules/me/slot-changes').then(result => {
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

  return <section className={`swap-history slot-change-history${embedded ? ' slot-change-history--embedded' : ''}`} aria-label="My slot-change requests">
    {!embedded && <div className="swap-history-heading">
      <div><h2>My slot-change requests</h2>
        <p className="muted">Requests to change one assigned lecture, tutorial or lab group, with their status and your Advisor's or Coordinator's response.</p></div>
      <button type="button" className="swap-history-refresh" onClick={refresh} disabled={loading}>Refresh requests</button>
    </div>}
    {loading && <LoadingIndicator label="Loading your slot-change requests" />}
    {!loading && error && <div role="alert" className="alert error">{error} <button type="button" onClick={refresh}>Try again</button></div>}
    {!loading && !error && requests.length === 0 &&
      <p role="status" className="swap-history-empty">{data?.message || 'You have not submitted any slot-change requests yet.'}</p>}
    {!loading && withdrawError.message && !requests.some(request => request.id === withdrawError.id && canWithdraw(request)) &&
      <div role="alert" className="alert error">{withdrawError.message}</div>}
    {!loading && !error && requests.length > 0 && <>
      <div className="swap-history-filters" role="group" aria-label="Filter by status">
        {['All', ...slotChangeStatuses].map(option => <button key={option} type="button" aria-pressed={filter === option}
          className={filter === option ? 'active' : ''} onClick={() => setFilter(option)}>
          {option} <span className="swap-history-count">{option === 'All' ? requests.length : counts[option]}</span>
        </button>)}
      </div>
      <p role="status" className="muted">{shown.length} {shown.length === 1 ? 'request' : 'requests'}{filter === 'All' ? '' : ` with status ${filter}`}</p>
      {shown.length === 0
        ? <p className="swap-history-empty">You have no {filter.toLowerCase()} slot-change requests.</p>
        : <ul className="swap-history-list">{shown.map(request => <SlotChangeCard key={request.id} request={request}
          withdrawing={withdrawingId === request.id} busy={Boolean(withdrawingId)} onWithdraw={withdraw}
          error={withdrawError.id === request.id ? withdrawError.message : ''} />)}</ul>}
    </>}
  </section>;
}

function SlotChangeCard({ request, withdrawing, busy, onWithdraw, error }) {
  const info = slotChangeStatusInfo[request.status] || {};
  const submitted = formatDateTime(request.submittedAt);
  const responded = formatDateTime(request.response?.respondedAt || request.resolvedAt);
  const replacement = replacementLabel(request);
  const decided = request.status === 'Approved' || request.status === 'Rejected';
  return <li className={`swap-history-card status-${request.status === 'Approved' ? 'completed' : request.status === 'Rejected' ? 'expired' : request.status.toLowerCase()}`}>
    <div className="swap-history-card-head">
      <span className={`badge ${info.badge || 'badge-status-neutral'}`}>{request.status}</span>
      <span className="swap-history-relation">{requestTitle(request)}</span>
      <span className="muted">{termLabel(request.term)}</span>
    </div>
    <dl className="swap-history-details">
      <div className="wide"><dt>Course</dt><dd>{request.course?.courseCode || 'Unknown course'}{request.course?.title ? ` — ${request.course.title}` : ''}</dd></div>
      <div className="wide"><dt>{request.status === 'Approved' ? 'Original group' : 'Current group'}</dt><dd>{slotLabel(request.currentSlot) || 'Not recorded'}</dd></div>
      {replacement && <div className="wide"><dt>Approved replacement group</dt><dd>{replacement}</dd></div>}
      <div><dt>Component</dt><dd>{request.componentType}</dd></div>
      <div><dt>Submitted</dt><dd>{submitted || 'Not recorded'}</dd></div>
      {request.status !== 'Pending' && <div><dt>{decided ? 'Decided' : 'Withdrawn'}</dt><dd>{responded || 'Not recorded'}</dd></div>}
      {decided && <div><dt>Responded by</dt><dd>{responderLabel(request.response)}</dd></div>}
      <div className="wide"><dt>Your preference note</dt><dd>{request.preferenceNote || 'None'}</dd></div>
    </dl>
    <p className="swap-history-note"><strong>{decided ? 'Response:' : 'Status:'}</strong> {responseText(request)}</p>
    <p className="muted swap-history-hint">{info.hint}</p>
    {canWithdraw(request) && <div className="swap-history-actions">
      <ActionButton type="button" className="danger" icon="trash" onClick={() => onWithdraw(request)} disabled={busy}
        title={busy && !withdrawing ? 'Wait for the current withdrawal to finish.' : undefined}
        aria-busy={withdrawing}>{withdrawing ? 'Withdrawing…' : 'Withdraw request'}</ActionButton>
      {error && <p role="alert" className="swap-history-error">{error}</p>}
    </div>}
  </li>;
}
