import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import ExamSchedulingPriorities from './ExamSchedulingPriorities';
import ExamCandidates from './ExamCandidates';
import ExamTimetableReview from './ExamTimetableReview';
import './ExamPreparation.css';

const PAGE_SIZE = 5;
const periodDates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const STEPS = [
  ['priorities', 'AI priorities', 'sparkles'],
  ['candidates', 'Choose a draft', 'grid'],
  ['review', 'Edit & publish', 'check'],
];

function Registrations({ data, onRefresh, busy }) {
  const [view, setView] = useState('courses');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = search.trim().toLowerCase();
  const courseMap = new Map(data.courses.map(course => [course.id, course]));
  const pairs = data.conflictEdges.map(edge => ({
    ...edge, first: courseMap.get(edge.courseA), second: courseMap.get(edge.courseB),
  })).sort((a, b) => b.weight - a.weight || a.first.courseCode.localeCompare(b.first.courseCode) ||
    a.second.courseCode.localeCompare(b.second.courseCode));
  const rows = view === 'courses'
    ? data.courses.filter(course => [course.courseCode, course.title].join(' ').toLowerCase().includes(query))
    : pairs.filter(({ first, second }) => [first.courseCode, first.title, second.courseCode, second.title].join(' ').toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);

  return <details className="exam-registrations">
    <summary><Icon name="people" size={18} /> Registrations</summary>
    <div className="exam-registrations-content">
      <div className="exam-section-heading">
        <div className="exam-toggle" aria-label="Registration view">
          {[['courses', 'Courses', data.totals.courses], ['pairs', 'Shared students', data.totals.conflictPairs]].map(([id, label, total]) =>
            <button type="button" key={id} aria-pressed={view === id} onClick={() => { setView(id); setSearch(''); setPage(1); }}>{label} ({total})</button>)}
        </div>
        <ActionButton type="button" className="secondary" onClick={onRefresh} disabled={busy}>Refresh registrations</ActionButton>
      </div>
      <input type="search" aria-label={view === 'courses' ? 'Search examination courses' : 'Search course pairs'} placeholder="Search by course code or title"
        value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} />
      {!rows.length ? <p className="exam-note">{query ? 'No matches' : view === 'pairs' ? 'No courses share students' : 'No courses require exams'}</p>
        : <ul className="exam-data-list" aria-label={view === 'courses' ? 'Examination courses' : 'Shared student course pairs'}>
          {rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map(row => view === 'courses'
            ? <li key={row.id}><div><strong>{row.courseCode}</strong><span>{row.title}</span></div>
              <div><strong>{row.registrations} confirmed</strong><span>Normal {row.normalRegistrations} · Advising {row.advisingRegistrations}</span></div></li>
            : <li key={row.courseA + ':' + row.courseB}><div><strong>{row.first.courseCode} ↔ {row.second.courseCode}</strong>
              <span>{row.first.title} · {row.second.title}</span></div><strong>{row.weight} shared</strong></li>)}
        </ul>}
      {pages > 1 && <nav className="exam-preparation-pagination" aria-label="Examination data pages">
        <ActionButton type="button" className="secondary" icon="arrow" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</ActionButton>
        <span>Page {currentPage} of {pages}</span>
        <ActionButton type="button" className="secondary" icon="chevron" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</ActionButton>
      </nav>}
    </div>
  </details>;
}

