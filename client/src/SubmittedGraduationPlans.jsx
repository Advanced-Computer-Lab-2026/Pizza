import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { canSubmitGraduationDecision, graduationDecisionHistory, graduationDecisionPayload, graduationDecisionStatuses } from './graduationPlanDecisionUi';
import { submittedPlanDetailPath, submittedPlanSearchLimit, submittedPlanStatuses, submittedPlansPath } from './submittedGraduationPlansQuery';
import './RecordsPages.css';
import './AdvisingRequests.css';
import './AdvisingDetailModal.css';
import './SubmittedGraduationPlans.css';

const emptyFilters = { status: '', advisor: '', from: '', through: '' };
const formatDate = value => value ? new Date(value).toLocaleString('en-GB') : 'Not recorded';
const studentName = (student, names) =>
  student?.fullName || student?.user?.fullName || (student?.id ? names?.[student.id] : '') || '';
const studentLabel = (student, names) => [studentName(student, names), student?.studentId]
  .filter(Boolean).join(' · ') || 'Student details unavailable';
const termLabel = term => term
  ? [term.termCode, [term.season, term.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Term details unavailable'
  : 'Term details unavailable';

function PlanStatus({ status }) {
  return <span className="records-status submitted-plan-status" data-status={status}>{status}</span>;
}

function PlannedCourses({ terms }) {
  return <section className="advising-detail-section advising-detail-section--gold" aria-labelledby="submitted-plan-courses-title">
    <div className="advising-detail-section-head">
      <h3 id="submitted-plan-courses-title"><Icon name="calendar" size={16} />Planned courses</h3>
    </div>
    {terms?.length ? <ul className="submitted-plan-term-grid" role="list">
      {terms.map((group, index) => <li className="submitted-plan-term" key={`${group.term?.termCode || 'term'}-${index}`}>
        <h4>{termLabel(group.term)}</h4>
        {group.courses?.length ? <ul className="submitted-plan-courses" role="list">
          {group.courses.map(({ course, isExitExam }, courseIndex) => <li key={`${course?.courseCode || 'course'}-${courseIndex}`}>
            <div className="submitted-plan-course-info">
              {course?.courseCode && <span className="submitted-plan-course-code">{course.courseCode}</span>}
              <strong>{course?.title || 'Course details unavailable'}</strong>
              {isExitExam && <span className="term-badge">Approved exit exam</span>}
            </div>
            {Number.isFinite(course?.credits) && <span className="submitted-plan-credits">{course.credits} {course.credits === 1 ? 'credit' : 'credits'}</span>}
          </li>)}
        </ul> : <p className="submitted-plan-term-empty">No courses assigned.</p>}
      </li>)}
    </ul> : <p className="empty">No term assignments are recorded.</p>}
  </section>;
}

export default function SubmittedGraduationPlans({ role, onError }) {
  const [plans, setPlans] = useState([]);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(emptyFilters);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [advisors, setAdvisors] = useState([]);
  const [advisorError, setAdvisorError] = useState('');
  const [advisorsLoading, setAdvisorsLoading] = useState(role === 'Coordinator');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailRevision, setDetailRevision] = useState(0);
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionNotice, setDecisionNotice] = useState(null);
  const [decisionOutcome, setDecisionOutcome] = useState(null);
  const [studentNames, setStudentNames] = useState({});
  const fetchedStudentIds = useRef(new Set());
  const decisionInFlight = useRef(false);
  const listGeneration = useRef(0);
  const detailsDialog = useRef(null);

  const listPath = submittedPlansPath({ role, filters, search });
  const filterCount = Object.values(filters).filter(Boolean).length;
  const hasFilters = Boolean(search || searchInput.trim() || filterCount);

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selectedId && !dialog.open) dialog.showModal();
    if (!selectedId && dialog.open) dialog.close();
  }, [selectedId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const normalized = searchInput.trim().slice(0, submittedPlanSearchLimit);
      setSearch(current => {
        if (current === normalized) return current;
        listGeneration.current += 1;
        setPlans([]);
        setPage(1);
        setHasMore(false);
        setLoading(true);
        setLoadingMore(false);
        setError('');
        return normalized;
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const generation = ++listGeneration.current;
    api(listPath).then(result => {
      if (!active) return;
      setPlans(result.plans || []);
      setPage(result.page || 1);
      setHasMore(Boolean(result.hasMore));
    }).catch(err => {
      if (!active) return;
      setPlans([]);
      setPage(1);
      setHasMore(false);
      setError(err.message);
      if (err.status === 401) onError(err);
    }).finally(() => { if (active && listGeneration.current === generation) setLoading(false); });
    return () => { active = false; };
  }, [listPath, revision, onError]);

  useEffect(() => {
    if (role !== 'Coordinator') return undefined;
    let active = true;
    api('/advisors').then(result => {
      if (active) setAdvisors(result.advisors || []);
    }).catch(err => {
      if (!active) return;
      setAdvisorError(err.message);
      if (err.status === 401) onError(err);
    }).finally(() => { if (active) setAdvisorsLoading(false); });
    return () => { active = false; };
  }, [role, onError]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    api(submittedPlanDetailPath(selectedId)).then(result => {
      if (active) setDetails(result.plan);
    }).catch(err => {
      if (!active) return;
      setDetailError(err.message);
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [selectedId, detailRevision, onError]);

  useEffect(() => {
    if (role !== 'Coordinator' && role !== 'Advisor') return undefined;
    const fetchedIds = fetchedStudentIds.current;
    const candidates = [...plans.map(plan => plan.student), details?.student].filter(Boolean);
    const missingIds = [...new Set(
      candidates
        .filter(student => student?.id && !student.fullName && !student.user?.fullName && !fetchedIds.has(student.id))
        .map(student => student.id)
    )];
    if (!missingIds.length) return undefined;
    missingIds.forEach(id => fetchedIds.add(id));
    let active = true;
    let completed = false;
    const endpointPrefix = role === 'Coordinator' ? '/students/' : '/advising-students/';
    Promise.all(missingIds.map(id =>
      api(endpointPrefix + encodeURIComponent(id))
        .then(data => [id, data?.user?.fullName || data?.student?.user?.fullName || data?.student?.fullName || ''])
        .catch(() => [id, ''])
    )).then(entries => {
      completed = true;
      if (!active) return;
      const resolved = Object.fromEntries(entries.filter(([, name]) => Boolean(name)));
      if (Object.keys(resolved).length) setStudentNames(current => ({ ...current, ...resolved }));
    });
    return () => {
      active = false;
      if (!completed) missingIds.forEach(id => fetchedIds.delete(id));
    };
  }, [plans, details, role]);

  function resetListForCriteriaChange() {
    listGeneration.current += 1;
    setPlans([]);
    setPage(1);
    setHasMore(false);
    setLoading(true);
    setLoadingMore(false);
    setError('');
  }

  function updateFilter(name, value) {
    resetListForCriteriaChange();
    setFilters(current => ({ ...current, [name]: value }));
  }

  function clearAllCriteria() {
    setSearchInput('');
    if (!filterCount && !search) return;
    resetListForCriteriaChange();
    setFilters(emptyFilters);
    setSearch('');
  }

  function openPlan(id) {
    setDetails(null);
    setDetailError('');
    setDecisionError('');
    setDecisionNote('');
    setDecisionNotice(null);
    setDecisionOutcome(null);
    setSelectedId(id);
  }

  function closePlan() {
    if (decisionBusy) return;
    setSelectedId('');
    setDetails(null);
    setDetailError('');
    setDecisionError('');
    setDecisionNote('');
    setDecisionNotice(null);
  }

  async function submitDecision(status) {
    if (decisionInFlight.current) return;
    const body = graduationDecisionPayload(details, status, decisionNote);
    if (!body) {
      setDecisionError('Enter a response note of 1 to 2,000 characters before deciding.');
      return;
    }
    decisionInFlight.current = true;
    setDecisionBusy(true);
    setDecisionError('');
    try {
      const action = status === 'Accepted' ? 'Accept' : 'Reject';
      const confirmed = await askToConfirm(
        `${action} the submitted graduation plan for ${studentLabel(details.student, studentNames)}?${status === 'Rejected' ? ' It will return to its creating Advisor as a private draft.' : ''}`,
        { title: `${action} graduation plan`, confirmLabel: `${action} plan`, cancelLabel: 'Keep submitted plan', destructive: status === 'Rejected' }
      );
      if (!confirmed) return;
      const result = await api(`${submittedPlanDetailPath(details.id)}/decision`, { method: 'POST', body });
      setRevision(value => value + 1);
      if (status === 'Rejected') {
        setDecisionOutcome({ status, message: result.message, responseNote: result.decision.responseNote,
          decidedAt: result.decision.decidedAt });
        setSelectedId('');
        setDetails(null);
        setDetailError('');
        setDecisionNote('');
      } else {
        setDetails(current => current ? { ...current, status: result.plan.status, version: result.plan.version,
          responseNote: result.decision.responseNote, decidedAt: result.decision.decidedAt,
          decidedBy: result.decision.decidedBy, decisionHistory: result.decision.history } : current);
        setDecisionNote('');
        setDecisionNotice({ status, message: result.message });
      }
    } catch (err) {
      setDecisionError(err.message);
      if (err.status === 401) onError(err);
      if (err.status === 409) {
        setDetails(null);
        setDetailError('');
        setDetailRevision(value => value + 1);
        setRevision(value => value + 1);
      }
    } finally {
      decisionInFlight.current = false;
      setDecisionBusy(false);
    }
  }

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    const generation = listGeneration.current;
    setLoadingMore(true);
    setError('');
    try {
      const nextPage = page + 1;
      const result = await api(submittedPlansPath({ role, page: nextPage, filters, search }));
      if (generation !== listGeneration.current) return;
      setPlans(current => [...current, ...(result.plans || [])]);
      setPage(result.page || nextPage);
      setHasMore(Boolean(result.hasMore));
    } catch (err) {
      if (generation !== listGeneration.current) return;
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally { if (generation === listGeneration.current) setLoadingMore(false); }
  }

  const coordinator = role === 'Coordinator';
  const heading = coordinator ? 'Submitted graduation plans' : 'Graduation plans I submitted';
  const decisions = graduationDecisionHistory(details);

  return <section className="submitted-graduation-plans" aria-label={heading} aria-busy={loading || loadingMore}>
    {coordinator && <div className="advising-request-toolbar" role="search" aria-label="Filter submitted graduation plans">
      <div className="advising-request-filter-fields">
        <label className="advising-request-search-label" htmlFor="submitted-plan-search">Search
          <Icon name="search" size={16} className="advising-request-search-icon" />
          <input id="submitted-plan-search" type="search" maxLength={submittedPlanSearchLimit}
            placeholder="Student ID, Advisor name or email" value={searchInput}
            onChange={event => setSearchInput(event.target.value.slice(0, submittedPlanSearchLimit))} />
        </label>
        <label htmlFor="submitted-plan-status">Status
          <select id="submitted-plan-status" value={filters.status} disabled={loading}
            onChange={event => updateFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            {submittedPlanStatuses.map(status => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label htmlFor="submitted-plan-advisor">Advisor
          <select id="submitted-plan-advisor" value={filters.advisor} disabled={loading || advisorsLoading}
            onChange={event => updateFilter('advisor', event.target.value)}>
            <option value="">All Advisors</option>
            {advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
          </select>
        </label>
        <label htmlFor="submitted-plan-from">Submitted from
          <input id="submitted-plan-from" type="date" value={filters.from} disabled={loading}
            onChange={event => updateFilter('from', event.target.value)} />
        </label>
        <label htmlFor="submitted-plan-through">Submitted through
          <input id="submitted-plan-through" type="date" min={filters.from} value={filters.through} disabled={loading}
            onChange={event => updateFilter('through', event.target.value)} />
        </label>
        {hasFilters && <button type="button" className="advising-clear-link" disabled={loading} onClick={clearAllCriteria}>Clear filters</button>}
      </div>
      {advisorError && <p className="alert error" role="alert">Advisor options could not be loaded: {advisorError}</p>}
    </div>}

    {decisionOutcome && <div className="alert success submitted-plan-decision-outcome" role="status">
      <div><PlanStatus status={decisionOutcome.status} /><strong>{decisionOutcome.message}</strong></div>
      {decisionOutcome.decidedAt && <time dateTime={decisionOutcome.decidedAt}>{formatDate(decisionOutcome.decidedAt)}</time>}
      <p>{decisionOutcome.responseNote}</p>
      <ActionButton type="button" className="secondary" icon="close" onClick={() => setDecisionOutcome(null)}>Dismiss</ActionButton>
    </div>}

    {error && <div className="alert error" role="alert">{error}</div>}
    {loading && <LoadingIndicator label="Loading submitted graduation plans" />}
    {!loading && !error && plans.length === 0 && <p className="empty">
      {search || filterCount ? 'No submitted graduation plans match these filters.' : 'No submitted graduation plans yet.'}
    </p>}
    {!loading && plans.length > 0 && <>
      <p className="slot-change-review-summary" role="status">
        <strong>{plans.length} {plans.length === 1 ? 'plan' : 'plans'} shown</strong>
      </p>
      <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Submitted graduation plans table">
        <table className="student-table submitted-plans-table">
          <thead><tr><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead>
          <tbody>{plans.map(plan => {
            const name = studentName(plan.student, studentNames);
            return <tr key={plan.id}>
              <td><strong>{name || plan.student?.studentId || 'Student details unavailable'}</strong>
                {name && plan.student?.studentId && <span className="submitted-plan-student-id">{plan.student.studentId}</span>}</td>
              <td>{plan.advisor?.fullName || 'Advisor details unavailable'}</td>
              <td><time dateTime={plan.submittedAt}>{formatDate(plan.submittedAt)}</time></td>
              <td><PlanStatus status={plan.status} /></td>
              <td><ActionButton type="button" className="secondary" onClick={() => openPlan(plan.id)}>Open plan</ActionButton></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
    {!loading && hasMore && <div className="submitted-plans-more">
      <ActionButton type="button" className="secondary" disabled={loadingMore} loading={loadingMore} onClick={loadMore}>
        Load more plans
      </ActionButton>
    </div>}

    <dialog ref={detailsDialog} className="advising-detail-dialog" aria-label="Graduation plan details"
      onCancel={event => { if (decisionBusy) { event.preventDefault(); return; } closePlan(); }}
      onClick={event => { if (event.target === detailsDialog.current) closePlan(); }}>
      {selectedId && <>
        <header className="advising-dialog-header">
          <div className="advising-dialog-title-wrap">
            <div className="advising-dialog-pills">
              <span className="advising-dialog-type-pill"><Icon name="calendar" size={12} />Graduation plan</span>
              {details && <span className="advising-dialog-meta-pill">{details.courseCount ?? 0} {details.courseCount === 1 ? 'course' : 'courses'}</span>}
              {details?.status && <span className="advising-dialog-status" data-status={details.status}>{details.status}</span>}
            </div>
            <h2>
              <span>{details ? studentName(details.student, studentNames) || details.student?.studentId || 'Graduation plan details' : 'Graduation plan details'}</span>
              {details && studentName(details.student, studentNames) && details.student?.studentId && <span className="advising-dialog-student-id">{details.student.studentId}</span>}
            </h2>
          </div>
          <div className="advising-dialog-header-actions">
            <ActionButton type="button" className="secondary advising-dialog-refresh" disabled={decisionBusy || (!details && !detailError)} onClick={() => {
              setDetails(null); setDetailError(''); setDetailRevision(value => value + 1);
            }}>
              <Icon name="refresh" size={14} />Refresh
            </ActionButton>
            <ActionButton type="button" className="secondary advising-dialog-close" disabled={decisionBusy} onClick={closePlan} aria-label="Close graduation plan details">
              <Icon name="close" size={16} />
            </ActionButton>
          </div>
        </header>

        <div className="advising-dialog-body">
          {!details && !detailError && <LoadingIndicator label="Loading graduation-plan details" />}
          {detailError && <div className="alert error submitted-plan-error" role="alert">{detailError}
            <ActionButton type="button" className="secondary" onClick={() => {
              setDetailError(''); setDetailRevision(value => value + 1);
            }}>Try again</ActionButton>
          </div>}
          {details && <>
            <dl className="advising-detail-grid">
              <div><dt>Student</dt><dd>{studentName(details.student, studentNames) || details.student?.studentId || 'Unavailable'}{studentName(details.student, studentNames) && details.student?.studentId && <small>{details.student.studentId}</small>}</dd></div>
              <div><dt>Requesting Advisor</dt><dd>{details.advisor?.fullName || 'Advisor details unavailable'}</dd></div>
              <div><dt>Submitted</dt><dd><time dateTime={details.submittedAt}>{formatDate(details.submittedAt)}</time></dd></div>
              <div className="advising-detail-highlight"><dt>Assigned courses</dt><dd>{details.courseCount ?? 0}</dd></div>
            </dl>

            <PlannedCourses terms={details.terms} />

            {decisionNotice && <p className="alert success" role="status">{decisionNotice.message}</p>}
            {decisions.length > 0 && <section className="advising-detail-section advising-detail-section--dark" aria-labelledby="submitted-plan-history-title">
              <div className="advising-detail-section-head">
                <h3 id="submitted-plan-history-title"><Icon name="clock" size={16} />Decision history</h3>
              </div>
              <ol className="submitted-plan-history-list" role="list">{decisions.map((entry, index) => <li key={`${entry.decidedAt || entry.status}-${index}`}>
                <div>
                  <strong><PlanStatus status={entry.status} /> <span>by Coordinator</span></strong>
                  {entry.decidedAt && <time dateTime={entry.decidedAt}>{formatDate(entry.decidedAt)}</time>}
                </div>
                {entry.responseNote && <p>{entry.responseNote}</p>}
              </li>)}</ol>
            </section>}

            {coordinator && details.status === 'Submitted' && <section className="advising-decision-panel" aria-labelledby="submitted-plan-decision-title" aria-busy={decisionBusy}>
              <h3 id="submitted-plan-decision-title"><Icon name="check" size={16} />Coordinator decision</h3>
              <label htmlFor="submitted-plan-response-note">Response note
                <textarea id="submitted-plan-response-note" maxLength={2000} rows={4} value={decisionNote}
                  disabled={decisionBusy} aria-describedby="submitted-plan-note-help"
                  placeholder="Provide a response note before accepting or rejecting this plan..."
                  onChange={event => { setDecisionNote(event.target.value); setDecisionError(''); }} />
              </label>
              <p id="submitted-plan-note-help" className="advising-decision-help">Required, up to 2,000 characters. Acceptance confirms the remaining graduation requirements can be completed within one year of submission.</p>
              {decisionError && <p className="alert error" role="alert">{decisionError}</p>}
              <div className="advising-decision-actions">
                {graduationDecisionStatuses.map(status => <ActionButton key={status} type="button"
                  icon={status === 'Accepted' ? 'check' : 'close'} className={status === 'Accepted' ? 'primary' : 'danger'}
                  disabled={!canSubmitGraduationDecision({ role, status: details.status, busy: decisionBusy, responseNote: decisionNote })}
                  onClick={() => submitDecision(status)}>
                  {status === 'Accepted' ? 'Accept plan' : 'Reject plan'}
                </ActionButton>)}
                {decisionBusy && <LoadingIndicator label="Submitting graduation-plan decision" variant="inline" />}
              </div>
            </section>}
          </>}
        </div>
      </>}
    </dialog>
  </section>;
}
