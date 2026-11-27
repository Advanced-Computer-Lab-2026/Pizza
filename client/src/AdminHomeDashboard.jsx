import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdminHomeDashboard.css';

const PREVIEW_LIMIT = 5;

const studentName = student => student?.user?.fullName || student?.fullName || student?.studentId || 'Student';

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] || parts[0][1] || '')).toUpperCase();
}

function interleaveStudents(normal, advising, limit) {
  const mixed = [];
  const seen = new Set();
  const maxLen = Math.max(normal.length, advising.length);
  for (let i = 0; i < maxLen && mixed.length < limit; i += 1) {
    for (const item of [normal[i], advising[i]]) {
      if (!item || mixed.length >= limit) continue;
      const key = item._id || item.studentId;
      if (seen.has(key)) continue;
      seen.add(key);
      mixed.push(item);
    }
  }
  return mixed;
}

export default function AdminHomeDashboard({ onNavigate, onError }) {
  const [state, setState] = useState({
    loading: true,
    students: [],
    studentsCount: 0,
    studentsHasMore: false,
    advisors: [],
    coursesCount: 0,
  });

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api('/students?studentType=Normal&limit=3'),
      api('/students?studentType=Advising&limit=3'),
      api('/students'),
      api('/advisors'),
      api('/courses'),
    ]).then(([normalRes, advisingRes, allStudentsRes, advisorsRes, coursesRes]) => {
      if (!active) return;
      for (const res of [normalRes, advisingRes, allStudentsRes, advisorsRes, coursesRes]) {
        if (res.status === 'rejected' && res.reason?.status === 401) {
          onError?.(res.reason);
          return;
        }
      }
      const normal = normalRes.status === 'fulfilled' ? (normalRes.value?.students || []) : [];
      const advising = advisingRes.status === 'fulfilled' ? (advisingRes.value?.students || []) : [];
      const allStudents = allStudentsRes.status === 'fulfilled' ? (allStudentsRes.value?.students || []) : [];
      const studentsHasMore = allStudentsRes.status === 'fulfilled' ? Boolean(allStudentsRes.value?.nextCursor) : false;
      const mixed = interleaveStudents(normal, advising, PREVIEW_LIMIT);
      const previewStudents = mixed.length ? mixed : allStudents.slice(0, PREVIEW_LIMIT);
      const advisors = advisorsRes.status === 'fulfilled' ? (advisorsRes.value?.advisors || []) : [];
      const courses = coursesRes.status === 'fulfilled' ? (coursesRes.value?.courses || []) : [];
      setState({
        loading: false,
        students: previewStudents,
        studentsCount: allStudents.length || previewStudents.length,
        studentsHasMore,
        advisors,
        coursesCount: courses.length,
      });
    });
    return () => { active = false; };
  }, [onError]);

  const previewStudents = state.students.slice(0, PREVIEW_LIMIT);
  const previewAdvisors = state.advisors.slice(0, PREVIEW_LIMIT);

  return <div className="admin-home-dash" aria-label="Administrator overview" aria-busy={state.loading}>
    <div className="admin-kpi-grid" role="list" aria-label="Workspace metrics">
      <button type="button" className="admin-kpi-card admin-kpi-card--schwarz" onClick={() => onNavigate('students')}>
        <span className="admin-kpi-icon"><Icon name="people" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.studentsCount}{!state.loading && state.studentsHasMore ? '+' : ''}</strong>
          <span>Students</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--rot" onClick={() => onNavigate('advisors')}>
        <span className="admin-kpi-icon"><Icon name="people" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.advisors.length}</strong>
          <span>Active Advisors</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>

      <button type="button" className="admin-kpi-card admin-kpi-card--gold" onClick={() => onNavigate('courses')}>
        <span className="admin-kpi-icon"><Icon name="book" size={20} /></span>
        <div>
          <strong>{state.loading ? '—' : state.coursesCount}</strong>
          <span>Catalogue Courses</span>
        </div>
        <Icon name="forward" size={16} className="admin-kpi-arrow" />
      </button>
    </div>

    <div className="admin-preview-grid">
      <section className="admin-preview-card admin-preview-card--students" aria-labelledby="admin-students-preview-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--rot"><Icon name="people" size={18} /></span>
            <div>
              <h3 id="admin-students-preview-title">Students</h3>
              <p>Quick snapshot of enrolled students</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('students')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading students" /> : !previewStudents.length ? (
          <p className="admin-preview-empty">No students found yet.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewStudents.map((student, index) => <li key={student._id || student.studentId || index} style={{ '--row-i': index }}>
              <button type="button" className="admin-preview-row" onClick={() => onNavigate('students')}>
                <span className="admin-row-avatar admin-row-avatar--rot">{initials(studentName(student))}</span>
                <div className="admin-row-main">
                  <strong>{studentName(student)}</strong>
                  <span className="admin-row-sub">
                    {student.studentId && <span className="admin-id-chip">{student.studentId}</span>}
                    {student.major && <span>{student.major}</span>}
                  </span>
                </div>
                <div className="admin-row-tags">
                  {student.studentType && <span className="admin-type-pill" data-type={student.studentType}>{student.studentType}</span>}
                </div>
              </button>
            </li>)}
          </ul>
        )}
      </section>

      <section className="admin-preview-card admin-preview-card--advisors" aria-labelledby="admin-advisors-preview-title">
        <header className="admin-preview-head">
          <div className="admin-preview-title">
            <span className="admin-preview-badge admin-preview-badge--gold"><Icon name="people" size={18} /></span>
            <div>
              <h3 id="admin-advisors-preview-title">Advisors</h3>
              <p>Active advisors in the advising system</p>
            </div>
          </div>
          <ActionButton type="button" className="secondary admin-view-all-btn" onClick={() => onNavigate('advisors')}>
            View all <Icon name="forward" size={15} />
          </ActionButton>
        </header>

        {state.loading ? <LoadingIndicator label="Loading advisors" /> : !previewAdvisors.length ? (
          <p className="admin-preview-empty">No active advisors yet.</p>
        ) : (
          <ul className="admin-preview-list" role="list">
            {previewAdvisors.map((advisor, index) => <li key={advisor.id || advisor._id || advisor.email || index} style={{ '--row-i': index }}>
              <button type="button" className="admin-preview-row" onClick={() => onNavigate('advisors')}>
                <span className="admin-row-avatar admin-row-avatar--gold">{initials(advisor.fullName)}</span>
                <div className="admin-row-main">
                  <strong>{advisor.fullName || 'Advisor'}</strong>
                  <span className="admin-row-sub">{advisor.email}</span>
                </div>
                <div className="admin-row-tags">
                  <span className="admin-status-pill" data-status={advisor.accountStatus || 'Active'}>
                    {advisor.accountStatus || 'Active'}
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
