import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { useEffect, useState } from 'react';
import { api } from './api';
import Transcript from './Transcript';
import './AcademicHistory.css';

const statusNames = {
  'Not Started': 'not started',
  ReadyForReview: 'ready for student review',
  ChangeRequestPending: 'awaiting a change request decision',
  PendingApproval: 'pending approval',
  AwaitingPaymentChoice: 'awaiting a payment choice',
  ReadyToProcess: 'ready to process',
};
const statusLabel = value => statusNames[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const termName = term => term ? `${term.season} ${term.year}` : 'Not recorded';
const hours = value => value ?? 'Unavailable';
const courseName = course => course.title || 'Course details unavailable';

function CourseTable({ caption, columns, rows, footer }) {
  return <div className="ah-table-scroll" tabIndex={0} role="region" aria-label={caption}>
    <table className="ah-table">
      <caption className="sr-only">{caption}</caption>
      <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows}</tbody>
      {footer && <tfoot>{footer}</tfoot>}
    </table>
  </div>;
}

function currentMessage(current) {
  if (!current.term) return 'No current academic term has been configured.';
  if (current.scheduleStatus !== 'Processed') {
    return `No registered courses yet: the ${current.term.termCode} schedule is ${statusLabel(current.scheduleStatus)}. Current courses appear once the schedule is processed.`;
  }
  return `No registered courses for ${current.term.termCode}.`;
}

