import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { examDate } from './examPeriodForm';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import ExamSchedulingPriorities from './ExamSchedulingPriorities';
import ExamCandidates from './ExamCandidates';
import ExamTimetableReview from './ExamTimetableReview';
import './AcademicTermsView.css';
import './ExamPreparation.css';

const PAGE_SIZE = 5;

export default function ExamPreparation({ onError }) {
  const [refresh, setRefresh] = useState(0);
  const [periodList, setPeriodList] = useState(null);
  const [periodId, setPeriodId] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [view, setView] = useState('courses');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [priorityDrafts, setPriorityDrafts] = useState({});
  const rememberPriorityDraft = useCallback((id, draft) => setPriorityDrafts(previous => ({ ...previous, [id]: draft })), []);
  const key = `${periodId}:${refresh}`;

  useEffect(() => {
    let active = true;
    api('/exam-preparation/periods').then(response => {
      if (active) {
        setPeriodList({ refresh, periods: response.periods });
        setPeriodId(previous => response.periods.some(period => period.id === previous && period.term)
          ? previous : response.periods.find(period => period.term)?.id || '');
      }
    }).catch(err => {
      if (active) { setPeriodList({ refresh, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [refresh, onError]);

  useEffect(() => {
    if (!periodId) return undefined;
    let active = true;
    api('/exam-preparation/' + encodeURIComponent(periodId)).then(data => {
      if (active) setSnapshot({ key, data });
    }).catch(err => {
      if (active) { setSnapshot({ key, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [periodId, key, onError]);

  const listLoading = periodList?.refresh !== refresh;
  const periods = periodList?.periods || [];
  const selectedPeriod = periods.find(period => period.id === periodId);
  const terms = [...new Map(periods.filter(period => period.term).map(period => [period.term.id, period.term])).values()];
  const termPeriods = periods.filter(period => period.term?.id === selectedPeriod?.term?.id);
  const loading = listLoading || Boolean(periodId && snapshot?.key !== key);
  const data = !loading && snapshot?.key === key ? snapshot.data : null;
  const error = !listLoading && periodList?.error || !loading && snapshot?.key === key && snapshot.error;
  const query = search.trim().toLowerCase();
  const courseMap = new Map((data?.courses || []).map(course => [course.id, course]));
  const pairs = (data?.conflictEdges || []).map(edge => ({ ...edge,
    first: courseMap.get(edge.courseA), second: courseMap.get(edge.courseB)
  })).sort((a, b) => b.weight - a.weight || a.first.courseCode.localeCompare(b.first.courseCode) || a.second.courseCode.localeCompare(b.second.courseCode));
  const rows = view === 'courses' ? (data?.courses || []).filter(course => `${course.courseCode} ${course.title}`.toLowerCase().includes(query))
    : pairs.filter(pair => `${pair.first.courseCode} ${pair.first.title} ${pair.second.courseCode} ${pair.second.title}`.toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const showingRegistrations = view === 'courses' || view === 'pairs';

  function selectPeriod(id) { setPeriodId(id); setSearch(''); setPage(1); }
  function selectView(next) { setView(next); setSearch(''); setPage(1); }

  return <section className="terms-page exam-preparation-page" aria-label="Examination preparation" aria-busy={loading}>
    <header className="terms-hero">
      <div className="terms-hero-copy"><span className="terms-hero-icon" aria-hidden="true"><Icon name="calendar" size={24} /></span>
        <div><h2>Exam preparation</h2><p>Review examination courses, confirmed registrations and shared students.</p></div>
      </div>
      <div className="terms-hero-actions"><ActionButton type="button" className="secondary terms-refresh-btn" disabled={loading}
        onClick={() => setRefresh(value => value + 1)}>Refresh registrations</ActionButton></div>
    </header>

    {periods.length > 0 && <div className="terms-toolbar exam-preparation-filters">
      <label>Academic term<select value={selectedPeriod?.term?.id || ''} disabled={listLoading}
        onChange={event => selectPeriod(periods.find(period => period.term?.id === event.target.value)?.id || '')}>
        <option value="" disabled>Select an academic term</option>
        {terms.map(term => <option key={term.id} value={term.id}>{term.termCode} · {term.season} {term.year}</option>)}
      </select></label>
      <label>Examination period<select value={periodId} disabled={listLoading} onChange={event => selectPeriod(event.target.value)}>
        <option value="" disabled>Select an examination period</option>
        {termPeriods.map(period => <option key={period.id} value={period.id}>{period.type} · {examDate(period.startDate)} – {examDate(period.endDate)}</option>)}
      </select></label>
    </div>}
    {loading && <LoadingIndicator label="Loading examination courses and confirmed registrations" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {error && selectedPeriod && <>
      <ActionButton type="button" className="secondary" onClick={() => selectView('review')}>Review saved timetable</ActionButton>
      {view === 'review' && <ExamTimetableReview key={periodId} periodId={periodId} onError={onError} onCandidates={() => selectView('candidates')} />}
    </>}
    {!loading && !error && !periodId && <div className="terms-empty"><h3>No examination periods available</h3><p>An Administrator must configure an examination period for an academic term first.</p></div>}

    {data && <>
      {showingRegistrations && <><div className="terms-stats" aria-label="Examination registration summary">
        <article className="terms-stat-card stat-black"><span className="terms-stat-icon" aria-hidden="true"><Icon name="book" size={20} /></span>
          <div><strong>{data.totals.courses}</strong><span>Courses requiring examinations</span></div></article>
        <article className="terms-stat-card stat-red"><span className="terms-stat-icon" aria-hidden="true"><Icon name="people" size={20} /></span>
          <div><strong>{data.totals.studentsWithExams}</strong><span>Students with examinations</span></div></article>
        <article className="terms-stat-card stat-gold"><span className="terms-stat-icon" aria-hidden="true"><Icon name="check" size={20} /></span>
          <div><strong>{data.totals.registrations}</strong><span>Confirmed course registrations</span></div></article>
      </div>
      <p className="exam-preparation-note">Normal students: <strong>{data.totals.normalStudents}</strong> · Advising students: <strong>{data.totals.advisingStudents}</strong> · Exempt courses: <strong>{data.totals.exemptCourses}</strong>.
        {' '}Only confirmed registrations are included. Courses with no registrations still require an examination.
      </p>
      </>}
      <div className="exam-preparation-tools">
        <div className="terms-season-pills" role="tablist" aria-label="Examination preparation details">
          <button type="button" role="tab" className="terms-season-pill" id="exam-preparation-courses" aria-controls="exam-preparation-results" aria-selected={view === 'courses'}
            onClick={() => selectView('courses')}>Courses ({data.totals.courses})</button>
          <button type="button" role="tab" className="terms-season-pill" id="exam-preparation-pairs" aria-controls="exam-preparation-results" aria-selected={view === 'pairs'}
            onClick={() => selectView('pairs')}>Shared students ({data.totals.conflictPairs})</button>
          <button type="button" role="tab" className="terms-season-pill" id="exam-preparation-priorities" aria-controls="exam-preparation-results" aria-selected={view === 'priorities'}
            onClick={() => selectView('priorities')}>Scheduling priorities</button>
          <button type="button" role="tab" className="terms-season-pill" id="exam-preparation-candidates" aria-controls="exam-preparation-results" aria-selected={view === 'candidates'}
            onClick={() => selectView('candidates')}>Candidate timetables</button>
          <button type="button" role="tab" className="terms-season-pill" id="exam-preparation-review" aria-controls="exam-preparation-results" aria-selected={view === 'review'}
            onClick={() => selectView('review')}>Review and publish</button>
        </div>
        {showingRegistrations && <input type="search" aria-label={view === 'courses' ? 'Search examination courses' : 'Search course pairs'} placeholder="Search by course code or title"
          value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />}
      </div>
      <div id="exam-preparation-results" role="tabpanel" aria-labelledby={`exam-preparation-${view}`}>
        {view === 'review' ? <ExamTimetableReview key={periodId} periodId={periodId} onError={onError} onCandidates={() => selectView('candidates')} /> : view === 'priorities' ? <ExamSchedulingPriorities key={periodId} periodId={periodId} initialDraft={priorityDrafts[periodId]}
          onDraftChange={rememberPriorityDraft} onError={onError} onGenerateCandidates={() => selectView('candidates')} /> : view === 'candidates' ?
          <ExamCandidates key={periodId} periodId={periodId} onError={onError} onReviewPriorities={() => selectView('priorities')} /> : <>
        {view === 'pairs' && <p className="exam-preparation-note">Each pair shows how many confirmed students take both courses. These examinations must be placed at different times.</p>}
        {!visible.length ? <div className="terms-empty"><h3>{query ? 'No matching courses' : view === 'pairs' ? 'No courses share students' : 'No courses require examinations'}</h3>
          <p>{query ? 'Try a different course code or title.' : view === 'pairs' ? 'No confirmed student is registered in more than one examination course.' : 'There are no published non-exempt course offerings for this period.'}</p></div>
          : <ul className="exam-preparation-list" aria-label={view === 'courses' ? 'Examination courses' : 'Shared student course pairs'}>
            {visible.map(row => view === 'courses' ? <li key={row.id}>
              <div className="exam-preparation-course"><strong>{row.courseCode}</strong><span>{row.title}</span></div>
              <div className="exam-preparation-count"><strong>{row.registrations} confirmed {row.registrations === 1 ? 'registration' : 'registrations'}</strong><span>Normal {row.normalRegistrations} · Advising {row.advisingRegistrations}</span></div>
            </li> : <li key={`${row.courseA}:${row.courseB}`}>
              <div className="exam-preparation-course"><strong>{row.first.courseCode} ↔ {row.second.courseCode}</strong><span>{row.first.title} · {row.second.title}</span></div>
              <strong className="exam-shared-count">{row.weight} shared {row.weight === 1 ? 'student' : 'students'}</strong>
            </li>)}
          </ul>}
        </>}
      </div>
      {showingRegistrations && rows.length > 0 && <nav className="exam-preparation-pagination" aria-label="Examination data pages">
        <ActionButton type="button" className="secondary" icon="arrow" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</ActionButton>
        <span role="status">Page {currentPage} of {pages} · {rows.length} {view === 'courses' ? 'courses' : 'pairs'}</span>
        <ActionButton type="button" className="secondary" icon="chevron" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</ActionButton>
      </nav>}
      {showingRegistrations && <p className="exam-preparation-updated">Retrieved {new Date(data.retrievedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo). Refresh to include registration or offering changes.</p>}
    </>}
  </section>;
}
