import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { slotChangeStatusInfo, formatDateTime } from './slotChangeRequestFormat';
import {
  scopeText, summaryText, studentName, studentMeta, courseLabel, currentGroupLabel, advisorLabel, pageRange
} from './slotChangeReviewFormat';
import './SlotChangeReview.css';

// REQ 43: Advisors see slot-change requests from their assigned advising students; Coordinators see all.
// Read only. Searching, filtering and opening a request are separate requirements (REQ 44-46).
export default function SlotChangeReviewList({ role, onError }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const requestKey = `${page}:${revision}`;

  useEffect(() => {
    let active = true;
    api(`/schedules/slot-change-requests?page=${page}`).then(data => {
      if (active) setResult({ key: requestKey, data, error: '' });
    }).catch(err => {
      if (!active) return;
      setResult({ key: requestKey, data: null, error: err.message });
      if (err.status === 401) onError?.(err);
    });
    return () => { active = false; };
  }, [page, requestKey, onError]);

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const loading = result?.key !== requestKey;
  const data = result?.data;
  const requests = data?.requests || [];
  const showAdvisor = role === 'Coordinator';

  return <section className="slot-change-review" aria-label="Slot-change requests list" aria-busy={loading}>
    <div className="slot-change-review-heading">
      <p className="muted">{scopeText(role)}</p>
      <ActionButton type="button" className="secondary" onClick={refresh} disabled={loading}>Refresh list</ActionButton>
    </div>

    {loading && <p role="status">Loading slot-change requests…</p>}
    {!loading && result?.error && <div className="alert error" role="alert">{result.error}{' '}
      <ActionButton type="button" className="secondary" onClick={refresh}>Try again</ActionButton></div>}

    {!loading && data && requests.length === 0 && <div className="empty slot-change-review-empty" role="status">
      <strong>{page > 1 ? 'No more requests on this page.' : 'No slot-change requests yet'}</strong>
      <p>{page > 1 ? 'Go back to the previous page.' : data.message ||
        'Advising students submit these from their weekly schedule while it is Ready for Student Review.'}</p>
      {page > 1 && <ActionButton type="button" className="secondary" onClick={() => setPage(1)}>Back to first page</ActionButton>}
    </div>}

    {!loading && requests.length > 0 && <>
      <p className="slot-change-review-summary" role="status"><strong>{summaryText(data)}</strong> <span className="muted">· {pageRange(data)}</span></p>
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
          </tr></thead>
          <tbody>{requests.map(request => <tr key={request.id} className={request.status === 'Pending' ? 'is-pending' : undefined}>
            <td><strong>{studentName(request.student)}</strong><span className="cell-meta">{studentMeta(request.student)}</span></td>
            <td>{courseLabel(request)}<span className="cell-meta">{request.componentType}</span></td>
            <td>{currentGroupLabel(request)}</td>
            <td className="slot-change-note">{request.preferenceNote || <span className="muted">None</span>}</td>
            <td><span className={`badge ${slotChangeStatusInfo[request.status]?.badge || 'badge-status-neutral'}`}>{request.status}</span></td>
            <td>{formatDateTime(request.submittedAt) || 'Not recorded'}</td>
            {showAdvisor && <td>{advisorLabel(request.advisor)}{request.advisor?.email && <span className="cell-meta">{request.advisor.email}</span>}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </>}

    {!loading && data && (page > 1 || data.hasMore) && <div className="draft-actions slot-change-review-pages">
      <ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous page</ActionButton>
      <span>Page {page}</span>
      <ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</ActionButton>
    </div>}
  </section>;
}
