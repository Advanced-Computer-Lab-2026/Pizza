import LoadingIndicator from './ui/LoadingIndicator';
import AdvisingSummary from './AdvisingSummary';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { useEffect, useState } from 'react';
import { api } from './api';
import AcademicHistory from './AcademicHistory';
import GraduationPlanCreate from './GraduationPlanCreate';
import GraduationPlanDrafts from './GraduationPlanDrafts';
import ExitExamRequestCreate from './ExitExamRequestCreate';
import StudentProfileView from './StudentProfileView';
import './AdvisingStudentsView.css';

const statusNames = { 'Not Started': 'Not started', ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending', PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice', Deferred: 'Deferred to next installment',
  ReadyToProcess: 'Ready to process' };
// REQ 52 option labels; values come from the server. Unknown values fall back to spaced words.
const optionNames = { MultipleFailures: 'Multiple failures', UnattendedCourses: 'Unattended courses',
  UndeclaredMajor: 'Undeclared major', SlotChange: 'Slot change', ExtraHour: 'Extra hours',
  MandatoryRemoval: 'Mandatory course removal', ExitExam: 'Exit exam' };
const label = value => statusNames[value] || optionNames[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2');
const noFilters = { advisor: '', major: '', advisingReason: '', scheduleStatus: '', pendingRequestType: '' };
const filterLabels = { advisor: 'Advisor', major: 'Major', advisingReason: 'Advising reason',
  scheduleStatus: 'Schedule status', pendingRequestType: 'Pending request' };
const viewState = new Map();

function dateLabel(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Not recorded';
}

// REQ 53: the advising details of one student opened from the displayed results.
function AdvisingStudentDetails({
  studentView, advisorId, academicStandingClass, scheduleStatusClass, headingRef,
  onBack, onSelectSection, onViewSchedule, onViewDraft, onError
}) {
  const { student: selectedStudent, section } = studentView;
  const { id } = selectedStudent;
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    api('/advising-students/' + encodeURIComponent(id)).then(data => active && setResult({ data, error: '' })).catch(err => {
      if (!active) return;
      setResult({ data: null, error: err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [id, onError]);

  const student = result?.data?.student;
  useEffect(() => {
    if (student && !section) headingRef.current?.focus({ preventScroll: true });
  }, [student, section, headingRef]);

  const backToProfile = () => onSelectSection('');
  if (section === 'exitExam') return <ExitExamRequestCreate studentId={id} onError={onError} onBack={backToProfile} />;
  if (section === 'graduationDrafts') return <GraduationPlanDrafts studentId={id} onError={onError} onBack={backToProfile} />;
  if (section === 'graduationPlan') return <GraduationPlanCreate studentId={id} onError={onError} onBack={backToProfile} />;
  if (section === 'history') return <div className="detail-view">
    <ActionButton type="button" className="text-button" icon="arrow" onClick={backToProfile}>Back to advising details</ActionButton>
    <AcademicHistory path={'/academic-history/students/' + encodeURIComponent(id)} onError={onError} showMandatoryCandidates />
  </div>;

  return <div className="student-record-view">
    <ActionButton type="button" className="secondary back-action" onClick={onBack}>Return to advising student list</ActionButton>
    {!result && <LoadingIndicator label="Loading advising details" />}
    {result?.error && <>
      <h1 ref={headingRef} tabIndex={-1}>{selectedStudent.fullName || 'Student profile'}</h1>
      <p className="alert error" role="alert">{result.error}</p>
    </>}
    {student && <StudentProfileView
      record={{ student: { ...student, studentType: 'Advising' }, user: { fullName: student.fullName, email: student.email } }}
      headingRef={headingRef}
      advisorId={advisorId}
      workflowStatus={label(student.workflowStatus || '')}
      workflowClass={scheduleStatusClass(student.workflowStatus)}
      standingClass={academicStandingClass(student.academicStanding)}
      scheduleFacts={<>
        {result.data.term?.termCode && <div><dt>Academic term</dt><dd>{result.data.term.termCode}</dd></div>}
        <div><dt>Last update</dt><dd><time dateTime={student.lastUpdatedAt || undefined}>{dateLabel(student.lastUpdatedAt)}</time></dd></div>
      </>}
      scheduleActions={<>
        <ActionButton type="button" className="secondary" icon="calendar"
          onClick={() => onViewSchedule(student.studentId)}>View weekly schedule</ActionButton>
        <ActionButton type="button" className="secondary" icon="edit"
          onClick={() => onViewDraft(id)}>Edit draft schedule</ActionButton>
        <ActionButton type="button" className="secondary" icon="book"
          onClick={() => onSelectSection('history')}>View academic history</ActionButton>
      </>}>
      <AdvisingSummary studentId={id} showReasons={false} />
      <section className="student-profile-panel student-profile-advising" aria-labelledby="student-advising-details-title">
        <h2 id="student-advising-details-title"><Icon name="people" size={18} />Advising</h2>
        <dl className="student-profile-facts">
          <div><dt>Advising reasons</dt><dd>{student.advisingReasons?.length ? student.advisingReasons.map(label).join(', ') : 'None recorded'}</dd></div>
          <div><dt>Pending requests</dt><dd>{student.pendingRequests?.length ? <ul className="pending-requests">
            {student.pendingRequests.map(request => <li key={request.id}>{label(request.type)}
              <span className="muted"> · submitted {dateLabel(request.submittedAt)}</span></li>)}
          </ul> : 'None'}</dd></div>
        </dl>
        <div className="student-profile-actions">
          <ActionButton type="button" className="secondary" icon="plus"
            onClick={() => onSelectSection('graduationPlan')}>Create graduation plan</ActionButton>
          <ActionButton type="button" className="secondary" icon="save"
            onClick={() => onSelectSection('graduationDrafts')}>Manage my private drafts</ActionButton>
          <ActionButton type="button" className="secondary" icon="check"
            onClick={() => onSelectSection('exitExam')}>Request an exit exam</ActionButton>
        </div>
      </section>
    </StudentProfileView>}
  </div>;
}

export default function AdvisingStudentsView({
  advisorId, studentView, onSelectStudent, onSelectSection, headingRef, scheduleStatusClass,
  academicStandingClass, onError, onViewSchedule, onViewDraft
}) {
  const previous = viewState.get(advisorId);
  const [request, setRequest] = useState(() => previous?.request ?? { cursor: null, search: '', filters: noFilters, revision: 0 });
  const [searchInput, setSearchInput] = useState(() => previous?.searchInput ?? '');
  const [result, setResult] = useState(() => previous?.result ?? null);
  const [options, setOptions] = useState({ data: null, error: '' });
  const key = `${request.revision}:${request.cursor || ''}`;

  useEffect(() => {
    viewState.set(advisorId, { request, searchInput, result });
  }, [advisorId, request, searchInput, result]);

  useEffect(() => {
    let active = true;
    api('/advising-students/filters').then(data => active && setOptions({ data, error: '' })).catch(err => {
      if (!active) return;
      setOptions({ data: null, error: 'Filters could not be loaded: ' + err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [onError]);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (request.search) query.set('search', request.search);
    for (const [name, value] of Object.entries(request.filters)) if (value) query.set(name, value);
    if (request.cursor) query.set('cursor', request.cursor);
    api('/advising-students' + (query.size ? '?' + query : ''))
      .then(data => {
        if (!active) return;
        setResult(current => {
          const students = request.cursor
            ? [...new Map([...(current?.data?.students || []), ...data.students].map(student => [student.id, student])).values()]
            : data.students;
          return { key, data: { ...data, students }, error: '' };
        });
      }).catch(err => {
        if (!active) return;
        setResult(current => ({ key, data: request.cursor ? current?.data : null, error: err.message }));
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [key, request.cursor, request.search, request.filters, onError]);

  const loading = result?.key !== key;
  const data = request.cursor || !loading ? result?.data : null;
  const term = result?.data?.term;
  const termLabel = term ? [[term.season, term.year].filter(Boolean).join(' '), term.termCode].filter(Boolean).join(' · ') : 'No current term';
  // REQ 51: searching restarts the list from the first page with the trimmed term.
  const search = value => setRequest(current => ({ ...current, cursor: null, search: value.trim(), revision: current.revision + 1 }));
  // REQ 52: changing or clearing filters also restarts from the first page; the search is kept.
  const filter = filters => setRequest(current => ({ ...current, cursor: null, filters, revision: current.revision + 1 }));
  const activeFilters = Object.entries(request.filters).filter(([, value]) => value);
  const filtered = activeFilters.length > 0;
  const advisorName = advisor => advisor.id === advisorId ? 'My assigned students' : advisor.fullName;
  const filterValue = (name, value) => {
    if (name === 'major') return value;
    if (name !== 'advisor') return label(value);
    const advisor = options.data?.advisors.find(item => item.id === value);
    return advisor ? advisorName(advisor) : 'Selected advisor';
  };
  const updateFilter = (name, value) => filter({ ...request.filters, [name]: value });
  const select = (name, values) => <div className="filter-group">
    <label htmlFor={`advising-filter-${name}`}>{filterLabels[name]}</label>
    <select id={`advising-filter-${name}`} value={request.filters[name]} disabled={loading || !options.data}
      onChange={event => updateFilter(name, event.target.value)}>
      <option value="">All</option>
      {values.map(value => <option key={value} value={value}>{filterValue(name, value)}</option>)}
    </select>
  </div>;

  function clearSearch() {
    setSearchInput('');
    search('');
  }

  function resetDirectory() {
    setSearchInput('');
    setRequest(current => ({ cursor: null, search: '', filters: noFilters, revision: current.revision + 1 }));
  }

  return <section className="advising-students" aria-label="Advising students" aria-busy={loading}>
    {studentView && <AdvisingStudentDetails key={studentView.student.id} studentView={studentView} advisorId={advisorId}
      academicStandingClass={academicStandingClass} scheduleStatusClass={scheduleStatusClass} headingRef={headingRef}
      onError={onError} onSelectSection={onSelectSection} onViewSchedule={onViewSchedule} onViewDraft={onViewDraft}
      onBack={() => onSelectStudent(null)} />}
    {/* The list stays mounted while details are open, so going back keeps the search, filters and loaded rows. */}
    <div className="student-management advising-student-directory" hidden={Boolean(studentView)}>
      <section className="student-search-panel" role="search" aria-labelledby="advising-search-title">
        <div className="student-search-heading">
          <h2 id="advising-search-title"><label htmlFor="advising-search-input">Search advising students</label></h2>
          {result?.data && <span className="term-badge"><Icon name="calendar" size={14} />{termLabel}</span>}
        </div>
        <form className="search-bar-row" onSubmit={event => { event.preventDefault(); search(searchInput); }}>
          <div className="search-input-wrapper">
            <Icon name="search" className="search-icon" size={18} />
            <input id="advising-search-input" className="search-input-field" type="search" maxLength={100} value={searchInput}
              placeholder="ID, name, or email" onChange={event => {
                setSearchInput(event.target.value);
                if (!event.target.value.trim() && request.search) search('');
              }} />
            {(request.search || searchInput.trim()) && <ActionButton type="button" className="clear-search-btn" aria-label="Clear search"
              title="Clear search" disabled={loading} onClick={clearSearch}><Icon name="close" size={16} /></ActionButton>}
          </div>
          <button type="submit" className="primary search-btn" disabled={loading}>Search</button>
        </form>
      </section>

      <section className="student-filter-card" aria-labelledby="advising-filter-title">
        <div className="student-filter-heading">
          <span className="student-filter-icon"><Icon name="filter" size={18} /></span>
          <h2 id="advising-filter-title">Filters</h2>
          {filtered && <span className="active-filter-badge">{activeFilters.length} selected</span>}
        </div>
        <div className="student-filter-groups">
          <fieldset className="student-filter-group">
            <legend>Student details</legend>
            <div className="filters-grid">
              <div className="filter-group">
                <label htmlFor="advising-filter-advisor">Advisor</label>
                <select id="advising-filter-advisor" value={request.filters.advisor} disabled={loading || !options.data}
                  onChange={event => updateFilter('advisor', event.target.value)}>
                  <option value="">All advisors</option>
                  {options.data?.advisors.filter(advisor => advisor.id === advisorId).map(advisor =>
                    <option key={advisor.id} value={advisor.id}>{advisorName(advisor)}</option>)}
                  {options.data?.advisors.filter(advisor => advisor.id !== advisorId).map(advisor =>
                    <option key={advisor.id} value={advisor.id}>{advisorName(advisor)}</option>)}
                </select>
              </div>
              {select('major', options.data?.majors || [])}
            </div>
          </fieldset>
          <fieldset className="student-filter-group">
            <legend>Advising workflow</legend>
            <div className="filters-grid">
              {select('advisingReason', options.data?.advisingReasons || [])}
              {select('scheduleStatus', options.data?.scheduleStatuses || [])}
              {select('pendingRequestType', options.data?.pendingRequestTypes || [])}
            </div>
          </fieldset>
        </div>
        {options.error && <p className="alert error" role="alert">{options.error}</p>}
        {filtered && <div className="filter-footer-row">
          <div className="active-tags-container" aria-label="Active filters">
            {activeFilters.map(([name, value]) => <span className="active-tag-chip" key={name}>
              <span className="tag-val">{filterLabels[name]} · {filterValue(name, value)}</span>
              <ActionButton type="button" className="tag-remove-btn" aria-label={`Remove ${filterLabels[name].toLowerCase()} filter`}
                disabled={loading} onClick={() => updateFilter(name, '')}><Icon name="close" size={14} /></ActionButton>
            </span>)}
          </div>
          <div className="filter-action-buttons">
            <ActionButton type="button" className="secondary" disabled={loading} onClick={() => filter(noFilters)}>Clear filters</ActionButton>
          </div>
        </div>}
      </section>

      <section className="student-results" aria-labelledby="advising-results-title">
        <div className="student-results-heading">
          <h2 id="advising-results-title">Results</h2>
          {data && <span className="results-count-badge" role="status">{data.students.length} {data.students.length === 1 ? 'student' : 'students'} shown</span>}
          <ActionButton type="button" className="secondary" disabled={loading} onClick={() =>
            setRequest(current => ({ ...current, cursor: null, revision: current.revision + 1 }))}>Refresh</ActionButton>
        </div>
        <p className="muted advising-directory-note">Includes students assigned to other advisors. Workflow status reflects the {term?.termCode ? `${term.termCode} schedule` : 'current term schedule'}.</p>
        {data && !data.term && <p className="alert error" role="status">No current academic term has been configured, so every workflow is shown as not started.</p>}
        {loading && <LoadingIndicator label="Loading advising students" />}
        {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
        {data && request.search && <p className="muted advising-directory-note" role="status">Showing advising students matching “{request.search}”.</p>}
        {data && !data.students.length && <div className="empty">
          <h3>{request.search || filtered ? 'No matching advising students' : 'No advising students found'}</h3>
          <p>{request.search || filtered ? 'Try changing your search or filters.' : 'Advising students will appear here once they are registered.'}</p>
          {(request.search || filtered) && <ActionButton type="button" className="secondary" onClick={resetDirectory}>Reset filters and search</ActionButton>}
        </div>}
        {Boolean(data?.students.length) && <>
          <p className="student-results-scroll-hint">Scroll for more columns</p>
          <div className="student-directory" tabIndex={0} role="region" aria-label="Advising student list">
            <table className="student-table">
              <thead><tr>
                <th scope="col" className="student-identity-column">Student</th>
                <th scope="col">Assigned advisor</th><th scope="col">Workflow status</th><th scope="col">Blocking step</th>
                <th scope="col">Last update</th>
              </tr></thead>
              <tbody>{data.students.map(student => <tr key={student.id}>
                <td className="student-identity-column"><div className="student-identity">
                  <ActionButton type="button" className="student-link" onClick={() => onSelectStudent(student)}
                    aria-label={`Open advising details for ${student.fullName} (${student.studentId})`}>{student.fullName}<Icon name="chevron" size={13} /></ActionButton>
                  <span className="student-id-pill">{student.studentId}</span>
                  <a className="email-link" href={`mailto:${student.email}`}>{student.email}</a>
                </div></td>
                <td>{student.assignedAdvisor ? <>{student.assignedAdvisor.fullName}
                  {student.assignedAdvisor.id === advisorId && <span className="you-tag"> (you)</span>}</> : <span className="muted">Not assigned</span>}</td>
                <td><span className={`status-badge ${scheduleStatusClass(student.workflowStatus)}`}>{statusNames[student.workflowStatus] || student.workflowStatus}</span></td>
                <td>{student.blockingStep ? <span className="blocking-step-badge">{student.blockingStep}</span> : <span className="muted">None</span>}</td>
                <td><time dateTime={student.lastUpdatedAt || undefined}>{dateLabel(student.lastUpdatedAt)}</time></td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
        {data?.nextCursor && <div className="load-more-container">
          <ActionButton type="button" className="secondary" disabled={loading} onClick={() =>
            setRequest(current => ({ ...current, cursor: data.nextCursor, revision: current.revision + 1 }))}>Load more students</ActionButton>
        </div>}
      </section>
    </div>
  </section>;
}
