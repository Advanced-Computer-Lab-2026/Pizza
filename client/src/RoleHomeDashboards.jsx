import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { egp } from './extraHoursRequest';
import './AdminHomeDashboard.css';

const PREVIEW_LIMIT = 5;

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || parts[0][1] || '')).toUpperCase();
}

export function AdvisorHomeDashboard({ advisorId, onNavigate, onError }) {
  const [state, setState] = useState({
    loading: true,
    students: [],
    studentsHasMore: false,
    pendingRequests: [],
  });

  useEffect(() => {
    let active = true;
    const studentsUrl = advisorId
      ? `/advising-students?advisor=${encodeURIComponent(advisorId)}`
      : '/advising-students';
    Promise.allSettled([
      api(studentsUrl),
      api('/schedules/slot-change-requests?page=1&status=Pending'),
      api('/schedules/advising-requests?type=MandatoryRemoval&page=1&status=Pending'),
      api('/schedules/extra-hours-requests?page=1&decision=Pending'),
      api('/exit-exams?page=1'),
      api('/submitted-graduation-plans?page=1'),
    ]).then(([studentsRes, slotRes, removalRes, extraRes, exitRes, planRes]) => {
      if (!active) return;
      for (const res of [studentsRes, slotRes, removalRes, extraRes, exitRes, planRes]) {
        if (res.status === 'rejected' && res.reason?.status === 401) {
          onError?.(res.reason);
          return;
        }
      }

      const students = studentsRes.status === 'fulfilled' ? (studentsRes.value?.students || []) : [];
      const studentsHasMore = studentsRes.status === 'fulfilled' ? Boolean(studentsRes.value?.nextCursor) : false;

      const slots = (slotRes.status === 'fulfilled' ? (slotRes.value?.requests || []) : [])
        .filter(r => r.status === 'Pending')
        .map(r => ({
          id: `slot-${r.id || r._id}`,
          kind: 'Slot change',
          kindKey: 'slot',
          studentName: r.student?.fullName || r.student?.user?.fullName || r.student?.studentId || 'Student',
          studentId: r.student?.studentId || '',
          detail: [r.course?.courseCode, r.componentType].filter(Boolean).join(' · '),
          submittedAt: r.submittedAt,
        }));

      const removals = (removalRes.status === 'fulfilled' ? (removalRes.value?.requests || []) : [])
        .filter(r => r.status === 'Pending')
        .map(r => ({
          id: `rem-${r._id}`,
          kind: 'Course removal',
          kindKey: 'removal',
          studentName: r.student?.user?.fullName || r.student?.fullName || r.student?.studentId || 'Student',
          studentId: r.student?.studentId || '',
          detail: r.course?.courseCode || (r.totalHours ? `${r.totalHours} hrs` : ''),
          submittedAt: r.submittedAt,
        }));

      const extras = (extraRes.status === 'fulfilled' ? (extraRes.value?.requests || []) : [])
        .filter(r => r.coordinatorDecision === 'Pending' && r.status !== 'Withdrawn')
        .map(r => ({
          id: `ext-${r._id}`,
          kind: 'Extra hours',
          kindKey: 'extra',
          studentName: r.student?.user?.fullName || r.student?.fullName || r.student?.studentId || 'Student',
          studentId: r.student?.studentId || '',
          detail: `${r.totalHours || 0} hrs · ${egp(r.totalCost || 0)}`,
          submittedAt: r.submittedAt,
        }));

      const exits = (exitRes.status === 'fulfilled' ? (exitRes.value?.requests || []) : [])
        .filter(r => r.status === 'Pending')
        .map(r => ({
          id: `exit-${r.id || r._id}`,
          kind: 'Exit exam',
          kindKey: 'exit',
          studentName: r.student?.fullName || r.student?.studentId || 'Student',
          studentId: r.student?.studentId || '',
          detail: r.course?.courseCode || '',
          submittedAt: r.submittedAt,
        }));

      const plans = (planRes.status === 'fulfilled' ? (planRes.value?.plans || []) : [])
        .filter(p => p.status === 'Submitted')
        .map(p => ({
          id: `plan-${p.id || p._id}`,
          kind: 'Graduation plan',
          kindKey: 'plan',
          studentName: p.student?.fullName || p.student?.user?.fullName || p.student?.studentId || 'Student',
          studentId: p.student?.studentId || '',
          detail: p.courseCount != null ? `${p.courseCount} courses` : 'Awaiting decision',
          submittedAt: p.submittedAt,
        }));

      const pendingRequests = [...slots, ...removals, ...extras, ...exits, ...plans]
        .sort((a, b) => new Date(b.submittedAt || 0) - new Date(a.submittedAt || 0));

      setState({
        loading: false,
        students,
        studentsHasMore,
        pendingRequests,
      });
    });
    return () => { active = false; };
  }, [advisorId, onError]);

  const previewStudents = state.students.slice(0, PREVIEW_LIMIT);
  const previewPending = state.pendingRequests.slice(0, PREVIEW_LIMIT);
  const schedulesNeedingWork = state.students.filter(s => !['Processed', 'Final', 'Approved'].includes(s.scheduleStatus)).length;

  return <div className="admin-home-dash" aria-label="Advisor overview" aria-busy={state.loading}>
    <div className="admin-kpi-grid" role="list" aria-label="Advisor metrics">
      <button type="button" className="admin-kpi-card admin-kpi-card--schwarz" onClick={() => onNavigate('advisingStudents')}>
        <span className="admin-kpi-icon"><Icon name="people" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.students.length}{!state.loading && state.studentsHasMore ? '+' : ''}</strong>
          <span>My Assigned Students</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--rot" onClick={() => onNavigate('advisingRequests')}>
        <span className="admin-kpi-icon"><Icon name="clock" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.pendingRequests.length}</strong>
          <span>Pending Requests</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--gold" onClick={() => onNavigate('advisingStudents')}>
        <span className="admin-kpi-icon"><Icon name="calendar" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : schedulesNeedingWork}</strong>
          <span>Schedules In Progress</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>
    </div>

    <div className="admin-preview-grid">
      <section className="admin-preview-card admin-preview-card--students" aria-labelledby="advisor-students-preview-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--rot"><Icon name="people" size={18} /></span>
            <div>
              <h3 id="advisor-students-preview-title">Advising Students</h3>
              <p>Quick snapshot of your assigned students</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('advisingStudents')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading advising students" /> : !previewStudents.length ? (
          <p className="admin-preview-empty">No advising students assigned yet.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewStudents.map((student, index) => {
              const name = student.fullName || student.user?.fullName || student.studentId || 'Student';
              return <li key={student.id || student._id || student.studentId || index} style={{ '--row-i': index }}>
                <button type="button" className="admin-preview-row" onClick={() => onNavigate('advisingStudents')}>
                  <span className="admin-row-avatar admin-row-avatar--rot">{initials(name)}</span>
                  <div className="admin-row-main">
                    <strong>{name}</strong>
                    <span className="admin-row-sub">
                      {student.studentId && <span className="admin-id-chip">{student.studentId}</span>}
                      {student.major && <span>{student.major}</span>}
                    </span>
                  </div>
                  <div className="admin-row-tags">
                    {student.scheduleStatus && <span className="admin-type-pill" data-type="Advising">{student.scheduleStatus}</span>}
                  </div>
                </button>
              </li>;
            })}
          </ul>
        )}
      </section>

      <section className="admin-preview-card admin-preview-card--advisors" aria-labelledby="advisor-pending-requests-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--gold"><Icon name="clock" size={18} /></span>
            <div>
              <h3 id="advisor-pending-requests-title">Pending Advising Requests</h3>
              <p>{state.loading ? 'Loading pending items...' : `${state.pendingRequests.length} pending across all request types`}</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('advisingRequests')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading pending advising requests" /> : !previewPending.length ? (
          <p className="admin-preview-empty">No pending advising requests right now.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewPending.map((item, index) => <li key={item.id} style={{ '--row-i': index }}>
              <button type="button" className="admin-preview-row" onClick={() => onNavigate('advisingRequests')}>
                <span className="admin-row-avatar admin-row-avatar--gold">{initials(item.studentName)}</span>
                <div className="admin-row-main">
                  <strong>{item.studentName}</strong>
                  <span className="admin-row-sub">
                    {item.studentId && <span className="admin-id-chip">{item.studentId}</span>}
                    {item.detail && <span>{item.detail}</span>}
                  </span>
                </div>
                <div className="admin-row-tags">
                  <span className="admin-kind-pill" data-kind={item.kindKey}>{item.kind}</span>
                </div>
              </button>
            </li>)}
          </ul>
        )}
      </section>
    </div>
  </div>;
}

