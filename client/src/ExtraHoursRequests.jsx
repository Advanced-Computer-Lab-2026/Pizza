import { useEffect, useRef, useState } from 'react';
import LoadingIndicator from './ui/LoadingIndicator';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { egp } from './extraHoursRequest';
import ExtraHoursSettlement from './ExtraHoursSettlement';
import { paymentReturnRequest } from './paymentSettlement';
import './AdvisingDetailModal.css';

const empty = { search: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };
const labels = { NotApproved: 'Not approved', AwaitingPaymentChoice: 'Awaiting payment choice', Processing: 'Payment processing',
  Paid: 'Paid', Deferred: 'Deferred to next installment', Failed: 'Payment failed', Cancelled: 'Cancelled', Refunded: 'Refunded' };
const date = value => value ? new Date(value).toLocaleString() : 'Not recorded';

export default function ExtraHoursRequests({ role, onError }) {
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
  const detailsDialog = useRef(null);

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(current => (current.search === filters.search ? current : { ...current, search: filters.search }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  function updateFilter(field, value) {
    const next = { ...filters, [field]: value };
    setFilters(next);
    setPage(1);
    if (field !== 'search') setQuery(next);
  }

  const hasFilters = Object.values(filters).some(Boolean);
  const key = JSON.stringify({ query, page, revision });
  const detailKey = `${selected}:${revision}`;
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page, ...Object.fromEntries(Object.entries(query).filter(([, value]) => value)) });
    api(`/schedules/extra-hours-requests?${params}`).then(data => { if (active) setListResult({ key, data }); })
      .catch(error => { if (active) { setListResult({ key, error: error.message }); if (error.status === 401) onError?.(error); } });
    return () => { active = false; };
  }, [query, page, revision, key, onError]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    api(`/schedules/extra-hours-requests/${encodeURIComponent(selected)}`).then(data => { if (active) setDetailResult({ key: detailKey, data }); })
      .catch(error => { if (active) { setDetailResult({ key: detailKey, error: error.message }); if (error.status === 401) onError?.(error); } });
    return () => { active = false; };
  }, [selected, revision, detailKey, onError]);
  const listState = listResult?.key === key ? listResult : null;
  const detailState = selected && detailResult?.key === detailKey ? detailResult : null;
  const data = listState?.data;
  const detailData = detailState?.data;
  const request = detailData?.request;
  const quote = detailData?.review?.quote;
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
  return <section className="extra-hours-review-page" aria-label={role === 'Student' ? 'My approved extra-hours requests' : 'Extra-hours request review'} aria-busy={busy || !listState}>
    <div className={role === 'Student' ? 'profile-card' : 'advising-request-toolbar'} role="search" aria-label="Filter extra-hours requests">
      <div className="advising-request-filter-fields">
        {role !== 'Student' && <label className="advising-request-search-label">Search
          <Icon name="search" size={16} className="advising-request-search-icon" />
          <input type="search" maxLength={100} placeholder="e.g. 64-10007" value={filters.search} onChange={event => updateFilter('search', event.target.value)} />
        </label>}
        {role === 'Coordinator' && <label>Requesting Advisor<select value={filters.advisor} onChange={event => updateFilter('advisor', event.target.value)}><option value="">All Advisors</option>{data?.advisors?.map(advisor => <option value={advisor._id} key={advisor._id}>{advisor.fullName} · {advisor.email}</option>)}</select></label>}
        {role !== 'Student' && <label>Coordinator decision<select value={filters.decision} onChange={event => updateFilter('decision', event.target.value)}><option value="">All decisions</option>{['Pending', 'Approved', 'Rejected'].map(value => <option key={value}>{value}</option>)}</select></label>}
        <label>Settlement option<select value={filters.settlementOption} onChange={event => updateFilter('settlementOption', event.target.value)}><option value="">All options</option><option value="None">Not chosen</option><option value="Wallet">Wallet</option><option value="Gateway">Payment gateway</option><option value="Deferred">Next installment</option></select></label>
        <label>Settlement status<select value={filters.settlementStatus} onChange={event => updateFilter('settlementStatus', event.target.value)}><option value="">All statuses</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {hasFilters && <button type="button" className="advising-clear-link" onClick={() => { setFilters(empty); setQuery(empty); setPage(1); setRevision(value => value + 1); }}>Clear filters</button>}
      </div>
    </div>
    {!listState && <LoadingIndicator label="Loading extra-hours requests" />}
    {listState?.error && <p className="alert error" role="alert">{listState.error} <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Try again</ActionButton></p>}
    {data && <><p role="status">{data.total} {data.total === 1 ? 'request' : 'requests'} found · Page {data.page}</p>
      {!data.requests.length ? <p className="empty">{data.message || 'No requests match these filters.'}</p> : <div className="extra-hours-table" tabIndex={0} role="region" aria-label="Extra-hours request results"><table>
        <thead><tr><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Course hours / cost</th><th scope="col">Decision</th><th scope="col">Settlement</th><th scope="col">Submitted</th><th scope="col">Details</th></tr></thead>
        <tbody>{data.requests.map(row => <tr key={row._id}><td>{row.student?.user?.fullName}<small>{row.student?.studentId}</small></td><td>{row.submittedBy?.fullName || 'Unavailable'}</td>
          <td>{row.totalHours} hours<small>{egp(row.totalCost)}</small></td><td><span data-request-status={row.coordinatorDecision}>{row.coordinatorDecision}</span></td><td>{labels[row.settlementStage] || row.settlementStage}<small>{row.settlementOption || 'Not chosen'}</small></td><td>{date(row.submittedAt)}</td>
          <td><ActionButton type="button" className="secondary" onClick={() => open(row._id)} aria-label={`Open extra-hours request for ${row.student?.studentId}`}>View details</ActionButton></td></tr>)}</tbody>
      </table></div>}
      <div className="draft-actions"><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous page</ActionButton><span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</ActionButton></div>
    </>}

    <dialog ref={detailsDialog} className="advising-detail-dialog" aria-label="Extra-hours request details"
      onCancel={event => { if (busy) { event.preventDefault(); return; } open(''); }}
      onClick={event => { if (event.target === detailsDialog.current && !busy) open(''); }}>
      {selected && <>
        <header className="advising-dialog-header">
          <div className="advising-dialog-title-wrap">
            <div className="advising-dialog-pills">
              <span className="advising-dialog-type-pill"><Icon name="clock" size={12} />Extra hours</span>
              {display && <span className="advising-dialog-code-pill">{display.totalHours} hrs · {egp(display.totalCost)}</span>}
              {request?.coordinatorDecision && <span className="advising-dialog-status" data-status={request.coordinatorDecision}>{request.coordinatorDecision}</span>}
              {request?.settlementStage && <span className="advising-dialog-meta-pill">{labels[request.settlementStage] || request.settlementStage}</span>}
            </div>
            <h2>
              <span>{request?.student?.user?.fullName || request?.student?.studentId || 'Extra-hours request'}</span>
              {request?.student?.studentId && <span className="advising-dialog-student-id">{request.student.studentId}</span>}
            </h2>
          </div>
          <div className="advising-dialog-header-actions">
            <ActionButton type="button" className="secondary advising-dialog-refresh" disabled={busy || !detailState} onClick={() => setRevision(value => value + 1)}>
              <Icon name="refresh" size={14} />Refresh
            </ActionButton>
            <ActionButton type="button" className="secondary advising-dialog-close" disabled={busy} onClick={() => open('')} aria-label="Close request details">
              <Icon name="close" size={16} />
            </ActionButton>
          </div>
        </header>

        <div className="advising-dialog-body">
          {!detailState && <LoadingIndicator label="Loading request details" />}
          {detailState?.error && <p className="alert error" role="alert">{detailState.error} <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Try again</ActionButton></p>}
          {actionError && <p className="alert error" role="alert">{actionError}</p>}
          {request && <>
            <dl className="advising-detail-grid">
              <div><dt>Student</dt><dd>{request.student?.studentId}{request.student?.user?.email && <small>{request.student.user.email}</small>}</dd></div>
              <div><dt>Requesting Advisor</dt><dd>{request.submittedBy?.fullName || 'Unavailable'}{request.submittedBy?.email && <small>{request.submittedBy.email}</small>}</dd></div>
              <div><dt>Academic term</dt><dd>{request.term?.termCode || 'Unavailable'}</dd></div>
              <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
              <div><dt>Settlement option</dt><dd>{request.settlementOption === 'Deferred' ? 'Next installment' : request.settlementOption || 'Not chosen'}</dd></div>
              <div><dt>Settlement status</dt><dd>{labels[request.settlementStage] || request.settlementStage}</dd></div>
              <div className="advising-detail-highlight"><dt>Full course credit hours</dt><dd>{display.totalHours} hours</dd></div>
              <div className="advising-detail-cost"><dt>Allowance increase</dt><dd>{display.additionalHours ?? 'Legacy request; revalidation required'} hours</dd></div>
            </dl>

            <section className="advising-detail-section">
              <div className="advising-detail-section-head">
                <h3><Icon name="book" size={16} />Requested courses and itemized cost</h3>
                <span className="advising-detail-total-badge">Total: {egp(display.totalCost)}</span>
              </div>
              <div className="advising-detail-table-wrap" tabIndex={0} role="region" aria-label="Requested courses and itemized cost">
                <table>
                  <thead><tr><th scope="col">Course</th><th scope="col">Category</th><th scope="col">Credit hours</th><th scope="col">Price per hour</th><th scope="col">Subtotal</th></tr></thead>
                  <tbody>{(display.items || []).map((item, index) => <tr key={item._id || item.course?._id || item.course || index}>
                    <td><strong>{item.courseCode || item.course?.courseCode || 'Unavailable'}</strong><small>{item.title || item.course?.title}</small>
                      {(item.courseCredits ?? item.course?.credits) !== undefined && item.hours !== (item.courseCredits ?? item.course?.credits) && <small className="alert error">Partial legacy hours: request must be corrected before approval.</small>}</td>
                    <td>{item.courseCategory}</td><td>{item.hours}</td><td>{egp(item.pricePerHour)}</td><td><strong>{egp(item.subtotal)}</strong></td>
                  </tr>)}</tbody>
                  <tfoot><tr><th scope="row" colSpan={2}>Total</th><td>{display.totalHours}</td><td></td><td>{egp(display.totalCost)}</td></tr></tfoot>
                </table>
              </div>
            </section>

            <section className="advising-detail-section advising-detail-section--gold">
              <div className="advising-detail-section-head">
                <h3><Icon name="check" size={16} />Eligibility checks</h3>
              </div>
              {eligibility ? <dl className="advising-detail-grid">
                <div><dt>Allowed hours</dt><dd>{eligibility.allowedHours}</dd></div>
                <div><dt>GPA / probation</dt><dd>{eligibility.gpa ?? 'Not recorded'} · {eligibility.probation === false ? 'Not on probation' : eligibility.probation ? 'On probation' : 'Not recorded'}</dd></div>
                <div><dt>Course eligibility / full credit hours</dt><dd>{eligibility.eligibleCourses && eligibility.fullCourseHours ? 'Passed' : 'Not recorded'}</dd></div>
                <div><dt>Planned total / maximum</dt><dd>{eligibility.projectedTotalHours} / {eligibility.maximumTotalHours}</dd></div>
                <div><dt>Graduating within one year</dt><dd>{eligibility.withinOneYear ? 'Established by accepted graduation plan' : 'Not established; three-hour increase limit'}</dd></div>
                <div><dt>Last checked</dt><dd>{date(eligibility.checkedAt)}</dd></div>
              </dl> : <p className="muted">No eligibility snapshot was recorded for this legacy request.</p>}
              {detailData.review?.canApprove && <p className="alert" role="status">Current checks passed: GPA/probation, graduation evidence, course eligibility, full course hours, cumulative allowance and pricing.</p>}
              {!!detailData.review?.issues?.length && <div className="alert error" role="alert"><strong>Approval is blocked</strong><ul>{detailData.review.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
            </section>

            <section className="advising-detail-section advising-detail-section--emerald">
              <div className="advising-detail-section-head">
                <h3><Icon name="info" size={16} />Coordinator decision</h3>
                {request.resolvedAt && <span className="muted">{request.resolvedBy?.fullName || 'Coordinator'} · {date(request.resolvedAt)}</span>}
              </div>
              <p className="advising-detail-note-box">{request.responseNote || (request.status === 'Withdrawn' ? 'Withdrawn before review.' : request.resolvedAt ? request.coordinatorDecision : 'Awaiting a Coordinator decision.')}</p>
              {role === 'Advisor' && request.status === 'Pending' && <div className="advising-decision-actions"><ActionButton className="secondary" disabled={busy} onClick={withdraw}>Withdraw request</ActionButton></div>}
            </section>

            <section className="advising-detail-section advising-detail-section--dark">
              <div className="advising-detail-section-head">
                <h3><Icon name="clock" size={16} />Decision and settlement history</h3>
              </div>
              {history?.key !== detailKey ? <LoadingIndicator label="Loading history" /> : history.error ? <p role="alert">{history.error}</p> : !history.rows.length ? <p className="muted">No history recorded yet.</p> :
                <ol className="advising-history-list">{history.rows.map(event => <li key={event._id}><strong>{date(event.createdAt)}</strong> · {event.action.replace(/^ExtraHour/, '').replace(/([a-z])([A-Z])/g, '$1 $2')}
                  {event.newStatus && ' · ' + (labels[event.newStatus] || event.newStatus)}{event.performedBy?.fullName && ' · ' + event.performedBy.fullName}{event.note && ' · ' + event.note}</li>)}</ol>}
            </section>

            {role === 'Coordinator' && request.coordinatorDecision === 'Pending' && <section className="advising-decision-panel">
              <h3><Icon name="edit" size={16} />Record decision</h3>
              <label>Response note
                <textarea required maxLength={2000} rows={3} value={note} disabled={busy} onChange={event => setNote(event.target.value)} aria-describedby="extra-hours-decision-help" placeholder="Provide a response note for approval or rejection..." />
              </label>
              <p id="extra-hours-decision-help" className="advising-decision-help">A response note is required for approval or rejection. Approval makes the request available for settlement; the schedule stays unchanged.</p>
              <div className="advising-decision-actions">
                <ActionButton type="button" className="primary" disabled={busy || !note.trim() || !detailData.review?.canApprove} onClick={() => decide('Approved')}>Approve request</ActionButton>
                <ActionButton type="button" className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject request</ActionButton>
              </div>
            </section>}

            {role === 'Student' && <ExtraHoursSettlement key={request._id} requestId={request._id} requestStatus={request.status} onError={onError} onBusyChange={setBusy} onChanged={() => setRevision(value => value + 1)} />}
          </>}
        </div>
      </>}
    </dialog>
  </section>;
}
