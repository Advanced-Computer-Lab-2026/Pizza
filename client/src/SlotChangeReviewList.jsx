import LoadingIndicator from './ui/LoadingIndicator';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import {
  slotChangeStatusInfo, formatDateTime, termLabel, responderLabel, slotLabel
} from './slotChangeRequestFormat';
import {
  summaryText, studentName, studentMeta, courseLabel, currentGroupLabel, advisorLabel, staffResponseText, comparisonAvailability, pageRange,
  SEARCH_LIMIT, normalizeSearch, listPath, emptyTitle
} from './slotChangeReviewFormat';
import './SlotChangeReview.css';

// REQ 43: Advisors see slot-change requests from their assigned advising students; Coordinators see all.
// REQ 44: search by student ID, student name or course code. REQ 46 opens a selected request read only.
export default function SlotChangeReviewList({ role, onError }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({ status: '', advisor: '', course: '', from: '', to: '' });
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [comparisonResult, setComparisonResult] = useState(null);
  const [comparisonRevision, setComparisonRevision] = useState(0);
  const [replacementSlotId, setReplacementSlotId] = useState('');
  const [responseNote, setResponseNote] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const detailsDialog = useRef(null);
  const filterKey = JSON.stringify(filters);
  const requestKey = `${page}:${search}:${filterKey}:${revision}`;
  // A new search always starts on the first page.
  const applySearch = value => { setSearch(normalizeSearch(value)); setPage(1); };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const normalized = normalizeSearch(searchInput);
      setSearch(current => {
        if (current === normalized) return current;
        setPage(1);
        return normalized;
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    api(listPath({ page, search, ...filters })).then(data => {
      if (active) setResult({ key: requestKey, data, error: '' });
    }).catch(err => {
      if (!active) return;
      setResult({ key: requestKey, data: null, error: err.message });
      if (err.status === 401) onError?.(err);
    });
    return () => { active = false; };
  }, [page, search, filters, filterKey, requestKey, onError]);

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const loading = result?.key !== requestKey;
  const data = result?.data;
  const requests = data?.requests || [];
  const showAdvisor = role === 'Coordinator';
  const updateFilter = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const clearAll = () => { setSearchInput(''); setSearch(''); setFilters({ status: '', advisor: '', course: '', from: '', to: '' }); setPage(1); };
  const hasFilters = Boolean(search || searchInput.trim() || Object.values(filters).some(Boolean));
  const detail = selectedRequest;
  const detailId = detail?.id;
  const comparisonKey = `${detailId || ''}:${comparisonRevision}`;
  const comparison = comparisonResult?.key === comparisonKey ? comparisonResult.data : null;
  const comparisonError = comparisonResult?.key === comparisonKey ? comparisonResult.error : '';
  const comparisonLoading = Boolean(detailId && !comparison && !comparisonError);
  const canApproveSlot = slot => Boolean(slot && !slot.isCurrent && slot.seatCountKnown && slot.remainingSeats > 0 &&
    slot.timetableKnown && !slot.clashes.length);

  async function decideRequest(status) {
    if (status === 'Approved' && !canApproveSlot(comparison?.alternatives.find(slot => slot.slotId === replacementSlotId))) return;
    const action = status === 'Approved' ? 'approve' : 'reject';
    if (!await askToConfirm(`${action === 'approve' ? 'Approve this request for the selected replacement group?' : 'Reject this slot-change request?'}${responseNote.trim() ? ` Response note: ${responseNote.trim()}` : ''}`, {
      title: `${status} slot-change request`, confirmLabel: `${status} request`, cancelLabel: 'Keep request'
    })) return;
    setDecisionBusy(true);
    setDecisionError('');
    try {
      await api(`/schedules/slot-change-requests/${encodeURIComponent(detailId)}/decision`, {
        method: 'POST', body: { status, ...(status === 'Approved' && { replacementSlotId }), responseNote: responseNote.trim()
        }
      });
      setSelectedRequest(null);
      setReplacementSlotId('');
      setResponseNote('');
      setRevision(value => value + 1);
    } catch (error) {
      setDecisionError(error.message);
      if (error.status === 401) onError?.(error);
    } finally {
      setDecisionBusy(false);
    }
  }

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selectedRequest && !dialog.open) dialog.showModal();
    if (!selectedRequest && dialog.open) dialog.close();
  }, [selectedRequest]);

  useEffect(() => {
    if (!detailId) return undefined;
    let active = true;
    api(`/schedules/slot-change-requests/${encodeURIComponent(detailId)}/comparison`).then(data => {
      if (active) setComparisonResult({ key: comparisonKey, data, error: '' });
    }).catch(error => {
      if (!active) return;
      setComparisonResult({ key: comparisonKey, data: null, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [detailId, comparisonKey, onError]);

  return <section className="slot-change-review" aria-label="Slot-change requests list" aria-busy={loading}>
    <div className="advising-request-toolbar" role="search" aria-label="Filter slot-change requests">
      <div className="advising-request-filter-fields">
        <label className="advising-request-search-label" htmlFor="slot-change-search-input">Search
          <Icon name="search" size={16} className="advising-request-search-icon" />
          <input id="slot-change-search-input" type="search" maxLength={SEARCH_LIMIT} value={searchInput}
            placeholder="Student ID, name or course code" onChange={event => setSearchInput(event.target.value)} />
        </label>
        <label>Status<select value={filters.status} onChange={event => updateFilter('status', event.target.value)}>
          <option value="">All statuses</option>{Object.keys(slotChangeStatusInfo).map(status => <option key={status}>{status}</option>)}
        </select></label>
        <label>Advisor<select value={filters.advisor} onChange={event => updateFilter('advisor', event.target.value)}>
          <option value="">All advisors</option>{(data?.filters?.advisors || []).map(advisor => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}
        </select></label>
        <label>Course<select value={filters.course} onChange={event => updateFilter('course', event.target.value)}>
          <option value="">All courses</option>{(data?.filters?.courses || []).map(course => <option key={course._id} value={course._id}>{course.courseCode} — {course.title}</option>)}
        </select></label>
        <label>Submitted from<input type="date" value={filters.from} onChange={event => updateFilter('from', event.target.value)} /></label>
        <label>Submitted to<input type="date" value={filters.to} onChange={event => updateFilter('to', event.target.value)} /></label>
        {hasFilters && <button type="button" className="advising-clear-link" onClick={clearAll} disabled={loading}>Clear filters</button>}
      </div>
    </div>

    {loading && <LoadingIndicator label="Loading slot-change requests" />}
    {!loading && result?.error && <div className="alert error" role="alert">{result.error}{' '}
      <ActionButton type="button" className="secondary" onClick={refresh}>Try again</ActionButton></div>}

    {!loading && data && requests.length === 0 && <div className="empty slot-change-review-empty" role="status">
      <strong>{emptyTitle({ page, search })}</strong>
      <p>{page > 1 ? 'Go back to the previous page.' : data.message ||
        'Advising students submit these from their weekly schedule while it is Ready for Student Review.'}</p>
      {page > 1 && <ActionButton type="button" className="secondary" onClick={() => setPage(1)}>Back to first page</ActionButton>}
      {page === 1 && search && <ActionButton type="button" className="secondary" onClick={() => { setSearchInput(''); applySearch(''); }}>Clear search</ActionButton>}
    </div>}

    {!loading && requests.length > 0 && <>
      <p className="slot-change-review-summary" role="status"><strong>{summaryText(data)}</strong>{data.search && <> matching <q>{data.search}</q></>} <span className="muted">· {pageRange(data)}</span></p>
      <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Slot-change requests table">
        <table className="slot-change-review-table">
          <thead><tr>
            <th scope="col">Student</th>
            <th scope="col">Course and component</th>
            <th scope="col">Current group</th>
            <th scope="col">Preference note</th>
            <th scope="col">Status</th>
            <th scope="col">Submitted</th>
            {showAdvisor && <th scope="col">Advisor</th>}
            <th scope="col">Details</th>
          </tr></thead>
          <tbody>{requests.map(request => <tr key={request.id} className={request.status === 'Pending' ? 'is-pending' : undefined}>
            <td><strong>{studentName(request.student)}</strong><span className="cell-meta">{studentMeta(request.student)}</span></td>
            <td>{courseLabel(request)}<span className="cell-meta">{request.componentType}</span></td>
            <td>{currentGroupLabel(request)}</td>
            <td className="slot-change-note">{request.preferenceNote || <span className="muted">None</span>}</td>
            <td><span className={`badge ${slotChangeStatusInfo[request.status]?.badge || 'badge-status-neutral'}`}>{request.status}</span></td>
            <td>{formatDateTime(request.submittedAt) || 'Not recorded'}</td>
            {showAdvisor && <td>{advisorLabel(request.advisor)}{request.advisor?.email && <span className="cell-meta">{request.advisor.email}</span>}</td>}
            <td><ActionButton type="button" className="secondary" aria-label={`View details for ${studentName(request.student)} — ${courseLabel(request)}`} onClick={() => {
              setSelectedRequest(request);
              setReplacementSlotId('');
              setResponseNote('');
              setDecisionError('');
              setComparisonRevision(value => value + 1);
            }}>View details</ActionButton></td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}

    {!loading && data && (page > 1 || data.hasMore) && <div className="draft-actions slot-change-review-pages">
      <ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous page</ActionButton>
      <span>Page {page}</span>
      <ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</ActionButton>
    </div>}

    <dialog
      ref={detailsDialog}
      className="slot-detail-dialog"
      aria-labelledby="slot-detail-dialog-title"
      onCancel={event => {
        event.preventDefault();
        if (!decisionBusy) setSelectedRequest(null);
      }}
    >
      {detail && <>
        <header className="slot-dialog-header">
          <div className="slot-dialog-title-wrap">
            <div className="slot-dialog-pills">
              <span className="slot-dialog-course-pill">{courseLabel(detail)}</span>
              {detail.componentType && <span className="slot-dialog-comp-pill">{detail.componentType}</span>}
              <span className={`badge ${slotChangeStatusInfo[detail.status]?.badge || 'badge-status-neutral'}`}>{detail.status}</span>
            </div>
            <h2 id="slot-detail-dialog-title">
              {studentName(detail.student)}
              {detail.student?.studentId && <span className="slot-dialog-student-id">{detail.student.studentId}</span>}
            </h2>
          </div>
          <div className="slot-dialog-header-actions">
            <ActionButton
              type="button"
              className="secondary slot-dialog-refresh"
              onClick={() => setComparisonRevision(value => value + 1)}
              disabled={comparisonLoading || decisionBusy}
            >
              Refresh
            </ActionButton>
            <ActionButton
              type="button"
              className="secondary slot-dialog-close"
              icon="close"
              aria-label="Close"
              title="Close"
              disabled={decisionBusy}
              autoFocus
              onClick={() => setSelectedRequest(null)}
            />
          </div>
        </header>

        <div className="slot-dialog-body" aria-label="Slot-change request details">
          <dl className="slot-detail-grid">
            <div><dt>Advisor</dt><dd>{advisorLabel(detail.advisor)}{detail.advisor?.email && <span className="cell-meta">{detail.advisor.email}</span>}</dd></div>
            <div><dt>Submitted</dt><dd>{formatDateTime(detail.submittedAt) || 'Not recorded'}</dd></div>
            <div><dt>Term</dt><dd>{termLabel(detail.term)}</dd></div>
            <div><dt>Group when submitted</dt><dd>{slotLabel(detail.currentSlot) || 'Not recorded'}</dd></div>
            {detail.status === 'Approved' && <div><dt>Replacement group</dt><dd>{slotLabel(detail.replacementSlot) || 'Not recorded'}</dd></div>}
            <div className="slot-detail-note-tile"><dt>Preference note</dt><dd>{detail.preferenceNote || 'None provided'}</dd></div>
            <div><dt>Response</dt><dd>{staffResponseText(detail)}</dd></div>
            {detail.response?.responderRole && <div><dt>Responded by</dt><dd>{responderLabel(detail.response)}</dd></div>}
            {detail.response?.respondedAt && <div><dt>Responded</dt><dd>{formatDateTime(detail.response.respondedAt)}</dd></div>}
          </dl>

          <section className="slot-comparison-panel" aria-label="Current slot and alternatives" aria-busy={comparisonLoading}>
            <div className="slot-comparison-head">
              <h3><Icon name="calendar" size={16} />Current slot and available alternatives</h3>
            </div>
            {detailId && !comparison && !comparisonError && <LoadingIndicator label="Checking current seats and timetable clashes" />}
            {comparisonError && <div className="alert error" role="alert">{comparisonError}{' '}
              <ActionButton type="button" className="secondary" onClick={() => setComparisonRevision(value => value + 1)}>Try again</ActionButton>
            </div>}
            {comparison && <>
              {!comparison.scheduleAvailable && <p className="muted">No current advising timetable was found. Group clashes could not be checked.</p>}
              {comparison.scheduleAvailable && !comparison.alternatives.some(slot => slot.isCurrent) && <p className="muted">The student&apos;s current group could not be matched to this offering.</p>}
              {comparison.alternatives.length === 0 && <p className="muted">No groups for this component are available in the offering.</p>}
              <div className="advising-students-scroll slot-comparison-scroll" tabIndex={0} role="region" aria-label="Current slot and alternatives comparison">
                <table className="slot-change-comparison-table">
                  <thead><tr><th scope="col">Group</th><th scope="col">Availability</th><th scope="col">Meetings</th><th scope="col">Seats</th><th scope="col">Timetable clashes</th></tr></thead>
                  <tbody>{comparison.alternatives.map(slot => {
                    const seatText = slot.seatCountKnown
                      ? `${slot.remainingSeats} remaining`
                      : 'Seat availability unavailable';
                    return <tr key={slot.slotId} className={slot.isCurrent ? 'is-current-slot' : undefined}>
                      <th scope="row">Group {slot.groupNumber ?? slot.slotId}{slot.isCurrent && <span className="slot-change-comparison-label slot-change-comparison-label-current">Current group</span>}</th>
                      <td>{comparisonAvailability(slot)}</td>
                      <td>{slot.meetings.length ? slot.meetings.map(meeting => `${meeting.day} ${meeting.startTime}–${meeting.endTime}, ${meeting.room}`).join(' · ') : 'Meeting details unavailable'}</td>
                      <td><div className="slot-change-comparison-seat-summary">
                        <span className={`slot-seat-pill ${!slot.seatCountKnown ? '' : slot.remainingSeats <= 0 ? 'is-full' : slot.remainingSeats <= 5 ? 'is-low' : 'is-open'}`}>{seatText}</span>
                        {!slot.isCurrent && slot.seatCountKnown && slot.remainingSeats === 0 && <span className="slot-change-comparison-label slot-change-comparison-label-full">Full</span>}
                      </div></td>
                      <td>{slot.clashes.length
                        ? <><span className="slot-change-comparison-label slot-change-comparison-label-clash">Timetable clash</span><ul>{slot.clashes.map((clash, index) => <li key={`${clash.day}-${clash.startTime}-${index}`}>
                          {clash.day} {clash.startTime}–{clash.endTime} overlaps {clash.courseCode} {clash.componentType} group {clash.groupNumber} ({clash.otherStartTime}–{clash.otherEndTime})
                        </li>)}</ul>{!slot.timetableKnown && <span className="cell-meta">Some timetable entries could not be checked.</span>}</>
                        : slot.timetableKnown ? <span className="slot-clash-ok">No clash</span> : 'Unable to check'}</td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>

              {detail.status === 'Pending' && <div className="slot-decision-panel">
                <h4><Icon name="check" size={15} />Record decision</h4>
                <div className="slot-change-decision">
                  <label>Replacement group for approval<select value={replacementSlotId} onChange={event => setReplacementSlotId(event.target.value)} disabled={decisionBusy}>
                    <option value="">Choose an available group</option>
                    {comparison.alternatives.map(slot => <option key={slot.slotId} value={slot.slotId} disabled={!canApproveSlot(slot)}>
                      Group {slot.groupNumber ?? slot.slotId} — {comparisonAvailability(slot)}
                    </option>)}
                  </select></label>
                  <label>Optional response note<textarea maxLength={2000} value={responseNote} onChange={event => setResponseNote(event.target.value)} disabled={decisionBusy} /></label>
                  {decisionError && <p className="alert error" role="alert">{decisionError}</p>}
                  <div className="slot-decision-actions">
                    <ActionButton type="button" className="primary" disabled={decisionBusy || !canApproveSlot(comparison.alternatives.find(slot => slot.slotId === replacementSlotId))}
                      onClick={() => decideRequest('Approved')}>{decisionBusy ? 'Saving…' : 'Approve request'}</ActionButton>
                    <ActionButton type="button" className="secondary danger" disabled={decisionBusy} onClick={() => decideRequest('Rejected')}>Reject request</ActionButton>
                  </div>
                </div>
              </div>}
            </>}
            {comparisonError && detail.status === 'Pending' && <div className="slot-decision-panel">
              <h4><Icon name="check" size={15} />Record decision</h4>
              <div className="slot-change-decision">
                {decisionError && <p className="alert error" role="alert">{decisionError}</p>}
                <label>Optional response note<textarea maxLength={2000} value={responseNote} onChange={event => setResponseNote(event.target.value)} disabled={decisionBusy} /></label>
                <div className="slot-decision-actions"><ActionButton type="button" className="secondary danger" disabled={decisionBusy} onClick={() => decideRequest('Rejected')}>Reject request</ActionButton></div>
              </div>
            </div>}
          </section>
        </div>
      </>}
    </dialog>
  </section>;
}
