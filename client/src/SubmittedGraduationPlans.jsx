import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { canSubmitGraduationDecision, graduationDecisionHistory, graduationDecisionPayload, graduationDecisionStatuses } from './graduationPlanDecisionUi';
import { submittedPlanDetailPath, submittedPlanSearchLimit, submittedPlanStatuses, submittedPlansPath } from './submittedGraduationPlansQuery';
import './RecordsPages.css';
import './SubmittedGraduationPlans.css';

const emptyFilters = { status: '', advisor: '', from: '', through: '' };
const formatDate = value => value ? new Date(value).toLocaleString('en-GB') : 'Not recorded';
const studentName = student => student?.fullName || student?.user?.fullName;
const studentLabel = student => [studentName(student), student?.studentId]
  .filter(Boolean).join(' · ') || 'Student details unavailable';
const termLabel = term => term
  ? [term.termCode, [term.season, term.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Term details unavailable'
  : 'Term details unavailable';

function PlanStatus({ status }) {
  return <span className="records-status submitted-plan-status" data-status={status}>{status}</span>;
}

function PlannedCourses({ terms }) {
  return <section className="records-results submitted-plan-terms" aria-labelledby="submitted-plan-courses-title">
    <h3 id="submitted-plan-courses-title"><Icon name="calendar" size={18} />Planned courses</h3>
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
  const decisionInFlight = useRef(false);
  const listGeneration = useRef(0);
  const searchField = useRef(null);

  const listPath = submittedPlansPath({ role, filters, search });
  const filterCount = Object.values(filters).filter(Boolean).length;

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

  function applySearch(value) {
    const normalized = value.trim().slice(0, submittedPlanSearchLimit);
    setSearchInput(normalized);
    if (normalized === search) return;
    resetListForCriteriaChange();
    setSearch(normalized);
  }

  function clearFilters() {
    if (!filterCount) return;
    resetListForCriteriaChange();
    setFilters(emptyFilters);
  }

  function clearSearch() {
    applySearch('');
    searchField.current?.focus();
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
    window.scrollTo({ top: 0, behavior: 'instant' });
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
        `${action} the submitted graduation plan for ${studentLabel(details.student)}?${status === 'Rejected' ? ' It will return to its creating Advisor as a private draft.' : ''}`,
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

  return <section className="records-page submitted-graduation-plans" aria-label={heading}>
    {selectedId ? <>
      <header className="student-search-panel submitted-plan-banner">
        <div className="submitted-plan-banner-title">
          <span className="submitted-plan-banner-icon"><Icon name="book" size={22} /></span>
          <div>
            <h2>{details ? studentName(details.student) || 'Graduation plan details' : 'Graduation plan details'}</h2>
            {details && <div className="submitted-plan-identity">
              {details.student?.studentId && <span className="student-profile-id">{details.student.studentId}</span>}
              <PlanStatus status={details.status} />
            </div>}
          </div>
        </div>
        <ActionButton type="button" className="secondary" icon="arrow" disabled={decisionBusy} onClick={() => {
          setSelectedId(''); setDetails(null); setDetailError('');
        }}>Back to submitted plans</ActionButton>
      </header>

      {!details && !detailError && <LoadingIndicator label="Loading graduation-plan details" />}
      {detailError && <div className="alert error submitted-plan-error" role="alert">{detailError}
        <ActionButton type="button" className="secondary" onClick={() => {
          setDetailError(''); setDetailRevision(value => value + 1);
        }}>Try again</ActionButton>
      </div>}
      {details && <>
        <section className="records-results submitted-plan-overview" aria-labelledby="submitted-plan-overview-title">
          <h3 id="submitted-plan-overview-title"><Icon name="panel" size={18} />Plan overview</h3>
          <dl className="student-profile-facts">
            <div><dt>Advisor</dt><dd>{details.advisor?.fullName || 'Advisor details unavailable'}
              {details.advisor?.email && <a className="submitted-plan-email" href={'mailto:' + details.advisor.email}>{details.advisor.email}</a>}</dd></div>
            <div><dt>Submitted</dt><dd><time dateTime={details.submittedAt}>{formatDate(details.submittedAt)}</time></dd></div>
            <div><dt>Assigned courses</dt><dd>{details.courseCount ?? 0}</dd></div>
          </dl>
        </section>

        <PlannedCourses terms={details.terms} />

        {decisionNotice && <p className="alert success" role="status">{decisionNotice.message}</p>}
        {decisions.length > 0 && <section className="records-results submitted-plan-decision-history" aria-labelledby="submitted-plan-history-title">
          <h3 id="submitted-plan-history-title"><Icon name="clock" size={18} />Decision history</h3>
          <ol className="submitted-plan-history-list" role="list">{decisions.map((entry, index) => <li key={`${entry.decidedAt || entry.status}-${index}`}>
            <div>
              <strong><PlanStatus status={entry.status} /> <span>by Coordinator</span></strong>
              {entry.decidedAt && <time dateTime={entry.decidedAt}>{formatDate(entry.decidedAt)}</time>}
            </div>
            {entry.responseNote && <p>{entry.responseNote}</p>}
          </li>)}</ol>
        </section>}
        {coordinator && details.status === 'Submitted' && <section className="records-results submitted-plan-decision" aria-labelledby="submitted-plan-decision-title" aria-busy={decisionBusy}>
          <h3 id="submitted-plan-decision-title"><Icon name="check" size={18} />Coordinator decision</h3>
          <label htmlFor="submitted-plan-response-note">Response note</label>
          <textarea id="submitted-plan-response-note" maxLength={2000} rows={4} value={decisionNote}
            disabled={decisionBusy} aria-describedby="submitted-plan-note-help"
            onChange={event => { setDecisionNote(event.target.value); setDecisionError(''); }} />
          <p id="submitted-plan-note-help" className="muted">Required, up to 2,000 characters. Acceptance confirms the remaining graduation requirements can be completed within one year of submission.</p>
          {decisionError && <p className="alert error" role="alert">{decisionError}</p>}
          <div className="submitted-plan-decision-actions">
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
    </> : <>
      {coordinator ? <div className="records-controls submitted-plan-controls">
        <form className="student-search-panel records-search submitted-plan-search" role="search" onSubmit={event => {
          event.preventDefault(); if (!loading) applySearch(searchInput);
        }}>
          <label htmlFor="submitted-plan-search">Search submitted plans</label>
          <div className="submitted-plan-search-row">
            <div className="search-input-wrapper">
              <Icon name="search" size={17} className="search-icon" />
              <input id="submitted-plan-search" ref={searchField} className="search-input-field" type="search" maxLength={submittedPlanSearchLimit}
                placeholder="Student ID, Advisor name or email" value={searchInput}
                onChange={event => setSearchInput(event.target.value.slice(0, submittedPlanSearchLimit))} />
              {(search || searchInput) && <ActionButton type="button" className="clear-search-btn" disabled={loading}
                aria-label="Clear search" title="Clear search" onClick={clearSearch}><Icon name="close" size={16} /></ActionButton>}
            </div>
            <ActionButton type="submit" className="primary search-btn" disabled={loading}>Search</ActionButton>
          </div>
        </form>
        <div className="records-filter-panel" role="group" aria-labelledby="submitted-plan-filters-title">
          <div className="records-filter-heading">
            <span className="student-filter-icon"><Icon name="filter" size={16} /></span>
            <h2 id="submitted-plan-filters-title">Filters</h2>
            {filterCount > 0 && <span className="active-filter-badge">{filterCount} active</span>}
            <div className="submitted-plan-filter-actions">
              {filterCount > 0 && (search || searchInput) && <ActionButton type="button" className="secondary" disabled={loading}
                onClick={clearFilters}>Clear filters</ActionButton>}
              <ActionButton type="button" className="secondary records-filter-clear"
                disabled={loading || (!search && !searchInput && !filterCount)} onClick={clearAllCriteria}>Clear all</ActionButton>
            </div>
          </div>
          <div className="records-filter-fields">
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
                {advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
              </select>
            </label>
            <label htmlFor="submitted-plan-from">Submitted from
              <input id="submitted-plan-from" type="date" value={filters.from} disabled={loading}
                onChange={event => updateFilter('from', event.target.value)} />
            </label>
            <label htmlFor="submitted-plan-through">Submitted through
              <input id="submitted-plan-through" type="date" value={filters.through} disabled={loading}
                onChange={event => updateFilter('through', event.target.value)} />
            </label>
          </div>
          {advisorError && <p className="alert error" role="alert">Advisor options could not be loaded: {advisorError}</p>}
        </div>
      </div> : <header className="student-search-panel submitted-plan-banner">
        <div className="submitted-plan-banner-title">
          <span className="submitted-plan-banner-icon"><Icon name="book" size={22} /></span>
          <div><h2>{heading}</h2><p>Track Coordinator decisions on your submitted plans.</p></div>
        </div>
      </header>}

      {decisionOutcome && <div className="alert success submitted-plan-decision-outcome" role="status">
        <div><PlanStatus status={decisionOutcome.status} /><strong>{decisionOutcome.message}</strong></div>
        {decisionOutcome.decidedAt && <time dateTime={decisionOutcome.decidedAt}>{formatDate(decisionOutcome.decidedAt)}</time>}
        <p>{decisionOutcome.responseNote}</p>
        <ActionButton type="button" className="secondary" icon="close" onClick={() => setDecisionOutcome(null)}>Dismiss</ActionButton>
      </div>}

      <section className="records-results submitted-plans-results" aria-labelledby="submitted-plans-results-title" aria-busy={loading || loadingMore}>
        <div className="records-results-heading">
          <h2 id="submitted-plans-results-title">{coordinator ? heading : 'Results'}</h2>
          {!loading && (!error || plans.length > 0) && <span className="results-count-badge" role="status">
            {plans.length} {plans.length === 1 ? 'plan' : 'plans'} shown
          </span>}
          <ActionButton type="button" className="secondary" disabled={loading || loadingMore} onClick={() => {
            setLoading(true); setError(''); setRevision(value => value + 1);
          }}>Refresh plans</ActionButton>
        </div>
        {error && <div className="alert error" role="alert">{error}</div>}
        {loading && <LoadingIndicator label="Loading submitted graduation plans" />}
        {!loading && !error && plans.length === 0 && <div className="empty">
          <h3>{search || filterCount ? 'No matching submitted graduation plans' : 'No submitted graduation plans'}</h3>
          <p>{search || filterCount ? 'Try changing or clearing the search and filters.' : 'Plans will appear here after an Advisor submits them.'}</p>
        </div>}
        {!loading && plans.length > 0 && <>
          <p className="records-scroll-hint">Scroll for more columns</p>
          <div className="records-table-scroll" tabIndex={0} role="region" aria-label="Submitted graduation plans table">
            <table className="student-table">
              <thead><tr><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col">Details</th></tr></thead>
              <tbody>{plans.map(plan => <tr key={plan.id}>
                <td><strong>{studentName(plan.student) || 'Student details unavailable'}</strong>
                  {plan.student?.studentId && <span className="submitted-plan-student-id">{plan.student.studentId}</span>}</td>
                <td>{plan.advisor?.fullName || 'Advisor details unavailable'}
                  {plan.advisor?.email && <span className="records-email">{plan.advisor.email}</span>}</td>
                <td><time dateTime={plan.submittedAt}>{formatDate(plan.submittedAt)}</time></td>
                <td><PlanStatus status={plan.status} /></td>
                <td><ActionButton type="button" className="secondary" onClick={() => openPlan(plan.id)}>Open plan</ActionButton></td>
              </tr>)}</tbody>
            </table>
          </div>
        </>}
        {!loading && hasMore && <div className="submitted-plans-more">
          <ActionButton type="button" className="secondary" disabled={loadingMore} loading={loadingMore} onClick={loadMore}>
            Load more plans
          </ActionButton>
        </div>}
      </section>
    </>}
  </section>;
}
