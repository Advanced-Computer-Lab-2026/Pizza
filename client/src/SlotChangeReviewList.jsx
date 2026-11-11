import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { slotChangeStatusInfo, formatDateTime } from './slotChangeRequestFormat';
import {
  scopeText, summaryText, studentName, studentMeta, courseLabel, currentGroupLabel, advisorLabel, pageRange,
  SEARCH_LIMIT, normalizeSearch, listPath, emptyTitle
} from './slotChangeReviewFormat';
import './SlotChangeReview.css';

// REQ 43: Advisors see slot-change requests from their assigned advising students; Coordinators see all.
// REQ 44: search by student ID, student name or course code. Read only; filtering and opening a
// request are separate requirements (REQ 45-46).
export default function SlotChangeReviewList({ role, onError }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState({ status: '', advisor: '', course: '', from: '', to: '' });
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const filterKey = JSON.stringify(filters);
  const requestKey = `${page}:${search}:${filterKey}:${revision}`;
  // A new search always starts on the first page.
  const applySearch = value => { setSearch(normalizeSearch(value)); setPage(1); };

  useEffect(() => {
    let active = true;
    api(listPath({ page, search, ...filters })).then(data => {
      if (active) setResult({ key: requestKey, data, error: '' });
    }).catch(err => {
      if (!active) return;
      setResult({ key: requestKey, data: null, error: err.message });
      if (err.status === 401) onError?.(err);
    });
    return () => { active = false; };
  }, [page, search, filters, filterKey, requestKey, onError]);

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const loading = result?.key !== requestKey;
  const data = result?.data;
  const requests = data?.requests || [];
  const showAdvisor = role === 'Coordinator';
  const updateFilter = (key, value) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const clearFilters = () => { setFilters({ status: '', advisor: '', course: '', from: '', to: '' }); setPage(1); };
  const hasFilters = Object.values(filters).some(Boolean);

  return <section className="slot-change-review" aria-label="Slot-change requests list" aria-busy={loading}>
    <div className="slot-change-review-heading">
      <p className="muted">{scopeText(role)}</p>
      <ActionButton type="button" className="secondary" onClick={refresh} disabled={loading}>Refresh list</ActionButton>
    </div>

    <form className="advising-search slot-change-review-search" role="search" onSubmit={event => { event.preventDefault(); applySearch(searchInput); }}>
      <label htmlFor="slot-change-search-input">Search slot-change requests</label>
      <div className="advising-search-row">
        <input id="slot-change-search-input" className="search-input" type="search" maxLength={SEARCH_LIMIT} value={searchInput}
          placeholder="Student ID (e.g. 64-12345), student name or course code (e.g. MATH103)" onChange={event => {
            setSearchInput(event.target.value);
            // Emptying the box (typing or the browser's clear button) brings back the full list.
            if (!event.target.value.trim() && search) applySearch('');
          }} />
        <ActionButton type="submit" className="primary" disabled={loading}>Search</ActionButton>
        {(search || searchInput.trim()) && <ActionButton type="button" className="secondary" disabled={loading}
          onClick={() => { setSearchInput(''); applySearch(''); }}>Clear search</ActionButton>}
      </div>
    </form>

    <div className="slot-change-review-filters" aria-label="Filter slot-change requests">
      <label>Status<select value={filters.status} onChange={event => updateFilter('status', event.target.value)}>
        <option value="">All statuses</option>{Object.keys(slotChangeStatusInfo).map(status => <option key={status}>{status}</option>)}
      </select></label>
      <label>Advisor<select value={filters.advisor} onChange={event => updateFilter('advisor', event.target.value)}>
        <option value="">All advisors</option>{(data?.filters?.advisors || []).map(advisor => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}
      </select></label>
      <label>Course<select value={filters.course} onChange={event => updateFilter('course', event.target.value)}>
        <option value="">All courses</option>{(data?.filters?.courses || []).map(course => <option key={course._id} value={course._id}>{course.courseCode} — {course.title}</option>)}
      </select></label>
      <label>Submitted from<input type="date" value={filters.from} onChange={event => updateFilter('from', event.target.value)} /></label>
      <label>Submitted to<input type="date" value={filters.to} onChange={event => updateFilter('to', event.target.value)} /></label>
      {hasFilters && <ActionButton type="button" className="secondary" onClick={clearFilters} disabled={loading}>Clear filters</ActionButton>}
    </div>

    {loading && <p role="status">Loading slot-change requests…</p>}
    {!loading && result?.error && <div className="alert error" role="alert">{result.error}{' '}
      <ActionButton type="button" className="secondary" onClick={refresh}>Try again</ActionButton></div>}

    {!loading && data && requests.length === 0 && <div className="empty slot-change-review-empty" role="status">
      <strong>{emptyTitle({ page, search })}</strong>
      <p>{page > 1 ? 'Go back to the previous page.' : data.message ||
        'Advising students submit these from their weekly schedule while it is Ready for Student Review.'}</p>
      {page > 1 && <ActionButton type="button" className="secondary" onClick={() => setPage(1)}>Back to first page</ActionButton>}
      {page === 1 && search && <ActionButton type="button" className="secondary" onClick={() => { setSearchInput(''); applySearch(''); }}>Clear search</ActionButton>}
    </div>}

    {!loading && requests.length > 0 && <>
      <p className="slot-change-review-summary" role="status"><strong>{summaryText(data)}</strong>{data.search && <> matching <q>{data.search}</q></>} <span className="muted">· {pageRange(data)}</span></p>
      <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Slot-change requests table">
        <table className="slot-change-review-table">
          <thead><tr>
            <th scope="col">Student</th>
            <th scope="col">Course and component</th>
            <th scope="col">Current group</th>
            <th scope="col">Preference note</th>
            <th scope="col">Status</th>
            <th scope="col">Submitted</th>
            {showAdvisor && <th scope="col">Advisor</th>}
          </tr></thead>
          <tbody>{requests.map(request => <tr key={request.id} className={request.status === 'Pending' ? 'is-pending' : undefined}>
            <td><strong>{studentName(request.student)}</strong><span className="cell-meta">{studentMeta(request.student)}</span></td>
            <td>{courseLabel(request)}<span className="cell-meta">{request.componentType}</span></td>
            <td>{currentGroupLabel(request)}</td>
            <td className="slot-change-note">{request.preferenceNote || <span className="muted">None</span>}</td>
            <td><span className={`badge ${slotChangeStatusInfo[request.status]?.badge || 'badge-status-neutral'}`}>{request.status}</span></td>
            <td>{formatDateTime(request.submittedAt) || 'Not recorded'}</td>
            {showAdvisor && <td>{advisorLabel(request.advisor)}{request.advisor?.email && <span className="cell-meta">{request.advisor.email}</span>}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </>}

    {!loading && data && (page > 1 || data.hasMore) && <div className="draft-actions slot-change-review-pages">
      <ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous page</ActionButton>
      <span>Page {page}</span>
      <ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => setPage(value => value + 1)}>Next page</ActionButton>
    </div>}
  </section>;
}
