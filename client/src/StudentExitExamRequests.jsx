import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { responseText, requestDate } from './studentExitExamView';
import './ExitExams.css';

export default function StudentExitExamRequests({ onBack, onError }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [list, setList] = useState(null);
  const [details, setDetails] = useState(null);
  const key = `${page}:${revision}`;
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

  const current = selectedId ? details?.id === selectedId && details?.key === key ? details : null : list?.key === key ? list : null;
  const loading = !current;
  const request = selectedId ? current?.data?.request : null;
  const data = selectedId ? null : current?.data;

  return <section className="exit-exams" aria-label="My exit-exam requests" aria-busy={loading}>
    <ActionButton type="button" className="text-button" onClick={() => selectedId ? setSelectedId(null) : onBack()}>
      ← {selectedId ? 'Back to my exit-exam requests' : 'Back to home'}
    </ActionButton>
    <div className="list-heading"><h2>My exit-exam requests</h2><ActionButton type="button" className="secondary" disabled={loading}
      onClick={() => setRevision(n => n + 1)}>Refresh status</ActionButton></div>
    <p className="muted">Exit-exam requests submitted for you by an Advisor, with their status and the Coordinator’s response. This page is read-only.</p>
    {loading && <LoadingIndicator label="Loading your exit-exam requests" />}
    {current?.error && <p className="alert error" role="alert">{current.error}</p>}
    {request && <section className="profile-card">
      <h3>{request.course.courseCode || 'Unavailable course'} · {request.course.title || 'Course details unavailable'}</h3>
      <dl className="details">
        <div><dt>Status</dt><dd>{request.status}</dd></div>
        <div><dt>Coordinator response</dt><dd className="exit-exam-note">{responseText(request)}</dd></div>
        <div><dt>Submitted</dt><dd>{requestDate(request.submittedAt)}</dd></div>
        {request.term && <div><dt>Request term</dt><dd>{request.term.termCode} · {request.term.season}</dd></div>}
        <div><dt>Requesting Advisor</dt><dd>{request.advisor?.fullName || 'Not recorded'}
          {request.advisor?.email && <><br /><a href={'mailto:' + request.advisor.email}>{request.advisor.email}</a></>}</dd></div>
        <div><dt>Advisor’s explanation</dt><dd className="exit-exam-note">{request.reason || 'No explanation was recorded.'}</dd></div>
        {request.resolvedAt && <div><dt>Decision recorded</dt><dd>{requestDate(request.resolvedAt)} · {request.coordinator?.fullName || 'Coordinator'}</dd></div>}
      </dl>
    </section>}
    {data && <>{data.requests.length ? <div className="exit-exams-scroll"><table className="student-table">
      <thead><tr><th scope="col">Course</th><th scope="col">Status</th><th scope="col">Coordinator response</th><th scope="col">Submitted</th><th scope="col">Details</th></tr></thead>
      <tbody>{data.requests.map(row => <tr key={row.id}>
        <td>{row.course.courseCode || 'Unavailable course'}<br /><span className="muted">{row.course.title}</span></td>
        <td>{row.status}</td><td className="exit-exam-note">{responseText(row)}</td><td>{requestDate(row.submittedAt)}</td>
        <td><ActionButton type="button" className="secondary" onClick={() => setSelectedId(row.id)}>View details</ActionButton></td>
      </tr>)}</tbody>
    </table></div> : <p>No exit-exam requests have been submitted for you.</p>}
      <div className="exit-exam-actions"><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(n => n - 1)}>Previous</ActionButton>
        <span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(n => n + 1)}>Next</ActionButton></div>
    </>}
  </section>;
}