export default function ExamPreparation({ onError }) {
  const [refresh, setRefresh] = useState(0);
  const [periodList, setPeriodList] = useState(null);
  const [periodId, setPeriodId] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [view, setView] = useState('priorities');
  const [busy, setBusy] = useState(false);
  const [priorityDrafts, setPriorityDrafts] = useState({});
  const [initialCandidates, setInitialCandidates] = useState(null);
  const [initialTimetable, setInitialTimetable] = useState(null);
  const stage = useRef(null);
  const focusNextStage = useRef(false);
  const key = periodId + ':' + refresh;

  useEffect(() => {
    let active = true;
    api('/exam-preparation/periods').then(response => {
      if (!active) return;
      setPeriodList({ refresh, periods: response.periods });
      setPeriodId(previous => response.periods.some(period => period.id === previous && period.term)
        ? previous : response.periods.find(period => period.term)?.id || '');
    }).catch(error => {
      if (active) { setPeriodList({ refresh, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [refresh, onError]);

  useEffect(() => {
    if (!periodId) return undefined;
    let active = true;
    api('/exam-preparation/' + encodeURIComponent(periodId)).then(data => {
      if (active) setSnapshot({ key, data });
    }).catch(error => {
      if (active) { setSnapshot({ key, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [periodId, key, onError]);

  useEffect(() => {
    if (focusNextStage.current) {
      focusNextStage.current = false;
      stage.current?.focus();
    }
  }, [view]);

  const listLoading = periodList?.refresh !== refresh;
  const periods = periodList?.periods || [];
  const selectedPeriod = periods.find(period => period.id === periodId);
  const terms = [...new Map(periods.filter(period => period.term).map(period => [period.term.id, period.term])).values()];
  const termPeriods = periods.filter(period => period.term?.id === selectedPeriod?.term?.id);
  const loading = listLoading || Boolean(periodId && snapshot?.key !== key);
  const data = !loading && snapshot?.key === key ? snapshot.data : null;
  const registrationData = data || (loading && snapshot?.key.startsWith(periodId + ':') ? snapshot.data : null);
  const error = !loading ? periodList?.error || snapshot?.error : '';

  function selectView(next) {
    setView(next);
    setInitialCandidates(null);
    setInitialTimetable(null);
  }

  function selectPeriod(id) {
    setPeriodId(id);
    selectView('priorities');
  }

  function refreshRegistrations() {
    setInitialCandidates(null);
    setInitialTimetable(null);
    setRefresh(value => value + 1);
  }

  return <section className="exam-preparation-page" aria-label="Examination preparation" aria-busy={loading}>
    <header className="exam-workspace-header">
      <div className="exam-workspace-title">
        <span className="exam-workspace-icon"><Icon name="calendar" size={25} /></span>
        <h2>Exam preparation</h2>
      </div>
      {terms.length > 0 && <div className="exam-period-filters">
        <label>Academic term<select value={selectedPeriod?.term?.id || ''} disabled={listLoading || busy}
          onChange={event => selectPeriod(periods.find(period => period.term?.id === event.target.value)?.id || '')}>
          {terms.map(term => <option key={term.id} value={term.id}>{term.termCode} · {term.season} {term.year}</option>)}
        </select></label>
        <label>Examination period<select value={periodId} disabled={listLoading || busy} onChange={event => selectPeriod(event.target.value)}>
          {termPeriods.map(period => <option key={period.id} value={period.id}>{period.type} · {periodDates.formatRange(new Date(period.startDate), new Date(period.endDate))}</option>)}
        </select></label>
      </div>}
    </header>

    {loading && <LoadingIndicator label="Loading examination period" />}
    {error && <div className="exam-section-heading"><p className="alert error" role="alert">{error}</p>
      <ActionButton type="button" className="secondary" onClick={refreshRegistrations} disabled={busy}>Retry</ActionButton>
    </div>}
    {!loading && !error && !selectedPeriod && <p className="exam-empty">Ask an Administrator to configure an examination period.</p>}

    {!loading && selectedPeriod && <>
      <nav className="exam-steps" aria-label="Exam preparation steps">
        {STEPS.map(([id, label, icon]) => <button key={id} type="button" data-step={id} aria-current={view === id ? 'step' : undefined}
          disabled={busy || (!data && id !== 'review')} onClick={() => { if (view !== id) selectView(id); }}>
          <span><Icon name={icon} size={19} /></span>{label}
        </button>)}
      </nav>
      <div className="exam-stage" ref={stage} tabIndex={-1}>
        {view === 'priorities' && data && <ExamSchedulingPriorities key={periodId} periodId={periodId} courseCount={data.totals.courses}
          initialDraft={priorityDrafts[periodId]} onDraftChange={value => setPriorityDrafts(previous => ({ ...previous, [periodId]: value }))}
          onError={onError} onBusyChange={setBusy} onGenerated={value => { setInitialCandidates(value); focusNextStage.current = true; setView('candidates'); }} />}
        {view === 'candidates' && data && <ExamCandidates key={periodId} periodId={periodId} initialData={initialCandidates}
          onError={onError} onBusyChange={setBusy} onPriorities={() => selectView('priorities')}
          onDraftSaved={value => { setInitialTimetable(value); focusNextStage.current = true; setView('review'); }} />}
        {view === 'review' && <ExamTimetableReview key={periodId} periodId={periodId} initialData={initialTimetable}
          onError={onError} onBusyChange={setBusy} onCandidates={() => selectView(data ? 'candidates' : 'review')} />}
      </div>
    </>}
    {registrationData && <Registrations key={periodId} data={registrationData} busy={busy || loading} onRefresh={refreshRegistrations} />}
  </section>;
}
