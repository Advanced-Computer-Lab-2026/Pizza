import { useEffect, useState } from 'react';
import { api } from './api';
import './AdvisingStudentsView.css';

const statusNames = { 'Not Started': 'Not started', ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending', PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice', Deferred: 'Deferred to next installment',
  ReadyToProcess: 'Ready to process' };

function dateLabel(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Not recorded';
}

export default function AdvisingStudentsView({ advisorId, onError }) {
  const [request, setRequest] = useState({ cursor: null, revision: 0 });
  const [result, setResult] = useState(null);
  const key = `${request.revision}:${request.cursor || ''}`;

  useEffect(() => {
    let active = true;
    api('/advising-students' + (request.cursor ? '?cursor=' + encodeURIComponent(request.cursor) : ''))
      .then(data => {
        if (!active) return;
        setResult(current => ({ key, data: { ...data, students: request.cursor
          ? [...(current?.data?.students || []), ...data.students] : data.students }, error: '' }));
      }).catch(err => {
        if (!active) return;
        setResult(current => ({ key, data: request.cursor ? current?.data : null, error: err.message }));
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [key, request.cursor, onError]);

  const loading = result?.key !== key;
  const data = request.cursor || !loading ? result?.data : null;
  return <section className="advising-students" aria-label="Advising students" aria-busy={loading}>
    <div className="list-heading"><h2>All advising students</h2>
      <button type="button" className="secondary" disabled={loading} onClick={() =>
        setRequest(current => ({ cursor: null, revision: current.revision + 1 }))}>Refresh</button>
    </div>
    <p className="muted">Includes students assigned to other advisors. Workflow status is calculated from
      {data?.term ? ` the ${data.term.termCode} schedule` : ' the current term schedule'}; dates use your device’s local time.</p>
    {data && !data.term && <p className="alert error" role="status">No current academic term has been configured, so every workflow is shown as not started.</p>}
    {loading && <p role="status">Loading advising students…</p>}
    {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {data && (!data.students.length ? <div className="empty"><h2>No advising students found</h2>
      <p>Advising students will appear here once they are registered.</p></div> :
      <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Advising student list">
        <table className="student-table">
          <thead><tr><th scope="col">Student ID</th><th scope="col">Full name</th><th scope="col">GUC email</th>
            <th scope="col">Assigned advisor</th><th scope="col">Workflow status</th><th scope="col">Blocking step</th>
            <th scope="col">Last update</th></tr></thead>
          <tbody>{data.students.map(student => <tr key={student.id}>
            <td>{student.studentId}</td>
            <td>{student.fullName}</td>
            <td>{student.email}</td>
            <td>{student.assignedAdvisor ? <>{student.assignedAdvisor.fullName}
              {student.assignedAdvisor.id === advisorId && <span className="you-tag"> (you)</span>}</> : 'Not assigned'}</td>
            <td>{statusNames[student.workflowStatus] || student.workflowStatus}</td>
            <td>{student.blockingStep || 'None'}</td>
            <td><time dateTime={student.lastUpdatedAt || undefined}>{dateLabel(student.lastUpdatedAt)}</time></td>
          </tr>)}</tbody>
        </table>
      </div>)}
    {data?.nextCursor && <button type="button" className="secondary" disabled={loading} onClick={() =>
      setRequest(current => ({ cursor: data.nextCursor, revision: current.revision + 1 }))}>Load more students</button>}
  </section>;
}
