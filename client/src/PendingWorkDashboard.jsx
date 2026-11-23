import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { localDateLabel, pendingWorkViewState, requestTypeLabel, workflowStatusLabel } from './pendingWorkDashboardState';
import './PendingWorkDashboard.css';

export default function PendingWorkDashboard() {
  const [result, setResult] = useState({ data: null, loading: true, error: '' });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    api('/pending-work-dashboard').then(data => {
      if (active) setResult({ data, loading: false, error: '' });
    }).catch(error => {
      if (active) setResult(current => ({ ...current, loading: false, error: error.message }));
    });
    return () => { active = false; };
  }, [refresh]);

  const refreshDashboard = () => {
    setResult(current => ({ ...current, loading: true, error: '' }));
    setRefresh(value => value + 1);
  };

  const view = pendingWorkViewState(result);
  return <section className="pending-work-dashboard" aria-label="Coordinator pending-work dashboard" aria-busy={result.loading}>
    <header className="pending-work-heading">
      <div><h2>Pending work</h2><p>Current-term student status, blockers, and requests.</p></div>
      <div className="pending-work-tools">
        {result.data?.term && <p className="pending-work-term" role="status">{result.data.term.season} {result.data.term.year} · {result.data.term.termCode}</p>}
        <ActionButton type="button" className="secondary" disabled={result.loading}
          onClick={refreshDashboard}>Refresh</ActionButton>
      </div>
    </header>
    <div className="pending-work-body">
      {result.loading && !result.data && <LoadingIndicator label="Loading pending work" />}
      {view === 'error' && <div className="alert error" role="alert"><p>{result.error}</p>
        <ActionButton type="button" className="secondary" onClick={refreshDashboard}>Try again</ActionButton></div>}
      {view === 'empty' && !result.loading && <div className="empty"><h3>No students found</h3><p>Student workflow information will appear here when students are registered.</p></div>}
      {result.data && result.error && <p className="alert error" role="alert">Refresh failed: {result.error}</p>}
      {result.data && <>
        <div className="pending-work-counts" aria-label="Dashboard totals">
          <div className="pending-work-count">
            <span className="pending-work-count-icon"><Icon name="people" size={20} /></span>
            <div><strong>{result.data.totals.students}</strong><span>Students</span></div>
          </div>
          <div className="pending-work-count">
            <span className="pending-work-count-icon"><Icon name="swap" size={20} /></span>
            <div><strong>{result.data.totals.requests}</strong><span>Open or completed requests</span></div>
          </div>
        </div>
        <section aria-labelledby="pending-work-students-title">
          <h3 id="pending-work-students-title">All students</h3>
          {!result.data.studentGroups.length ? <p className="muted">No student records were returned.</p> :
            result.data.studentGroups.map(group => <section className="pending-work-group" key={`${group.studentType}:${group.advisor?.id || 'unassigned'}`}>
              <h4>{group.studentType} students <span className="muted">· {group.advisor?.fullName || 'No assigned Advisor'}</span></h4>
              <div className="pending-work-table-scroll" tabIndex={0} role="region" aria-label={`${group.studentType} students assigned to ${group.advisor?.fullName || 'no Advisor'}`}>
                <table><thead><tr><th scope="col">Student ID</th><th scope="col">Student</th><th scope="col">Workflow status</th><th scope="col">Blocking step</th><th scope="col">Last update</th></tr></thead>
                  <tbody>{group.students.map(student => <tr key={student.id}>
                    <td>{student.studentId}</td><td><strong>{student.fullName || 'Name unavailable'}</strong><br /><span className="muted">{student.email || ''}</span></td>
                    <td>{workflowStatusLabel(student.workflowStatus)}</td><td>{student.blockingStep || 'None'}</td>
                    <td><time dateTime={student.lastUpdatedAt || undefined}>{localDateLabel(student.lastUpdatedAt)}</time></td>
                  </tr>)}</tbody>
                </table>
              </div>
            </section>)}
        </section>
        <section aria-labelledby="pending-work-requests-title">
          <h3 id="pending-work-requests-title">Requests awaiting action and completed group swaps</h3>
          {!result.data.requestGroups.length ? <div className="empty"><h4>No requests to review</h4><p>There are no open or completed group swaps or advising requests awaiting action.</p></div> :
            result.data.requestGroups.map(group => <section className="pending-work-group" key={`${group.studentType}:${group.requestType}:${group.advisor?.id || 'unassigned'}`}>
              <h4>{group.studentType} · {requestTypeLabel(group.requestType)} · {group.advisor?.fullName || 'No assigned Advisor'}</h4>
              <ul className="pending-work-requests">{group.requests.map(({ student, request }) => <li key={request.id}>
                <div><strong>{student.fullName || 'Name unavailable'} ({student.studentId || 'ID unavailable'})</strong>
                  <div className="pending-work-request-type"><span>{requestTypeLabel(request.requestType)}</span><span>{request.status}</span></div>
                  {request.term && <span>{request.term.termCode} · {request.term.season} {request.term.year}</span>}
                  {request.currentGroup && <span>Current group: {request.currentGroup}</span>}
                  {request.desiredGroups?.length > 0 && <span>Requested groups: {request.desiredGroups.join(', ')}</span>}
                  {request.course && <span>{request.course.courseCode} — {request.course.title}</span>}
                  {request.courses?.filter(course => course.courseCode).map(course => <span key={course.courseCode}>{course.courseCode} — {course.title}{course.hours !== null ? ` · ${course.hours} hours` : ''}</span>)}
                  {request.componentType && <span>{request.componentType}</span>}
                  {request.settlementStatus && <span>Settlement: {request.settlementStatus}</span>}
                </div><time dateTime={request.submittedAt || undefined}>Submitted {localDateLabel(request.submittedAt)}</time>
              </li>)}</ul>
            </section>)}
        </section>
      </>}
    </div>
  </section>;
}
