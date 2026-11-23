import { useEffect, useState } from 'react';
import LoadingIndicator from './ui/LoadingIndicator';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { egp } from './extraHoursRequest';
import ExtraHoursSettlement from './ExtraHoursSettlement';
import { paymentReturnRequest } from './paymentSettlement';

const empty = { search: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };
const labels = { NotApproved: 'Not approved', AwaitingPaymentChoice: 'Awaiting payment choice', Processing: 'Payment processing',
  Paid: 'Paid', Deferred: 'Deferred to next installment', Failed: 'Payment failed', Cancelled: 'Cancelled', Refunded: 'Refunded' };
const date = value => value ? new Date(value).toLocaleString() : 'Not recorded';

export default function ExtraHoursRequests({ role, onBack, onError }) {
  const [filters, setFilters] = useState(empty);
  const [query, setQuery] = useState(empty);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => role === 'Student' ? paymentReturnRequest() : '');
  const [listResult, setListResult] = useState(null);
  const [detailResult, setDetailResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [note, setNote] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify({ query, page, revision });
  const detailKey = `${selected}:${revision}`;
  useEffect(() => {
    if (selected) return;
    let active = true;
    const params = new URLSearchParams({ page, ...Object.fromEntries(Object.entries(query).filter(([, value]) => value)) });
    api(`/schedules/extra-hours-requests?${params}`).then(data => { if (active) setListResult({ key, data }); })
      .catch(error => { if (active) { setListResult({ key, error: error.message }); if (error.status === 401) onError?.(error); } });
    return () => { active = false; };
  }, [selected, query, page, revision, key, onError]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    api(`/schedules/extra-hours-requests/${encodeURIComponent(selected)}`).then(data => { if (active) setDetailResult({ key: detailKey, data }); })
      .catch(error => { if (active) { setDetailResult({ key: detailKey, error: error.message }); if (error.status === 401) onError?.(error); } });
    return () => { active = false; };
  }, [selected, revision, detailKey, onError]);
  const result = selected ? detailResult?.key === detailKey ? detailResult : null : listResult?.key === key ? listResult : null;
  const data = result?.data;
  const request = data?.request;
  const quote = data?.review?.quote;
  const display = quote || request;
  const eligibility = display?.eligibility || request?.eligibility;
  const [history, setHistory] = useState(null);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    api('/schedules/extra-hours-requests/' + encodeURIComponent(selected) + '/history')
      .then(rows => {
        if (!Array.isArray(rows)) throw new Error('Decision history could not be loaded. Use Refresh requests to retry.');
        if (active) setHistory({ key: detailKey, rows });
      })
      .catch(error => active && setHistory({ key: detailKey, error: error.message }));
    return () => { active = false; };
  }, [selected, detailKey]);
  async function withdraw() {
    if (!await askToConfirm('Withdraw this pending extra-hours request?', { title: 'Withdraw request' })) return;
    setBusy(true); setActionError('');
    try { await api('/schedules/extra-hours-requests/' + selected + '/withdraw', { method: 'POST', body: {} }); }
    catch (error) { setActionError(error.message); }
    finally { setBusy(false); setRevision(value => value + 1); }
  }
  async function decide(status) {
    if (!note.trim() || !request || busy) return;
    if (!await askToConfirm(`${status === 'Approved' ? `Approve this request at ${egp(quote?.totalCost ?? request.totalCost)}? The hours remain inactive until settlement.` : 'Reject this extra-hours request?'} Your response note is stored with the decision.`, { title: `${status === 'Approved' ? 'Approve' : 'Reject'} extra-hours request` })) return;
    setBusy(true); setActionError('');
    try {
      await api(`/schedules/extra-hours-requests/${request._id}/decision`, { method: 'POST', body: {
        status, responseNote: note, expectedVersion: request.__v || 0,
        ...(status === 'Approved' ? { expectedTotalCost: quote.totalCost } : {})
      } });
      setRevision(value => value + 1); setNote('');
    } catch (error) {
      setActionError(error.message);
      if (error.status === 401) onError?.(error);
      if (error.status === 409) setRevision(value => value + 1);
    } finally { setBusy(false); }
  }
  const open = id => {
    setSelected(id); setNote(''); setActionError('');
    if (!id && paymentReturnRequest()) { const url = new URL(window.location.href); ['payment_request', 'payment_return', 'payment_cancel'].forEach(key => url.searchParams.delete(key)); window.history.replaceState({}, '', url); }
  };
  return <section className="extra-hours-review-page" aria-label={role === 'Student' ? 'My approved extra-hours requests' : 'Extra-hours request review'} aria-busy={busy || !result}>
    <div className="schedule-heading"><ActionButton type="button" className="secondary" disabled={busy} onClick={() => selected ? open('') : onBack?.()}>
      ← {selected ? 'Back to results' : 'Back to home'}</ActionButton>
      <ActionButton type="button" className="secondary" disabled={busy || !result} onClick={() => setRevision(value => value + 1)}>Refresh requests</ActionButton></div>
    {role === 'Student' && <p className="muted">Your Coordinator-approved requests, their itemized costs and settlement status. Approval alone does not activate additional hours or courses.</p>}
    {!result && <LoadingIndicator label={selected ? 'Loading request details' : 'Loading extra-hours requests'} />}
    {result?.error && <p className="alert error" role="alert">{result.error} <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Try again</ActionButton></p>}
    {actionError && <p className="alert error" role="alert">{actionError}</p>}
    {selected && request && <article className="profile-card extra-hours-detail">
      <div className="schedule-heading"><h3>{request.student?.user?.fullName || request.student?.studentId || 'Request details'}</h3>
        <span className={`status-badge ${request.coordinatorDecision === 'Approved' ? 'badge-active' : request.coordinatorDecision === 'Rejected' ? 'badge-inactive' : 'badge-status-approval'}`}>{request.coordinatorDecision}</span></div>
      <dl className="details">
        <div><dt>Student</dt><dd>{request.student?.studentId} {request.student?.user?.email && <small>{request.student.user.email}</small>}</dd></div>
        <div><dt>Requesting Advisor</dt><dd>{request.submittedBy?.fullName || 'Unavailable'}<small>{request.submittedBy?.email}</small></dd></div>
        <div><dt>Academic term</dt><dd>{request.term?.termCode || 'Unavailable'}</dd></div>
        <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
        <div><dt>Settlement option</dt><dd>{request.settlementOption === 'Deferred' ? 'Next installment' : request.settlementOption || 'Not chosen'}</dd></div>
        <div><dt>Settlement status</dt><dd>{labels[request.settlementStage] || request.settlementStage}</dd></div>
        <div><dt>Full course credit hours</dt><dd>{display.totalHours}</dd></div>
        <div><dt>Allowance increase</dt><dd>{display.additionalHours ?? 'Legacy request; revalidation required'} hours</dd></div>
      </dl>
      <h4>Requested courses and itemized cost</h4>
      <p className="extra-hours-estimate">Total: <strong>{egp(display.totalCost)}</strong></p>
      <p className="extra-hours-scroll-hint muted">Scroll the table sideways to view all prices.</p>
      <div className="extra-hours-table" tabIndex={0} role="region" aria-label="Requested courses and itemized cost"><table>
        <thead><tr><th scope="col">Course</th><th scope="col">Category</th><th scope="col">Credit hours</th><th scope="col">Price per hour</th><th scope="col">Subtotal</th></tr></thead>
        <tbody>{(display.items || []).map((item, index) => <tr key={item._id || item.course?._id || item.course || index}>
          <td>{item.courseCode || item.course?.courseCode || 'Unavailable'}<small>{item.title || item.course?.title}</small>
            {(item.courseCredits ?? item.course?.credits) !== undefined && item.hours !== (item.courseCredits ?? item.course?.credits) && <small className="alert error">Partial legacy hours: request must be corrected before approval.</small>}</td>
          <td>{item.courseCategory}</td><td>{item.hours}</td><td>{egp(item.pricePerHour)}</td><td>{egp(item.subtotal)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>Total</th><td>{display.totalHours}</td><td></td><td>{egp(display.totalCost)}</td></tr></tfoot>
      </table></div>
      <h4>Eligibility checks</h4>
      {eligibility ? <dl className="details">
        <div><dt>Allowed hours</dt><dd>{eligibility.allowedHours}</dd></div>
        <div><dt>GPA / probation</dt><dd>{eligibility.gpa ?? 'Not recorded'} · {eligibility.probation === false ? 'Not on probation' : eligibility.probation ? 'On probation' : 'Not recorded'}</dd></div>
        <div><dt>Course eligibility / full credit hours</dt><dd>{eligibility.eligibleCourses && eligibility.fullCourseHours ? 'Passed' : 'Not recorded'}</dd></div>
        <div><dt>Planned total / maximum</dt><dd>{eligibility.projectedTotalHours} / {eligibility.maximumTotalHours}</dd></div>
        <div><dt>Graduating within one year</dt><dd>{eligibility.withinOneYear ? 'Established by accepted graduation plan' : 'Not established; three-hour increase limit'}</dd></div>
        <div><dt>Last checked</dt><dd>{date(eligibility.checkedAt)}</dd></div>
      </dl> : <p className="muted">No eligibility snapshot was recorded for this legacy request.</p>}
      {data.review?.canApprove && <p className="alert" role="status">Current checks passed: GPA/probation, graduation evidence, course eligibility, full course hours, cumulative allowance and pricing.</p>}
      {!!data.review?.issues?.length && <div className="alert error" role="alert"><strong>Approval is blocked</strong><ul>{data.review.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
      <h4>Coordinator decision</h4>
      <p>{request.responseNote || (request.status === 'Withdrawn' ? 'Withdrawn before review.' : request.resolvedAt ? request.coordinatorDecision : 'Awaiting a Coordinator decision.')}</p>
      <h4>Decision and settlement history</h4>
      {history?.key !== detailKey ? <LoadingIndicator label="Loading history" /> : history.error ? <p role="alert">{history.error}</p> : !history.rows.length ? <p className="muted">No history recorded yet.</p> :
        <ol>{history.rows.map(event => <li key={event._id}>{date(event.createdAt)} · {event.action.replace(/^ExtraHour/, '').replace(/([a-z])([A-Z])/g, '$1 $2')}
          {event.newStatus && ' · ' + (labels[event.newStatus] || event.newStatus)}{event.performedBy?.fullName && ' · ' + event.performedBy.fullName}{event.note && ' · ' + event.note}</li>)}</ol>}
      {role === 'Advisor' && request.status === 'Pending' && <ActionButton className="secondary" disabled={busy} onClick={withdraw}>Withdraw request</ActionButton>}
      {request.resolvedAt && <p className="muted">{request.resolvedBy?.fullName || 'Coordinator'} · {date(request.resolvedAt)}</p>}
      {role === 'Coordinator' && request.coordinatorDecision === 'Pending' && <div className="extra-hours-decision">
        <label>Response note<textarea required maxLength={2000} rows={3} value={note} disabled={busy} onChange={event => setNote(event.target.value)} aria-describedby="extra-hours-decision-help"/></label>
        <p id="extra-hours-decision-help" className="muted">A response note is required for approval or rejection. Approval makes the request available for settlement; the schedule stays unchanged.</p>
        <div className="draft-actions"><ActionButton type="button" className="primary" disabled={busy || !note.trim() || !data.review?.canApprove} onClick={() => decide('Approved')}>Approve request</ActionButton>
          <ActionButton type="button" className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject request</ActionButton></div>
      </div>}
      {role === 'Student' && <ExtraHoursSettlement key={request._id} requestId={request._id} requestStatus={request.status} onError={onError} onBusyChange={setBusy} onChanged={() => setRevision(value => value + 1)}/>}
    </article>}
    {!selected && <>
      <form className={role === 'Coordinator' ? 'advising-request-toolbar' : 'profile-card'} aria-label="Filter extra-hours requests" onSubmit={event => { event.preventDefault(); setQuery({ ...filters }); setPage(1); setRevision(value => value + 1); }}>
        <div className="advising-filters advising-request-filter-fields">
          {role !== 'Student' && <label className="advising-request-search-label">Search by student ID
            {role === 'Coordinator' && <Icon name="search" size={16} className="advising-request-search-icon" />}
            <input type="search" maxLength={100} placeholder="e.g. 64-10007" value={filters.search} onChange={event => setFilters({ ...filters, search: event.target.value })} />
          </label>}
          {role === 'Coordinator' && <label>Requesting Advisor<select value={filters.advisor} onChange={event => setFilters({ ...filters, advisor: event.target.value })}><option value="">All Advisors</option>{data?.advisors?.map(advisor => <option value={advisor._id} key={advisor._id}>{advisor.fullName} · {advisor.email}</option>)}</select></label>}
          {role !== 'Student' && <label>Coordinator decision<select value={filters.decision} onChange={event => setFilters({ ...filters, decision: event.target.value })}><option value="">All decisions</option>{['Pending', 'Approved', 'Rejected'].map(value => <option key={value}>{value}</option>)}</select></label>}
          <label>Settlement option<select value={filters.settlementOption} onChange={event => setFilters({ ...filters, settlementOption: event.target.value })}><option value="">All options</option><option value="None">Not chosen</option><option value="Wallet">Wallet</option><option value="Gateway">Payment gateway</option><option value="Deferred">Next installment</option></select></label>
          <label>Settlement status<select value={filters.settlementStatus} onChange={event => setFilters({ ...filters, settlementStatus: event.target.value })}><option value="">All statuses</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <div className="draft-actions advising-request-filter-actions"><ActionButton className="primary" type="submit" disabled={busy}>Apply filters</ActionButton><ActionButton className="secondary" type="button" onClick={() => { setFilters(empty); setQuery(empty); setPage(1); setRevision(value => value + 1); }}>Clear filters</ActionButton></div>
      </form>
      {data && <><p role="status">{data.total} {data.total === 1 ? 'request' : 'requests'} found · Page {data.page}</p>
        {!data.requests.length ? <p className="empty">{data.message || 'No requests match these filters.'}</p> : <div className="extra-hours-table" tabIndex={0} role="region" aria-label="Extra-hours request results"><table>
          <thead><tr><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Course hours / cost</th><th scope="col">Decision</th><th scope="col">Settlement</th><th scope="col">Submitted</th><th scope="col">Details</th></tr></thead>
          <tbody>{data.requests.map(row => <tr key={row._id}><td>{row.student?.user?.fullName}<small>{row.student?.studentId}</small></td><td>{row.submittedBy?.fullName || 'Unavailable'}</td>
            <td>{row.totalHours} hours<small>{egp(row.totalCost)}</small></td><td><span data-request-status={row.coordinatorDecision}>{row.coordinatorDecision}</span></td><td>{labels[row.settlementStage] || row.settlementStage}<small>{row.settlementOption || 'Not chosen'}</small></td><td>{date(row.submittedAt)}</td>
            <td><ActionButton type="button" className="secondary" onClick={() => open(row._id)} aria-label={`Open extra-hours request for ${row.student?.studentId}`}>View details</ActionButton></td></tr>)}</tbody>
        </table></div>}
        <div className="draft-actions"><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous page</ActionButton><span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</ActionButton></div>
      </>}
    </>}
  </section>;
}