// REQ 54: a student's academic history organized into completed, current and remaining courses.
// `path` selects the history: the signed-in advising student's own, or a selected advising student's.
export default function AcademicHistory({ path, onError, showMandatoryCandidates = false }) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    api(path).then(data => active && setResult({ revision, data, error: '' })).catch(err => {
      if (!active) return;
      setResult({ revision, data: null, error: err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [path, revision, onError]);

  const loading = result?.revision !== revision;
  const data = loading ? null : result?.data;
  const student = data?.student;

  return <section className="ah-page" aria-label="Academic history" aria-busy={loading}>
    {loading && <LoadingIndicator label="Loading academic history" />}
    {!loading && result?.error && <div className="alert error ah-error-row" role="alert">
      <span>{result.error}</span>
      <ActionButton type="button" className="secondary" onClick={() => setRevision(value => value + 1)}>Try again</ActionButton>
    </div>}

    {data && <>
      <header className="ah-hero" aria-label="Academic summary">
        <div className="ah-hero-copy">
          <div className="ah-hero-pills">
            {student.studentId && <span className="ah-hero-pill ah-hero-pill--gold">{student.studentId}</span>}
            {student.major && <span className="ah-hero-pill ah-hero-pill--glass">{student.major}</span>}
            {student.assignedAdvisor && <span className="ah-hero-pill ah-hero-pill--advisor">
              Advisor: {student.assignedAdvisor.fullName}
            </span>}
          </div>
          <h2>{student.fullName || 'Student'}</h2>
        </div>
        <ActionButton type="button" className="secondary ah-refresh-btn" disabled={loading} onClick={() => setRevision(value => value + 1)}>
          <Icon name="refresh" size={14} />Refresh
        </ActionButton>
      </header>

      <div className="ah-kpi-grid" role="list" aria-label="Academic metrics">
        <div className="ah-kpi-card ah-kpi-card--schwarz">
          <span className="ah-kpi-icon"><Icon name="check" size={20} /></span>
          <div>
            <strong>{data.gpa === null ? '—' : data.gpa.toFixed(2)}</strong>
            <span>Cumulative GPA</span>
          </div>
        </div>

        <div className="ah-kpi-card ah-kpi-card--emerald">
          <span className="ah-kpi-icon"><Icon name="book" size={20} /></span>
          <div>
            <strong>{data.completedHours ?? '—'}</strong>
            <span>Completed Hours</span>
          </div>
        </div>

        <div className="ah-kpi-card ah-kpi-card--gold">
          <span className="ah-kpi-icon"><Icon name="calendar" size={20} /></span>
          <div>
            <strong>{student.currentSemester ? `Sem ${student.currentSemester}` : '—'}</strong>
            <span>Current Semester</span>
          </div>
        </div>

        <div className="ah-kpi-card ah-kpi-card--rot">
          <span className="ah-kpi-icon"><Icon name="clock" size={20} /></span>
          <div>
            <strong>{data.completedCourses.length} / {data.completedCourses.length + data.remainingCourses.length}</strong>
            <span>Courses Completed</span>
          </div>
        </div>
      </div>

      <section className="ah-section ah-section--emerald" aria-labelledby="completed-courses-heading">
        <header className="ah-section-head">
          <h3 id="completed-courses-heading"><Icon name="check" size={17} />Completed courses</h3>
          <span className="ah-count-pill ah-count-pill--emerald">{data.completedCourses.length}</span>
        </header>
        {!data.completedCourses.length ? <p className="ah-empty">No completed courses have been recorded.</p> :
          <CourseTable caption="Passed courses with their grades, oldest term first" columns={['Course code', 'Course name', 'Credit hours', 'Grade', 'Term']}
            rows={data.completedCourses.map(course => <tr key={course.id}>
              <td><span className="ah-code-chip">{course.courseCode || 'Unavailable'}</span></td>
              <td><strong>{courseName(course)}</strong></td>
              <td><span className="ah-credit-chip">{hours(course.creditHours)} cr</span></td>
              <td><span className="ah-grade-pill">{course.grade || 'N/A'}</span></td>
              <td>
                <span>{termName(course.term)}</span>
                {course.attemptType === 'FirstMakeup' && <span className="ah-makeup-pill">1st makeup</span>}
                {course.attemptType === 'SecondMakeup' && <span className="ah-makeup-pill">2nd makeup</span>}
              </td>
            </tr>)} />}
      </section>

      {showMandatoryCandidates && (
        <section className="ah-section ah-section--rot" aria-labelledby="mandatory-candidates-heading">
          <header className="ah-section-head">
            <h3 id="mandatory-candidates-heading"><Icon name="shield" size={17} />Mandatory-course candidates</h3>
            <span className="ah-count-pill ah-count-pill--rot">{data.mandatoryCourseCandidates.length}</span>
          </header>

          {!data.mandatoryCourseCandidates.length ? (
            <p className="ah-empty">No failed or unattended mandatory-course candidates were found.</p>
          ) : (
            <CourseTable
              caption="Failed and unattended courses that may need to be included in the advising schedule"
              columns={['Course code', 'Course name', 'Credit hours', 'Attempts', 'Requirement status']}
              rows={data.mandatoryCourseCandidates.map(course => (
                <tr key={course.id}>
                  <td><span className="ah-code-chip">{course.courseCode || 'Unavailable'}</span></td>
                  <td><strong>{courseName(course)}</strong></td>
                  <td><span className="ah-credit-chip">{hours(course.creditHours)} cr</span></td>
                  <td>
                    <div className="ah-attempts-stack">
                      {course.attempts.map((attempt, index) => (
                        <span className="ah-attempt-chip" key={`${attempt.attemptType}-${attempt.term?.termCode || 'unknown'}-${index}`}>
                          {attempt.resultStatus} · {attempt.attemptType} · {termName(attempt.term)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <span className={`ah-req-pill ${course.approvedRemoval ? 'is-removed' : 'is-mandatory'}`}>
                      {course.approvedRemoval ? 'Approved removal' : 'Mandatory'}
                    </span>
                  </td>
                </tr>
              ))}
            />
          )}
        </section>
      )}

      <section className="ah-section ah-section--gold" aria-labelledby="current-courses-heading">
        <header className="ah-section-head">
          <h3 id="current-courses-heading">
            <Icon name="calendar" size={17} />Current courses
            {data.current.term && <span className="ah-term-tag">{data.current.term.termCode}</span>}
          </h3>
          <span className="ah-count-pill ah-count-pill--gold">{data.current.courses.length}</span>
        </header>
        {!data.current.courses.length ? <p className="ah-empty">{currentMessage(data.current)}</p> :
          <CourseTable caption="Registered courses in the processed current-term schedule" columns={['Course code', 'Course name', 'Credit hours']}
            rows={data.current.courses.map(course => <tr key={course.id}>
              <td><span className="ah-code-chip">{course.courseCode || 'Unavailable'}</span></td>
              <td><strong>{courseName(course)}</strong></td>
              <td><span className="ah-credit-chip">{hours(course.creditHours)} cr</span></td>
            </tr>)}
            footer={<tr><th scope="row" colSpan={2}>Total credit hours</th><td><strong>{hours(data.current.totalCreditHours)} cr</strong></td></tr>} />}
      </section>

      <section className="ah-section ah-section--schwarz" aria-labelledby="remaining-courses-heading">
        <header className="ah-section-head">
          <h3 id="remaining-courses-heading"><Icon name="book" size={17} />Remaining courses</h3>
          <span className="ah-count-pill ah-count-pill--schwarz">{data.remainingCourses.length}</span>
        </header>
        {!data.remainingCourses.length ? <p className="ah-empty">No remaining courses: every program course is completed or currently registered.</p> :
          <CourseTable caption="Program courses still to complete, by recommended semester"
            columns={['Course code', 'Course name', 'Credit hours', 'Prerequisites', 'Offering season', 'Recommended semester']}
            rows={data.remainingCourses.map(course => <tr key={course.id}>
              <td><span className="ah-code-chip">{course.courseCode}</span></td>
              <td><strong>{courseName(course)}</strong></td>
              <td><span className="ah-credit-chip">{hours(course.creditHours)} cr</span></td>
              <td>
                {course.prerequisites.length ? <div className="ah-prereq-list">
                  {course.prerequisites.map(prerequisite =>
                    <span className="ah-prereq-chip" key={prerequisite.id} title={prerequisite.title}>{prerequisite.courseCode}</span>)}
                </div> : <span className="muted">None</span>}
              </td>
              <td><span className="ah-season-pill" data-season={course.offeringSeason || ''}>{course.offeringSeason || 'Not recorded'}</span></td>
              <td>{course.recommendedSemester ? <span className="ah-sem-pill">Sem {course.recommendedSemester}</span> : 'Not recorded'}</td>
            </tr>)} />}
      </section>

      {/* REQ 55: the transcript of a selected attended academic year; Refresh reloads it too. */}
      <Transcript key={revision} path={path} onError={onError} />
    </>}
  </section>;
}
