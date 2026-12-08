import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { examDate } from './examPeriodForm';
import { examTimeline, countdown, preparationGap } from './studentExamTimeline';
import './AcademicTermsView.css';
import './StudentExaminations.css';

const PAGE_SIZE = 5;
export default function StudentExaminations({ profile, onError }) {
  const [termId, setTermId] = useState(''), [reload, setReload] = useState(0), [result, setResult] = useState(null);
  const [page, setPage] = useState(1), [clock, setClock] = useState(null);
  const key = `${termId}:${reload}`, current = result?.key === key ? result : null;
  const data = current?.data, loading = !current, terms = result?.data?.terms || [];
  useEffect(() => {
    let active = true, pending = false;
    async function load() {
      if (pending) return; pending = true;
      try {
        const response = await api('/my-examinations' + (termId ? '?term=' + encodeURIComponent(termId) : ''));
        if (active) setResult({ key, data: response, receivedAt: performance.now() });
      } catch (error) { if (active) { setResult({ key, error: error.message }); if (error.status === 401) onError(error); } }
      finally { pending = false; }
    }
    load(); const interval = setInterval(load, 60000);
    return () => { active = false; clearInterval(interval); };
  }, [termId, key, onError]);
  useEffect(() => {
    if (!data) return undefined;
    const server = Date.parse(data.serverTime), received = current.receivedAt;
    const tick = () => setClock({ source: current, now: server + performance.now() - received });
    const initial = setTimeout(tick, 0), interval = setInterval(tick, 1000);
    return () => { clearTimeout(initial); clearInterval(interval); };
  }, [data, current]);
  let timeline = null, timingError = '';
  if (data) {
    try { timeline = examTimeline(data.publications, clock?.source === current ? clock.now : Date.parse(data.serverTime)); }
    catch (error) { timingError = error.message; }
  }
  const entries = timeline?.entries || [], pages = Math.max(1, Math.ceil(entries.length / PAGE_SIZE)), currentPage = Math.min(page, pages);
  const selectedTerm = data?.terms.find(term => term.id === data.selectedTermId);
  const next = timeline?.next, active = timeline?.active || [];
  const now = data ? clock?.source === current ? clock.now : Date.parse(data.serverTime) : 0;
  return <section className="terms-page student-exams-page" aria-label="My examinations" aria-busy={loading}>
    <header className="terms-hero student-exams-screen"><div className="terms-hero-copy">
      <span className="terms-hero-icon" aria-hidden="true"><Icon name="calendar" size={24} /></span>
      <div><h2>My examinations</h2><p>Your published examinations, preparation gaps and next exam countdown.</p></div></div>
      <div className="terms-hero-actions"><ActionButton type="button" className="secondary terms-refresh-btn" disabled={loading}
        onClick={() => setReload(value => value + 1)}>Refresh examinations</ActionButton>
        <ActionButton type="button" className="secondary terms-refresh-btn" icon="print" disabled={loading || !entries.length || Boolean(timingError)} onClick={() => window.print()}>Print / save PDF</ActionButton></div>
    </header>
    {terms.length > 0 && <div className="terms-toolbar student-exams-controls student-exams-screen"><label>Academic term
      <select aria-label="Academic term" value={termId || data?.selectedTermId || result?.data?.selectedTermId || ''} onChange={event => { setTermId(event.target.value); setPage(1); }}>
        {terms.map(term => <option key={term.id} value={term.id}>{term.termCode} · {term.season} {term.year}</option>)}
      </select></label><span>All dates and times use Cairo time. Only current published revisions are shown.</span></div>}
    {loading && <LoadingIndicator label="Loading your published examinations" />}
    {(current?.error || timingError) && <p className="alert error student-exams-screen" role="alert">{current?.error || timingError}</p>}
    {data && timeline && <>
      {!entries.length ? <div className="terms-empty student-exams-screen"><h3>No published examinations</h3>
        <p>{terms.length ? 'There are no current published examinations for your confirmed registrations in this term.' : 'No academic terms are available yet.'}</p></div> : <>
        <div className="student-exams-stats student-exams-screen" aria-label="Examination progress">
          <article><Icon name="calendar" size={22} /><div><strong>{entries.length}</strong><span>Published examinations</span></div></article>
          <article><Icon name="check" size={22} /><div><strong>{timeline.elapsed}</strong><span>Elapsed examinations</span></div></article>
          <article><Icon name="clock" size={22} /><div><strong>{timeline.remaining}</strong><span>Remaining examinations</span></div></article>
        </div>
        <div className="student-exams-next student-exams-screen" aria-label="Next examination">
          <div><span className="student-exams-eyebrow">{next ? 'Next examination' : active.length ? 'Examination in progress' : 'No upcoming examinations'}</span>
            {next ? <><h3>{next.courseCode} · {next.title}</h3><p>{examDate(next.date)} · {next.startTime}–{next.endTime} · {next.location}</p></>
              : active.length ? <><h3>{active[0].courseCode} · {active[0].title}</h3><p>Ends at {active[0].endTime} · {active[0].location}</p></>
                : <p>All published examination end times in this term have passed.</p>}
            {next && active.length > 0 && <p>{active.length} examination{active.length === 1 ? ' is' : 's are'} currently in progress.</p>}
          </div>
          {(next || active.length > 0) && <div className="student-exams-countdown"><span>{next ? 'Starts in' : 'Ends in'}</span>
            <strong aria-label={next ? 'Next exam countdown' : 'Current exam countdown'}>{countdown((next?.start ?? active[0].end) - now)}</strong></div>}
        </div>
        <p className="student-exams-note student-exams-screen">Elapsed means the examination end time has passed; it does not confirm attendance. Remaining includes examinations in progress.</p>
        <ol className="student-exams-timeline student-exams-screen" aria-label="Published examination timeline">
          {entries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map(entry => <li key={entry.key} data-status={entry.status}>
            <div className="student-exams-course"><span className="student-exams-eyebrow">{entry.type} · Published revision {entry.revision}</span><h3>{entry.courseCode} · {entry.title}</h3>
              <p>{examDate(entry.date)} · {entry.startTime}–{entry.endTime} (Cairo)</p></div>
            <div className="student-exams-entry-details"><span className="student-exams-status">{entry.status}</span>
              <strong>{entry.location}</strong><span>{entry.duration} minutes</span></div>
            <p className={`student-exams-gap${entry.preparationGapMs < 0 ? ' student-exams-gap-warning' : ''}`}><Icon name="clock" size={15} />{preparationGap(entry.preparationGapMs)}</p>
          </li>)}
        </ol>
        {pages > 1 && <nav className="student-exams-pagination student-exams-screen" aria-label="Examination timeline pages">
          <ActionButton type="button" className="secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</ActionButton>
          <span>Page {currentPage} of {pages} · {entries.length} examinations</span>
          <ActionButton type="button" className="secondary" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</ActionButton></nav>}
        <p className="student-exams-note student-exams-screen">Updates are checked every minute. Refresh to check for a new publication now. Printing includes all {entries.length} examinations in the selected term.</p>
        <div className="student-exams-print" aria-label="Printable examination timetable">
          <h1>My examination timetable</h1><p>{profile.fullName} · {selectedTerm?.termCode} · {selectedTerm?.season} {selectedTerm?.year}</p>
          <p>Current published examinations for your confirmed courses. All dates and times use Africa/Cairo.</p>
          <table><thead><tr><th>Course</th><th>Examination</th><th>Date</th><th>Time (Cairo)</th><th>Duration</th><th>Location</th></tr></thead>
            <tbody>{entries.map(entry => <tr key={entry.key}><td><strong>{entry.courseCode}</strong><br />{entry.title}</td><td>{entry.type}</td><td>{examDate(entry.date)}</td>
              <td>{entry.startTime}-{entry.endTime}</td><td>{entry.duration} minutes</td><td>{entry.location}</td></tr>)}</tbody></table>
        </div>
      </>}
    </>}
  </section>;
}