export function AdvisingStudentHomeDashboard({ scheduleStatus, onNavigate, onError }) {
  const [state, setState] = useState({
    loading: true,
    walletBalance: null,
    planStatus: '',
    exitExams: [],
    extraHours: [],
  });

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api('/wallet/me'),
      api('/my-graduation-plan'),
      api('/my-exit-exams?page=1'),
      api('/schedules/extra-hours-requests?page=1'),
    ]).then(([walletRes, planRes, exitRes, extraRes]) => {
      if (!active) return;
      for (const res of [walletRes, planRes, exitRes, extraRes]) {
        if (res.status === 'rejected' && res.reason?.status === 401) {
          onError?.(res.reason);
          return;
        }
      }
      const walletBalance = walletRes.status === 'fulfilled' ? (walletRes.value?.balance ?? walletRes.value?.wallet?.balance ?? 0) : null;
      const planStatus = planRes.status === 'fulfilled' ? (planRes.value?.plan?.status || 'None') : 'None';
      const exitExams = exitRes.status === 'fulfilled' ? (exitRes.value?.requests || []) : [];
      const extraHours = extraRes.status === 'fulfilled' ? (extraRes.value?.requests || []) : [];
      setState({
        loading: false,
        walletBalance,
        planStatus,
        exitExams,
        extraHours,
      });
    });
    return () => { active = false; };
  }, [onError]);

  const previewExits = state.exitExams.slice(0, PREVIEW_LIMIT);
  const previewExtra = state.extraHours.slice(0, PREVIEW_LIMIT);

  return <div className="admin-home-dash" aria-label="Student overview" aria-busy={state.loading}>
    <div className="admin-kpi-grid" role="list" aria-label="Student metrics">
      <button type="button" className="admin-kpi-card admin-kpi-card--schwarz" onClick={() => onNavigate('wallet')}>
        <span className="admin-kpi-icon"><Icon name="wallet" size={20} /></span>
        <div>
          <strong>{state.loading || state.walletBalance === null ? '—' : egp(state.walletBalance)}</strong>
          <span>Wallet Balance</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--rot" onClick={() => onNavigate('weeklySchedule')}>
        <span className="admin-kpi-icon"><Icon name="calendar" size={20} /></span>
        <div>
          <strong>{scheduleStatus || 'Pending'}</strong>
          <span>Weekly Schedule</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--gold" onClick={() => onNavigate('myGraduationPlan')}>
        <span className="admin-kpi-icon"><Icon name="book" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.planStatus}</strong>
          <span>Graduation Plan</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>
    </div>

    <div className="admin-preview-grid">
      <section className="admin-preview-card admin-preview-card--students" aria-labelledby="student-exit-preview-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--rot"><Icon name="book" size={18} /></span>
            <div>
              <h3 id="student-exit-preview-title">Exit-Exam Requests</h3>
              <p>Your recent exit-exam submissions</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('myExitExams')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading exit-exam requests" /> : !previewExits.length ? (
          <p className="admin-preview-empty">No exit-exam requests recorded yet.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewExits.map((req, index) => <li key={req.id || req._id || index} style={{ '--row-i': index }}>
              <button type="button" className="admin-preview-row" onClick={() => onNavigate('myExitExams')}>
                <span className="admin-row-avatar admin-row-avatar--rot">{(req.course?.courseCode || 'EX').slice(0, 3)}</span>
                <div className="admin-row-main">
                  <strong>{req.course?.title || req.course?.courseCode || 'Exit exam'}</strong>
                  <span className="admin-row-sub">
                    {req.course?.courseCode && <span className="admin-id-chip">{req.course.courseCode}</span>}
                    {req.advisor?.fullName && <span>{req.advisor.fullName}</span>}
                  </span>
                </div>
                <div className="admin-row-tags">
                  <span className="admin-status-pill" data-status={req.status === 'Approved' ? 'Active' : req.status === 'Rejected' ? 'Inactive' : ''}>
                    {req.status}
                  </span>
                </div>
              </button>
            </li>)}
          </ul>
        )}
      </section>

      <section className="admin-preview-card admin-preview-card--advisors" aria-labelledby="student-extra-preview-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--gold"><Icon name="clock" size={18} /></span>
            <div>
              <h3 id="student-extra-preview-title">Extra-Hours Requests</h3>
              <p>Approved extra credit hours and settlement</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('advisingRequests')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading extra-hours requests" /> : !previewExtra.length ? (
          <p className="admin-preview-empty">No extra-hours requests recorded yet.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewExtra.map((row, index) => <li key={row._id || index} style={{ '--row-i': index }}>
              <button type="button" className="admin-preview-row" onClick={() => onNavigate('advisingRequests')}>
                <span className="admin-row-avatar admin-row-avatar--gold">{row.totalHours || 0}h</span>
                <div className="admin-row-main">
                  <strong>{row.totalHours} credit hours · {egp(row.totalCost)}</strong>
                  <span className="admin-row-sub">{row.settlementOption || 'Settlement pending'}</span>
                </div>
                <div className="admin-row-tags">
                  <span className="admin-status-pill" data-status={row.coordinatorDecision === 'Approved' ? 'Active' : row.coordinatorDecision === 'Rejected' ? 'Inactive' : ''}>
                    {row.coordinatorDecision}
                  </span>
                </div>
              </button>
            </li>)}
          </ul>
        )}
      </section>
    </div>
  </div>;
}
