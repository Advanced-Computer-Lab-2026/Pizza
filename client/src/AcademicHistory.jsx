import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import { useEffect, useState } from 'react';
import { api } from './api';
import Transcript from './Transcript';
import './AcademicHistory.css';

const statusNames = { 'Not Started': 'not started', ReadyForReview: 'ready for student review',
  ChangeRequestPending: 'awaiting a change request decision', PendingApproval: 'pending approval',
  AwaitingPaymentChoice: 'awaiting a payment choice', ReadyToProcess: 'ready to process' };
const statusLabel = value => statusNames[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const termName = term => term ? `${term.season} ${term.year}` : 'Not recorded';
const hours = value => value ?? 'Unavailable';
const courseName = course => course.title || 'Course details unavailable';

function CourseTable({ caption, columns, rows, footer }) {
  return <div className="academic-history-scroll" tabIndex={0} role="region" aria-label={caption}>
    <table><caption>{caption}</caption>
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
  return <section className="academic-history" aria-label="Academic history" aria-busy={loading}>
    <div className="list-heading"><h2>Academic history</h2>
      <ActionButton type="button" className="secondary" disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh</ActionButton>
    </div>
    {loading && <LoadingIndicator label="Loading academic history" />}
    {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {data && <>
      <section className="profile-card academic-summary" aria-label="Academic summary">
        <div className="profile-heading"><div>
          <h2>{student.fullName || 'Student'}</h2><p className="muted">Student ID {student.studentId}</p>
        </div></div>
        <dl className="details">
          <div><dt>Advisor</dt><dd>{student.assignedAdvisor ? <>{student.assignedAdvisor.fullName}<br />
            <a href={'mailto:' + student.assignedAdvisor.email}>{student.assignedAdvisor.email}</a></> : 'Not assigned'}</dd></div>
          <div><dt>Major</dt><dd>{student.major || 'Not recorded'}</dd></div>
          <div><dt>GPA</dt><dd>{data.gpa === null ? 'Not recorded' : data.gpa.toFixed(2)}</dd></div>
          <div><dt>Completed hours</dt><dd>{data.completedHours ?? 'Not recorded'}</dd></div>
          <div><dt>Current semester</dt><dd>{student.currentSemester ?? 'Not recorded'}</dd></div>
        </dl>
      </section>

      <section className="academic-history-section" aria-labelledby="completed-courses-heading">
        <h3 id="completed-courses-heading">Completed courses <span className="count">{data.completedCourses.length}</span></h3>
        {!data.completedCourses.length ? <p className="muted">No completed courses have been recorded.</p> :
          <CourseTable caption="Passed courses with their grades, oldest term first" columns={['Course code', 'Course name', 'Credit hours', 'Grade', 'Term']}
            rows={data.completedCourses.map(course => <tr key={course.id}>
              <td>{course.courseCode || 'Unavailable'}</td><td>{courseName(course)}</td><td>{hours(course.creditHours)}</td>
              <td className="grade">{course.grade || 'Not recorded'}</td>
              <td>{termName(course.term)}{course.attemptType === 'FirstMakeup' ? ' · first makeup'
                : course.attemptType === 'SecondMakeup' ? ' · second makeup' : ''}</td>
            </tr>)} />}
      </section>

            {showMandatoryCandidates && (
        <section className="academic-history-section" aria-labelledby="mandatory-candidates-heading">
          <h3 id="mandatory-candidates-heading">
            Mandatory-course candidates
            <span className="count">{data.mandatoryCourseCandidates.length}</span>
          </h3>

          <p className="muted">
            Failed and unattended courses remain mandatory unless an approved removal applies.
          </p>

          {!data.mandatoryCourseCandidates.length ? (
            <p className="muted">No failed or unattended mandatory-course candidates were found.</p>
          ) : (
            <CourseTable
              caption="Failed and unattended courses that may need to be included in the advising schedule"
              columns={['Course code', 'Course name', 'Credit hours', 'Attempts', 'Requirement status']}
              rows={data.mandatoryCourseCandidates.map(course => (
                <tr key={course.id}>
                  <td>{course.courseCode || 'Unavailable'}</td>
                  <td>{courseName(course)}</td>
                  <td>{hours(course.creditHours)}</td>
                  <td>
                    {course.attempts.map((attempt, index) => (
                      <div key={`${attempt.attemptType}-${attempt.term?.termCode || 'unknown'}-${index}`}>
                        {attempt.resultStatus} · {attempt.attemptType} · {termName(attempt.term)}
                      </div>
                    ))}
                  </td>
                  <td>
                    {course.approvedRemoval
                      ? 'Approved removal — no longer mandatory'
                      : 'Mandatory'}
                  </td>
                </tr>
              ))}
            />
          )}
        </section>
      )}

      <section className="academic-history-section" aria-labelledby="current-courses-heading">
        <h3 id="current-courses-heading">Current courses {data.current.term && <span className="muted">({data.current.term.termCode})</span>}
          <span className="count">{data.current.courses.length}</span></h3>
        {!data.current.courses.length ? <p className="muted">{currentMessage(data.current)}</p> :
          <CourseTable caption="Registered courses in the processed current-term schedule" columns={['Course code', 'Course name', 'Credit hours']}
            rows={data.current.courses.map(course => <tr key={course.id}>
              <td>{course.courseCode || 'Unavailable'}</td><td>{courseName(course)}</td><td>{hours(course.creditHours)}</td>
            </tr>)}
            footer={<tr><th scope="row" colSpan={2}>Total credit hours</th><td>{hours(data.current.totalCreditHours)}</td></tr>} />}
      </section>

      <section className="academic-history-section" aria-labelledby="remaining-courses-heading">
        <h3 id="remaining-courses-heading">Remaining courses <span className="count">{data.remainingCourses.length}</span></h3>
        {!data.remainingCourses.length ? <p className="muted">No remaining courses: every program course is completed or currently registered.</p> :
          <CourseTable caption="Program courses still to complete, by recommended semester"
            columns={['Course code', 'Course name', 'Credit hours', 'Prerequisites', 'Offering season', 'Recommended semester']}
            rows={data.remainingCourses.map(course => <tr key={course.id}>
              <td>{course.courseCode}</td><td>{courseName(course)}</td><td>{hours(course.creditHours)}</td>
              <td className="prerequisites">{course.prerequisites.length ? course.prerequisites.map(prerequisite =>
                <span key={prerequisite.id} title={prerequisite.title}>{prerequisite.courseCode}</span>) : 'None'}</td>
              <td>{course.offeringSeason || 'Not recorded'}</td><td>{course.recommendedSemester ?? 'Not recorded'}</td>
            </tr>)} />}
      </section>

      {/* REQ 55: the transcript of a selected attended academic year; Refresh reloads it too. */}
      <Transcript key={revision} path={path} onError={onError} />
    </>}
  </section>;
}
