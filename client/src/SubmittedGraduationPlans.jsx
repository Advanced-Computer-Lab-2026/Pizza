import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { canSubmitGraduationDecision, graduationDecisionHistory, graduationDecisionPayload } from './graduationPlanDecisionUi';
import { submittedPlanDetailPath, submittedPlanSearchLimit, submittedPlanStatuses, submittedPlansPath } from './submittedGraduationPlansQuery';
import './SubmittedGraduationPlans.css';

const emptyFilters = { status: '', advisor: '', from: '', through: '' };
const formatDate = value => value ? new Date(value).toLocaleString('en-GB') : 'Not recorded';
const studentLabel = student => [student?.fullName || student?.user?.fullName, student?.studentId]
  .filter(Boolean).join(' · ') || 'Student details unavailable';
const termLabel = term => term
  ? [term.termCode, [term.season, term.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Term details unavailable'
  : 'Term details unavailable';
const courseLabel = course => course
  ? [course.courseCode, course.title, Number.isFinite(course.credits) ? `${course.credits} credits` : null]
    .filter(Boolean).join(' — ') || 'Course details unavailable'
  : 'Course details unavailable';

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

  const listPath = submittedPlansPath({ role, filters, search });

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
    if (Object.values(filters).every(value => !value)) return;
    resetListForCriteriaChange();
    setFilters(emptyFilters);
  }

  function clearSearch() {
    setSearchInput('');
    applySearch('');
  }

  function clearAllCriteria() {
    resetListForCriteriaChange();
    setFilters(emptyFilters);
    setSearchInput('');
    setSearch('');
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
      const confirmed = await askToConfirm(
        `${status === 'Accepted' ? 'Accept' : 'Reject'} the submitted graduation plan for ${studentLabel(details.student)}?${status === 'Rejected' ? ' It will return to its creating Advisor as a private draft.' : ''}`,
        { title: `${status} graduation plan`, confirmLabel: `${status} plan`, cancelLabel: 'Keep submitted plan', destructive: status === 'Rejected' }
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

  const heading = role === 'Coordinator' ? 'Submitted graduation plans' : 'Graduation plans I submitted';

  return <section className="submitted-graduation-plans" aria-label={heading} aria-busy={loading || loadingMore}>
    {selectedId ? <>
        <ActionButton type="button" className="text-button" onClick={() => { setSelectedId(''); setDetails(null); setDetailError(''); }}>
        ← Back to submitted plans
      </ActionButton>
      <div className="list-heading"><h2>Graduation plan details</h2></div>
      {!details && !detailError && <LoadingIndicator label="Loading graduation-plan details" />}
      {detailError && <div className="alert error" role="alert">{detailError}</div>}
      {details && <article className="profile-card submitted-plan-detail">
        <h3>{studentLabel(details.student)}</h3>
        <dl className="details">
          <div><dt>Student</dt><dd>{studentLabel(details.student)}</dd></div>
          <div><dt>Advisor</dt><dd>{details.advisor?.fullName || 'Advisor details unavailable'}{details.advisor?.email && <><br />{details.advisor.email}</>}</dd></div>
          <div><dt>Submitted</dt><dd>{formatDate(details.submittedAt)}</dd></div>
          <div><dt>Current status</dt><dd><span className="submitted-plan-status">{details.status}</span></dd></div>
          <div><dt>Assigned courses</dt><dd>{details.courseCount ?? 0}</dd></div>
        </dl>
        <section className="submitted-plan-terms" aria-label="Planned courses by term">
          <h4>Planned courses</h4>
          {!details.terms?.length ? <p>No term assignments are recorded.</p> : <ul>
            {details.terms.map((group, index) => <li key={`${group.term?.termCode || 'term'}-${index}`}>
              <strong>Term: {termLabel(group.term)}</strong>
              {!group.courses?.length ? <p>No courses assigned.</p> : <ul>{group.courses.map((course, courseIndex) => <li key={`${course.course?.courseCode || 'course'}-${courseIndex}`}>
                Course: {courseLabel(course.course)}{course.isExitExam ? ' · Approved exit exam' : ''}
              </li>)}</ul>}
            </li>)}
          </ul>}
        </section>
        {decisionNotice && <p className="alert success" role="status">{decisionNotice.message}</p>}
        {graduationDecisionHistory(details).length > 0 && <section className="submitted-plan-decision-history" aria-label="Graduation-plan decision history">
          <h4>Decision history</h4>
          <ol>{graduationDecisionHistory(details).map((entry, index) => <li key={`${entry.decidedAt || entry.status}-${index}`}>
            <strong>{entry.status} by Coordinator</strong>
            {entry.decidedAt && <time dateTime={entry.decidedAt}>{formatDate(entry.decidedAt)}</time>}
            <p>{entry.responseNote}</p>
          </li>)}</ol>
        </section>}
        {role === 'Coordinator' && details.status === 'Submitted' && <section className="submitted-plan-decision" aria-label="Decide submitted graduation plan" aria-busy={decisionBusy}>
          <h4>Coordinator decision</h4>
          <label htmlFor="submitted-plan-response-note">Response note</label>
          <textarea id="submitted-plan-response-note" maxLength={2000} rows={4} value={decisionNote}
            disabled={decisionBusy} aria-describedby="submitted-plan-note-help"
            onChange={event => { setDecisionNote(event.target.value); setDecisionError(''); }} />
          <p id="submitted-plan-note-help" className="muted">Required, up to 2,000 characters. Acceptance confirms the remaining graduation requirements can be completed within one year of submission.</p>
          {decisionError && <p className="alert error" role="alert">{decisionError}</p>}
          <div className="submitted-plan-decision-actions">
            {['Accepted', 'Rejected'].map(status => <ActionButton key={status} type="button"
              className={status === 'Accepted' ? 'primary' : 'secondary'} disabled={!canSubmitGraduationDecision({
                role, status: details.status, busy: decisionBusy, responseNote: decisionNote
              })} onClick={() => submitDecision(status)}>
              {decisionBusy ? 'Submitting decision…' : `${status === 'Accepted' ? 'Accept' : 'Reject'} plan`}
            </ActionButton>)}
          </div>
        </section>}
      </article>}
    </> : <>
      <div className="list-heading">
        <div><h2>{heading}</h2><p>{role === 'Coordinator'
          ? 'Submitted plans are shown here; private Advisor drafts are not included.'
          : 'Only submitted plans created by your Advisor account are shown.'}</p></div>
        <ActionButton type="button" className="secondary" disabled={loading || loadingMore} onClick={() => { setLoading(true); setError(''); setRevision(value => value + 1); }}>
          Refresh plans
        </ActionButton>
      </div>
      {role === 'Coordinator' && <div className="submitted-plan-controls">
        <form className="submitted-plan-search" role="search" onSubmit={event => { event.preventDefault(); applySearch(searchInput); }}>
          <label htmlFor="submitted-plan-search">Search submitted plans</label>
          <div className="submitted-plan-search-row">
            <input id="submitted-plan-search" type="search" maxLength={submittedPlanSearchLimit}
              placeholder="Student ID, Advisor name or GUC email" value={searchInput}
              onChange={event => setSearchInput(event.target.value.slice(0, submittedPlanSearchLimit))} />
            <ActionButton type="submit" className="primary" disabled={loading}>Search</ActionButton>
            {(search || searchInput) && <ActionButton type="button" className="secondary" disabled={loading} onClick={clearSearch}>Clear search</ActionButton>}
          </div>
        </form>
        <div className="submitted-plan-filters" role="group" aria-label="Filter submitted graduation plans">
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
          <div className="submitted-plan-filter-actions">
            <ActionButton type="button" className="secondary" disabled={loading || Object.values(filters).every(value => !value)} onClick={clearFilters}>Clear filters</ActionButton>
            <ActionButton type="button" className="secondary" disabled={loading || (!search && !searchInput && Object.values(filters).every(value => !value))} onClick={clearAllCriteria}>Clear all</ActionButton>
          </div>
        </div>
        {advisorError && <p className="alert error" role="alert">Advisor options could not be loaded: {advisorError}</p>}
      </div>}
      {decisionOutcome && <div className="alert success submitted-plan-decision-outcome" role="status">
        <strong>{decisionOutcome.message}</strong>
        <p>Decision: {decisionOutcome.status}{decisionOutcome.decidedAt && <> · {formatDate(decisionOutcome.decidedAt)}</>}</p>
        <p>Response note: {decisionOutcome.responseNote}</p>
        <ActionButton type="button" className="text-button" onClick={() => setDecisionOutcome(null)}>Dismiss</ActionButton>
      </div>}
      {error && <div className="alert error" role="alert">{error}</div>}
      {loading && <LoadingIndicator label="Loading submitted graduation plans" />}
      {!loading && !error && plans.length === 0 && <div className="empty">
        <h2>{role === 'Coordinator' && (search || Object.values(filters).some(Boolean)) ? 'No matching submitted graduation plans' : 'No submitted graduation plans'}</h2>
        <p>{role === 'Coordinator' && (search || Object.values(filters).some(Boolean))
          ? 'Try changing or clearing the search and filters.'
          : 'Plans will appear here after an Advisor submits them.'}</p>
      </div>}
      {!loading && plans.length > 0 && <div className="submitted-plans-scroll">
        <table className="student-table">
          <thead><tr><th scope="col">Student</th><th scope="col">Advisor</th><th scope="col">Submitted</th><th scope="col">Current status</th><th scope="col">Details</th></tr></thead>
          <tbody>{plans.map(plan => <tr key={plan.id}>
            <td>{studentLabel(plan.student)}</td>
            <td>{plan.advisor?.fullName || 'Advisor details unavailable'}{plan.advisor?.email && <><br /><span className="muted">{plan.advisor.email}</span></>}</td>
            <td>{formatDate(plan.submittedAt)}</td>
            <td><span className="submitted-plan-status">{plan.status}</span></td>
            <td><ActionButton type="button" className="secondary" onClick={() => { setDetails(null); setDetailError(''); setDecisionError(''); setDecisionNote(''); setDecisionNotice(null); setDecisionOutcome(null); setSelectedId(plan.id); }}>Open plan</ActionButton></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!loading && hasMore && <div className="submitted-plans-more">
        <ActionButton type="button" className="secondary" disabled={loadingMore} loading={loadingMore} onClick={loadMore}>
          Load more plans
        </ActionButton>
      </div>}
    </>}
  </section>;
}
