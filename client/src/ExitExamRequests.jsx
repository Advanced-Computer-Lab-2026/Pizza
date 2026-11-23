import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { exitDecisionBody } from './exitExamForm';
import './ExitExams.css';

const date = value => value ? new Date(value).toLocaleString('en-GB') : 'Not recorded';

export default function ExitExamRequests({ role, studentId, onBack, onError, refreshKey = 0 }) {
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
  const key = `${page}:${revision}:${refreshKey}`;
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
  const loading = selected ? details?.id !== selected || details?.key !== key : result?.key !== key;
  const request = !loading && selected ? details?.data?.request : null;
  const data = !selected && !loading ? result?.data : null;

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

  return <section className="exit-exams" aria-label="Exit-exam requests" aria-busy={busy || loading}>
    {(selected || onBack) && <ActionButton type="button" className="text-button" disabled={busy} onClick={async () => {
      if (selected && note.trim() && !await askToConfirm('Discard the response note you have not submitted?', { title: 'Unsubmitted decision', destructive: true, confirmLabel: 'Discard note' })) return;
      setError(''); setNotice(''); setNote('');
      if (selected) setSelected(null); else onBack();
    }}>← {selected ? 'Back to exit-exam requests' : 'Back to home'}</ActionButton>}
    <div className="list-heading"><h2>{role === 'Coordinator' ? 'Review exit-exam requests' : 'Exit-exam requests I submitted'}</h2>
      <ActionButton type="button" className="secondary" disabled={busy || loading} onClick={() => { setError(''); setRevision(n => n + 1); }}>Refresh requests</ActionButton></div>
    <p className="muted">{role === 'Coordinator' ? 'Review the Advisor’s explanation and provide a response note when approving or rejecting a pending request.' : 'Only requests submitted by your account are shown.'}</p>
    {(error || (!loading && (selected ? details?.error : result?.error))) && <p className="alert error" role="alert">{error || (selected ? details?.error : result?.error)}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {loading && <LoadingIndicator label="Loading exit-exam requests" />}
    {request && <section className="profile-card">
      <h3>{request.course.courseCode || 'Unavailable course'} · {request.course.title}</h3>
      <dl className="details">
        <div><dt>Student</dt><dd>{request.student.studentId} · {request.student.fullName}</dd></div>
        <div><dt>Requesting Advisor</dt><dd>{request.advisor.fullName}<br />{request.advisor.email}</dd></div>
        <div><dt>Status</dt><dd><span data-request-status={request.status}>{request.status}</span></dd></div>
        <div><dt>Submitted</dt><dd>{date(request.submittedAt)}</dd></div>
        <div><dt>Advisor’s explanation</dt><dd className="exit-exam-note">{request.reason}</dd></div>
        <div><dt>Coordinator response</dt><dd className="exit-exam-note">{request.responseNote || 'Awaiting decision.'}</dd></div>
        {request.resolvedAt && <div><dt>Decision recorded</dt><dd>{date(request.resolvedAt)} · {request.resolvedBy?.fullName}</dd></div>}
      </dl>
      {role === 'Coordinator' && request.status === 'Pending' && <div className="exit-exam-form">
        <label>Response note<textarea required maxLength={2000} value={note} disabled={busy} onChange={event => setNote(event.target.value)} /></label>
        <div className="exit-exam-actions">
          <ActionButton type="button" className="primary" disabled={busy || !note.trim()} onClick={() => decide('Approved')}>Approve exit exam</ActionButton>
          <ActionButton type="button" className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject exit exam</ActionButton>
        </div>
      </div>}
    </section>}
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
  </section>;
}
