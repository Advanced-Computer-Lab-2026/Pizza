import LoadingIndicator from './ui/LoadingIndicator';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { localDateLabel, pendingWorkViewState, requestTypeLabel, workflowStatusLabel } from './pendingWorkDashboardState';
import './PendingWorkDashboard.css';

const AUTO_REFRESH_MS = 30_000;

function mergeSubmittedGraduationPlans(dashboard, submittedPlans) {
  if (!dashboard) return dashboard;
  const plans = (submittedPlans || []).filter(plan => plan?.status === 'Submitted');
  if (!plans.length) return dashboard;

  const studentById = new Map();
  const studentByCode = new Map();
  for (const group of dashboard.studentGroups || []) {
    for (const student of group.students || []) {
      if (student.id) studentById.set(student.id, student);
      if (student.studentId) studentByCode.set(student.studentId, student);
    }
  }

  const planGroups = new Map();
  for (const plan of plans) {
    const matched = studentById.get(plan.student?.id) || studentByCode.get(plan.student?.studentId);
    const advisor = matched?.assignedAdvisor || (plan.advisor ? { id: plan.advisor.id || '', fullName: plan.advisor.fullName } : null);
    const student = matched || {
      id: plan.student?.id || '',
      studentId: plan.student?.studentId || '',
      fullName: plan.student?.fullName || plan.student?.user?.fullName || null,
      studentType: 'Advising',
      assignedAdvisor: advisor
    };
    const key = `Advising\u0000GraduationPlan\u0000${advisor?.id || ''}`;
    if (!planGroups.has(key)) {
      planGroups.set(key, {
        studentType: 'Advising',
        requestType: 'GraduationPlan',
        advisor,
        requests: []
      });
    }
    planGroups.get(key).requests.push({
      student,
      request: {
        id: `grad-plan-${plan.id}`,
        requestType: 'GraduationPlan',
        status: plan.status,
        submittedAt: plan.submittedAt || null,
        courseCount: Number.isFinite(plan.courseCount) ? plan.courseCount : null
      }
    });
  }

  const combinedGroups = [...(dashboard.requestGroups || []), ...planGroups.values()].sort(
    (a, b) =>
      a.studentType.localeCompare(b.studentType) ||
      a.requestType.localeCompare(b.requestType) ||
      (a.advisor?.fullName || '').localeCompare(b.advisor?.fullName || '')
  );

  return {
    ...dashboard,
    requestGroups: combinedGroups,
    totals: {
      ...dashboard.totals,
      requests: (dashboard.totals?.requests || 0) + plans.length
    }
  };
}

export default function PendingWorkDashboard({ onNavigate }) {
  const [result, setResult] = useState({ data: null, loading: true, error: '', updatedAt: null });
  const inFlight = useRef(false);
  const mounted = useRef(true);

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!silent) {
      setResult(current => ({ ...current, loading: true, error: '' }));
    }
    try {
      const [dashboard, submitted] = await Promise.all([
        api('/pending-work-dashboard'),
        api('/submitted-graduation-plans?status=Submitted').catch(() => ({ plans: [] }))
      ]);
      if (!mounted.current) return;
      const merged = mergeSubmittedGraduationPlans(dashboard, submitted?.plans);
      setResult({ data: merged, loading: false, error: '', updatedAt: new Date() });
    } catch (error) {
      if (!mounted.current) return;
      setResult(current => ({ ...current, loading: false, error: error.message }));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    loadDashboard();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') loadDashboard({ silent: true });
    };
    const handleFocus = () => loadDashboard({ silent: true });

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadDashboard({ silent: true });
    }, AUTO_REFRESH_MS);

    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(interval);
    };
  }, [loadDashboard]);

  const refreshDashboard = () => loadDashboard({ silent: false });

  const view = pendingWorkViewState(result);
  return <section className="pending-work-dashboard" aria-label="Coordinator pending-work dashboard" aria-busy={result.loading}>
    <header className="pending-work-heading">
      <div><h2>Pending work</h2><p>Current-term student status, blockers, and requests.</p></div>
      <div className="pending-work-tools">
        {result.data?.term && <p className="pending-work-term" role="status">{result.data.term.season} {result.data.term.year} · {result.data.term.termCode}</p>}
        {result.updatedAt && <span className="pending-work-updated" title="Automatically refreshes every 30 seconds and when returning to this tab">
          Updated {result.updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>}
        <ActionButton type="button" className="secondary" icon="refresh" disabled={result.loading}
          onClick={refreshDashboard}>{result.loading ? 'Refreshing…' : 'Refresh'}</ActionButton>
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
          <div className="pending-work-section-head">
            <h3 id="pending-work-requests-title">Requests awaiting action and completed group swaps</h3>
            {onNavigate && <ActionButton type="button" className="secondary" icon="inbox" onClick={() => onNavigate('advisingRequests')}>
              Review requests
            </ActionButton>}
          </div>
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
                  {Number.isFinite(request.courseCount) && <span>{request.courseCount} {request.courseCount === 1 ? 'planned course' : 'planned courses'}</span>}
                </div><time dateTime={request.submittedAt || undefined}>Submitted {localDateLabel(request.submittedAt)}</time>
              </li>)}</ul>
            </section>)}
        </section>
      </>}
    </div>
  </section>;
}
