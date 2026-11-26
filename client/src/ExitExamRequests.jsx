import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { exitDecisionBody } from './exitExamForm';
import './ExitExams.css';
import './AdvisingDetailModal.css';

const date = value => value ? new Date(value).toLocaleString('en-GB') : 'Not recorded';

export default function ExitExamRequests({ role, studentId, onError, refreshKey = 0 }) {
  const path = '/exit-exams' + (studentId ? '/students/' + encodeURIComponent(studentId) + '/requests' : '');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [details, setDetails] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const detailsDialog = useRef(null);
  const key = `${page}:${revision}:${refreshKey}`;

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  useEffect(() => {
    let active = true;
    api(path + '?page=' + page).then(data => { if (active) setResult({ key, data }); }).catch(err => {
      if (active) { setResult({ key, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [path, page, revision, refreshKey, key, onError]);
  useEffect(() => {
    if (!selected) return undefined;
    let active = true;
    api('/exit-exams/' + encodeURIComponent(selected)).then(data => { if (active) setDetails({ key, id: selected, data }); }).catch(err => {
      if (active) { setDetails({ key, id: selected, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [selected, revision, key, onError]);
  const listLoading = result?.key !== key;
  const detailLoading = Boolean(selected && (details?.id !== selected || details?.key !== key));
  const request = !detailLoading && selected ? details?.data?.request : null;
  const data = !listLoading ? result?.data : null;

  async function closeDetails() {
    if (busy) return;
    if (note.trim() && !await askToConfirm('Discard the response note you have not submitted?', { title: 'Unsubmitted decision', destructive: true, confirmLabel: 'Discard note' })) return;
    setError(''); setNotice(''); setNote('');
    setSelected(null);
  }

  async function decide(status) {
    if (!await askToConfirm(`${status === 'Approved' ? 'Approve' : 'Reject'} the exit-exam request for ${request.course.courseCode} (${request.student.studentId})?`, {
      title: 'Decide exit-exam request', confirmLabel: status === 'Approved' ? 'Approve request' : 'Reject request'
    })) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await api(`/exit-exams/${encodeURIComponent(request.id)}/decision`, { method: 'POST', body: exitDecisionBody(request, status, note) });
      setNotice(response.message); setNote(''); setRevision(n => n + 1);
    } catch (err) { setError(err.message); if (err.status === 401) onError(err); }
    finally { setBusy(false); }
  }

  return <section className="exit-exams" aria-label="Exit-exam requests" aria-busy={busy || listLoading}>
    {!listLoading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {listLoading && <LoadingIndicator label="Loading exit-exam requests" />}
    {data && <>{data.requests.length ? <div className="exit-exams-scroll" tabIndex={0} role="region" aria-label="Exit-exam requests table"><table className="student-table">
      <thead><tr><th scope="col">Student</th><th scope="col">Course</th><th scope="col">Advisor</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Details</th></tr></thead>
      <tbody>{data.requests.map(row => <tr key={row.id}>
        <td>{row.student.studentId}</td><td>{row.course.courseCode}</td><td>{row.advisor.fullName}</td><td><span data-request-status={row.status}>{row.status}</span></td><td>{date(row.submittedAt)}</td>
        <td><ActionButton type="button" className="secondary" onClick={() => { setSelected(row.id); setNote(''); setError(''); setNotice(''); }}>Open request</ActionButton></td>
      </tr>)}</tbody>
    </table></div> : <p>No exit-exam requests to display.</p>}
      <div className="exit-exam-actions"><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(n => n - 1)}>Previous</ActionButton>
        <span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(n => n + 1)}>Next</ActionButton></div>
    </>}

    <dialog ref={detailsDialog} className="advising-detail-dialog advising-detail-dialog--compact" aria-label="Exit-exam request details"
      onCancel={event => { event.preventDefault(); closeDetails(); }}
      onClick={event => { if (event.target === detailsDialog.current) closeDetails(); }}>
      {selected && <>
        <header className="advising-dialog-header">
          <div className="advising-dialog-title-wrap">
            <div className="advising-dialog-pills">
              <span className="advising-dialog-type-pill"><Icon name="check" size={12} />Exit exam</span>
              {request?.course?.courseCode && <span className="advising-dialog-code-pill">{request.course.courseCode}</span>}
              {request?.status && <span className="advising-dialog-status" data-status={request.status}>{request.status}</span>}
            </div>
            <h2>
              <span>{request ? (request.course.title || request.course.courseCode || 'Exit-exam request') : 'Exit-exam request'}</span>
              {request?.student?.studentId && <span className="advising-dialog-student-id">{request.student.studentId}</span>}
            </h2>
          </div>
          <div className="advising-dialog-header-actions">
            <ActionButton type="button" className="secondary advising-dialog-close" disabled={busy} onClick={closeDetails} aria-label="Close request details">
              <Icon name="close" size={16} />
            </ActionButton>
          </div>
        </header>

        <div className="advising-dialog-body">
          {(error || (!detailLoading && details?.error)) && <p className="alert error" role="alert">{error || details?.error}</p>}
          {notice && <p className="alert success" role="status">{notice}</p>}
          {detailLoading && <LoadingIndicator label="Loading exit-exam request details" />}
          {request && <>
            <dl className="advising-detail-grid">
              <div><dt>Student</dt><dd>{request.student.fullName || request.student.studentId}<small>{request.student.studentId}</small></dd></div>
              <div><dt>Requesting Advisor</dt><dd>{request.advisor.fullName}<small>{request.advisor.email}</small></dd></div>
              <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
              {request.resolvedAt && <div className="advising-detail-highlight"><dt>Decision recorded</dt><dd>{date(request.resolvedAt)}{request.resolvedBy?.fullName && <small>{request.resolvedBy.fullName}</small>}</dd></div>}
            </dl>

            <section className="advising-detail-section advising-detail-section--gold">
              <div className="advising-detail-section-head">
                <h3><Icon name="info" size={16} />Advisor’s explanation</h3>
              </div>
              <p className="advising-detail-note-box">{request.reason}</p>
            </section>

            <section className="advising-detail-section advising-detail-section--emerald">
              <div className="advising-detail-section-head">
                <h3><Icon name="check" size={16} />Coordinator response</h3>
              </div>
              <p className="advising-detail-note-box">{request.responseNote || 'Awaiting decision.'}</p>
            </section>

            {role === 'Coordinator' && request.status === 'Pending' && <section className="advising-decision-panel">
              <h3><Icon name="edit" size={16} />Record decision</h3>
              <label>Response note
                <textarea required maxLength={2000} value={note} disabled={busy} onChange={event => setNote(event.target.value)} placeholder="Explain why this exit-exam request is approved or rejected..." />
              </label>
              <div className="advising-decision-actions">
                <ActionButton type="button" className="primary" disabled={busy || !note.trim()} onClick={() => decide('Approved')}>Approve exit exam</ActionButton>
                <ActionButton type="button" className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject exit exam</ActionButton>
              </div>
            </section>}
          </>}
        </div>
      </>}
    </dialog>
  </section>;
}
