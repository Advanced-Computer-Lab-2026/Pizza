import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { responseText, requestDate } from './studentExitExamView';
import './ExitExams.css';
import './AdvisingDetailModal.css';

export default function StudentExitExamRequests({ onError }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [list, setList] = useState(null);
  const [details, setDetails] = useState(null);
  const detailsDialog = useRef(null);
  const key = `${page}:${revision}`;

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selectedId && !dialog.open) dialog.showModal();
    if (!selectedId && dialog.open) dialog.close();
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    api('/my-exit-exams?page=' + page).then(data => { if (active) setList({ key, data }); }).catch(error => {
      if (active) { setList({ key, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [page, revision, key, onError]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    api('/my-exit-exams/' + encodeURIComponent(selectedId)).then(data => { if (active) setDetails({ key, id: selectedId, data }); }).catch(error => {
      if (active) { setDetails({ key, id: selectedId, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [selectedId, revision, key, onError]);

  const listState = list?.key === key ? list : null;
  const detailState = selectedId && details?.id === selectedId && details?.key === key ? details : null;
  const data = listState?.data;
  const request = detailState?.data?.request;

  return <section className="exit-exams" aria-label="My exit-exam requests" aria-busy={!listState}>
    {!listState && <LoadingIndicator label="Loading your exit-exam requests" />}
    {listState?.error && <p className="alert error" role="alert">{listState.error}</p>}
    {data && <>{data.requests.length ? <div className="exit-exams-scroll"><table className="student-table">
      <thead><tr><th scope="col">Course</th><th scope="col">Status</th><th scope="col">Coordinator response</th><th scope="col">Submitted</th><th scope="col">Details</th></tr></thead>
      <tbody>{data.requests.map(row => <tr key={row.id}>
        <td><strong>{row.course.courseCode || 'Unavailable course'}</strong><br /><span className="muted">{row.course.title}</span></td>
        <td><span data-request-status={row.status}>{row.status}</span></td>
        <td className="exit-exam-note">{responseText(row)}</td>
        <td>{requestDate(row.submittedAt)}</td>
        <td><ActionButton type="button" className="secondary" onClick={() => setSelectedId(row.id)}>View details</ActionButton></td>
      </tr>)}</tbody>
    </table></div> : <p className="empty">No exit-exam requests have been submitted for you.</p>}
      <div className="exit-exam-actions"><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(n => n - 1)}>Previous</ActionButton>
        <span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(n => n + 1)}>Next</ActionButton></div>
    </>}

    <dialog ref={detailsDialog} className="advising-detail-dialog advising-detail-dialog--compact" aria-label="Exit-exam request details"
      onCancel={() => setSelectedId(null)}
      onClick={event => { if (event.target === detailsDialog.current) setSelectedId(null); }}>
      {selectedId && <>
        <header className="advising-dialog-header">
          <div className="advising-dialog-title-wrap">
            <div className="advising-dialog-pills">
              <span className="advising-dialog-type-pill"><Icon name="check" size={12} />Exit exam</span>
              {request?.course?.courseCode && <span className="advising-dialog-code-pill">{request.course.courseCode}</span>}
              {request?.status && <span className="advising-dialog-status" data-status={request.status}>{request.status}</span>}
            </div>
            <h2>{request ? (request.course.title || request.course.courseCode || 'Exit-exam request') : 'Exit-exam request'}</h2>
          </div>
          <div className="advising-dialog-header-actions">
            <ActionButton type="button" className="secondary advising-dialog-refresh" disabled={!detailState} onClick={() => setRevision(n => n + 1)}>
              <Icon name="refresh" size={14} />Refresh
            </ActionButton>
            <ActionButton type="button" className="secondary advising-dialog-close" onClick={() => setSelectedId(null)} aria-label="Close request details">
              <Icon name="close" size={16} />
            </ActionButton>
          </div>
        </header>

        <div className="advising-dialog-body">
          {!detailState && <LoadingIndicator label="Loading exit-exam request details" />}
          {detailState?.error && <p className="alert error" role="alert">{detailState.error}</p>}
          {request && <>
            <dl className="advising-detail-grid">
              <div><dt>Submitted</dt><dd>{requestDate(request.submittedAt)}</dd></div>
              {request.term && <div><dt>Request term</dt><dd>{request.term.termCode} · {request.term.season}</dd></div>}
              <div><dt>Requesting Advisor</dt><dd>{request.advisor?.fullName || 'Not recorded'}
                {request.advisor?.email && <small>{request.advisor.email}</small>}</dd></div>
              {request.resolvedAt && <div className="advising-detail-highlight"><dt>Decision recorded</dt><dd>{requestDate(request.resolvedAt)}<small>{request.coordinator?.fullName || 'Coordinator'}</small></dd></div>}
            </dl>

            <section className="advising-detail-section advising-detail-section--gold">
              <div className="advising-detail-section-head">
                <h3><Icon name="info" size={16} />Advisor’s explanation</h3>
              </div>
              <p className="advising-detail-note-box">{request.reason || 'No explanation was recorded.'}</p>
            </section>

            <section className="advising-detail-section advising-detail-section--emerald">
              <div className="advising-detail-section-head">
                <h3><Icon name="check" size={16} />Coordinator response</h3>
              </div>
              <p className="advising-detail-note-box">{responseText(request)}</p>
            </section>
          </>}
        </div>
      </>}
    </dialog>
  </section>;
}
