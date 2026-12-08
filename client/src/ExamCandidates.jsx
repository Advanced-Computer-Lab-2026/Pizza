import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { examDate } from './examPeriodForm';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import ExamCandidateComparison from './ExamCandidateComparison';
import { clearCandidate, metricValue, publicationLabel } from './examCandidateMetricView';

const PAGE_SIZE = 5;
const sourceLabel = (mode, model) => mode === 'AI' ? `Saved AI priorities · ${model}`
  : mode === 'Fallback' ? 'Balanced defaults · non-AI' : 'Manual priorities · non-AI';

function Pages({ name, page, pages, total, busy, onChange }) {
  if (pages <= 1) return null;
  return <nav className="exam-preparation-pagination" aria-label={name}>
    <ActionButton type="button" className="secondary" disabled={page === 1 || busy} onClick={() => onChange(page - 1)}>Previous</ActionButton>
    <span role="status">Page {page} of {pages} · {total} items</span>
    <ActionButton type="button" className="secondary" disabled={page === pages || busy} onClick={() => onChange(page + 1)}>Next</ActionButton>
  </nav>;
}

export default function ExamCandidates({ periodId, onError, onReviewPriorities }) {
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState('');
  const [manualReview, setManualReview] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(1);
  const [issuePage, setIssuePage] = useState(1);
  const mounted = useRef(false);
  const path = '/exam-preparation/' + encodeURIComponent(periodId) + '/candidates';
  const key = `${periodId}:${reload}`;
  const loading = result?.key !== key;
  const context = !loading ? result?.data : null;
  const generation = context?.generation;
  const candidates = generation?.candidates || [];
  const recommendation = generation?.recommendation;
  const recommended = recommendation?.isCurrent ? candidates.find(item => item.candidateId === recommendation.candidateId) : null;
  const candidate = candidates.find(item => item.candidateId === selected) || candidates[0];
  const pages = Math.max(1, Math.ceil((candidate?.entries.length || 0) / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const courseNames = new Map((candidate?.entries || []).map(entry => [entry.courseId, entry.courseCode]));
  const issues = candidate ? [...candidate.unscheduledCourses.map(course => ({ key: course.courseId, text: `${course.courseCode} · ${course.title}: not scheduled` })),
    ...candidate.unresolvedClashes.map(row => ({ key: row.courseA + ':' + row.courseB,
      text: `${courseNames.get(row.courseA) || row.courseA} ↔ ${courseNames.get(row.courseB) || row.courseB}: ${row.sharedStudents} shared ${row.sharedStudents === 1 ? 'student' : 'students'} with overlapping examinations` }))] : [];
  const issuePages = Math.max(1, Math.ceil(issues.length / PAGE_SIZE));
  const currentIssuePage = Math.min(issuePage, issuePages);

  function selectCandidate(id) { setSelected(id); setPage(1); setIssuePage(1); }

  useEffect(() => {
    let active = true;
    mounted.current = true;
    api(path).then(data => { if (active) setResult({ key, data }); }).catch(err => {
      if (active) { setResult({ key, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; mounted.current = false; };
  }, [path, key, onError]);

  async function generate() {
    if (loading || busy || !context?.canGenerate) return;
    setBusy(true); setPendingAction('generate'); setError(''); setNotice(''); setManualReview(false);
    try {
      const data = await api(path, { method: 'POST', notify: false, body: { expectedPeriodVersion: context.periodVersion,
        expectedPriorityRevision: context.priorityRevision, expectedGenerationRevision: context.generationRevision } });
      if (!mounted.current) return;
      setResult({ key, data }); setSelected(''); setPage(1); setIssuePage(1); setNotice(data.message);
    } catch (err) {
      if (mounted.current) { setError(err.message); if (err.status === 401) onError(err); }
    } finally { if (mounted.current) setBusy(false); }
  }

  async function recommend() {
    if (loading || busy || !context?.canRecommend) return;
    setBusy(true); setPendingAction('recommend'); setError(''); setNotice(''); setManualReview(false);
    try {
      const data = await api(path + '/recommendation', { method: 'POST', notify: false, body: {
        expectedPeriodVersion: context.periodVersion, expectedPriorityRevision: context.priorityRevision,
        expectedGenerationRevision: context.generationRevision, expectedRecommendationRevision: context.recommendationRevision } });
      if (!mounted.current) return;
      setResult({ key, data }); setNotice(data.message);
    } catch (err) {
      if (mounted.current) { setError(err.message); setManualReview([502, 503, 504].includes(err.status)); if (err.status === 401) onError(err); }
    } finally { if (mounted.current) setBusy(false); }
  }

  return <section className="exam-candidate-panel" aria-label="Candidate timetables" aria-busy={loading || busy}>
    <header className="exam-priority-heading"><div><h3>Candidate timetables</h3><p>Build draft alternatives using the saved scheduling priorities.</p></div>
      <div className="exam-priority-actions"><ActionButton type="button" className="secondary" disabled={loading || busy}
        onClick={() => { setError(''); setNotice(''); setManualReview(false); setReload(value => value + 1); }}>Reload candidates</ActionButton>
        <ActionButton type="button" className="secondary" icon="check" loading={busy && pendingAction === 'recommend'} disabled={loading || busy || !context?.canRecommend}
          onClick={recommend}>Get AI recommendation</ActionButton>
        <ActionButton type="button" className="primary" icon="calendar" loading={busy && pendingAction === 'generate'} disabled={loading || busy || !context?.canGenerate}
          onClick={generate}>Generate candidates</ActionButton></div></header>
    {loading && <LoadingIndicator label="Loading candidate timetables" />}
    {(error || (!loading && result?.error)) && <p className="alert error" role="alert">{error || result.error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {busy && <p className="exam-preparation-note" role="status">{pendingAction === 'recommend'
      ? 'Requesting a local AI recommendation and validating its evidence. An invalid response is retried once.' : 'Building alternatives and checking student overlaps…'}</p>}
    {manualReview && <div className="exam-manual-review"><p className="exam-preparation-note">The AI recommendation failed. You can review the metrics and choose a draft manually.</p>
      <ActionButton type="button" className="secondary" onClick={() => { setManualReview(false); setError(''); setNotice('Manual review selected (non-AI). No new AI recommendation was saved.'); }}>Continue manual review (non-AI)</ActionButton></div>}
    {context && !context.canGenerate && <div className="exam-candidate-blocked"><p role="status">{context.blockedReason}</p>
      {context.courseCount > 0 && <ActionButton type="button" className="secondary" onClick={onReviewPriorities}>Review scheduling priorities</ActionButton>}</div>}
    {context?.canGenerate && <p className="exam-preparation-note">{context.courseCount} eligible courses · {sourceLabel(context.priorityMode, context.priorityModel)}. Different course orderings and priority weights produce alternatives.</p>}
    {context && !generation && <div className="terms-empty"><h3>No candidate timetables yet</h3><p>Save priorities, then generate drafts for this examination period.</p></div>}
    {generation && <>
      {!generation.isCurrent && <p className="alert exam-priority-stale" role="status">These drafts use older registrations, period settings or priorities. Review priorities and generate new candidates. Metrics below are recalculated using current confirmed registrations.</p>}
      <p className="exam-preparation-note">{generation.notice} {generation.availableSlots} configured date/time slots. Drafts use {sourceLabel(generation.priorities.mode, generation.priorities.model).toLowerCase()}.</p>
      {!candidates.some(clearCandidate) &&
        <p className="alert error" role="alert">No complete, clash-free candidate with valid slots is currently available. Review the unresolved courses below; an administrator may need to add examination dates or slots.</p>}
      {context.metricsInfo && <p className="exam-preparation-updated">Metrics calculated from current confirmed registrations at {new Date(context.metricsInfo.calculatedAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo).</p>}
      {recommendation && !recommendation.isCurrent && <p className="alert exam-priority-stale" role="status">The saved AI recommendation is out of date. Review the drafts and request a new recommendation.</p>}
      {recommended && <section className="exam-ai-recommendation" aria-label="Saved AI recommendation">
        <div className="exam-priority-result-heading"><h4>Saved AI recommendation · {recommended.label}</h4><span className="exam-priority-source">{recommendation.model}</span></div>
        <p>{recommendation.rationale}</p><p className="exam-preparation-note">{publicationLabel(recommended)}.{recommended.publication?.blockers.length ? ' ' + recommended.publication.blockers.join(' ') : ' Final publication checks are still required.'}</p>
        <div className="exam-priority-actions"><ActionButton type="button" className="secondary" disabled={busy} onClick={() => selectCandidate(recommended.candidateId)}>Preview recommended draft</ActionButton>
          <span className="exam-preparation-updated">Saved {new Date(recommendation.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Cairo).</span></div>
      </section>}
      <div className="exam-candidate-grid" aria-label="Generated alternatives">
        {candidates.map(item => <button type="button" className={`exam-candidate-card${candidate?.candidateId === item.candidateId ? ' selected' : ''}`}
          key={item.candidateId} aria-pressed={candidate?.candidateId === item.candidateId} disabled={busy}
          onClick={() => selectCandidate(item.candidateId)}>
          <span className="exam-candidate-card-title">{item.label}<span className={`exam-candidate-state ${clearCandidate(item) ? 'clear' : 'review'}`}>
            {clearCandidate(item) ? 'Clash-free draft' : 'Needs revision'}</span></span>
          <dl><div><dt>Scheduled courses</dt><dd>{metricValue(item, 'scheduledCourses')}</dd></div>
            <div><dt>Student clashes</dt><dd>{metricValue(item, 'studentClashes')}</dd></div>
            <div><dt>Distinct affected students</dt><dd>{metricValue(item, 'affectedStudents')}</dd></div>
            <div><dt>Exam days</dt><dd>{metricValue(item, 'examDays')}</dd></div>
            <div><dt>Average preparation gap</dt><dd>{metricValue(item, 'averagePreparationGapDays')}</dd></div></dl>
          <span className="exam-candidate-publication" title={item.publication?.blockers.join(' ')}>{publicationLabel(item)}</span>
          {recommended?.candidateId === item.candidateId && <span className="exam-candidate-ai-badge">AI recommendation</span>}
        </button>)}
      </div>
      <ExamCandidateComparison candidates={candidates} selected={candidate?.candidateId} busy={busy} onSelect={selectCandidate} metricsInfo={context.metricsInfo} />
      {candidate && <div className="exam-candidate-preview" aria-label="Candidate preview">
        <div className="exam-priority-result-heading"><h4>{candidate.label} · Draft preview</h4><span className="exam-priority-source">Revision {generation.revision} · Draft</span></div>
        <p className="exam-preparation-note">Locations are unassigned. Preparation gaps measure the time from an exam ending to the next exam starting for each student.</p>
        {candidate.metricsAvailable === false && <p className="alert error" role="alert">Metrics unavailable: {candidate.metricsError} No statistics have been estimated.</p>}
        {candidate.searchLimitReached && <p className="alert" role="status">The bounded search reached its work limit. Review all unresolved courses and clashes.</p>}
        {candidate.metricsAvailable !== false && <>
        <ul className="exam-preparation-list exam-candidate-entries" aria-label="Scheduled examinations">
          {candidate.entries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map(entry => <li key={entry.courseId}>
            <div className="exam-preparation-course"><strong>{entry.courseCode}</strong><span>{entry.title}</span></div>
            <div className="exam-preparation-count"><strong>{examDate(entry.date)} · {entry.startTime}–{entry.endTime}</strong><span>{entry.duration} minutes · Location pending</span></div>
          </li>)}
        </ul>
        <Pages name="Candidate examination pages" page={currentPage} pages={pages} total={candidate.entries.length} busy={busy} onChange={setPage} />
        {issues.length > 0 && <div className="exam-candidate-issues" aria-label="Unresolved courses"><h4>Unresolved clashes or unscheduled courses</h4>
          <ul>{issues.slice((currentIssuePage - 1) * PAGE_SIZE, currentIssuePage * PAGE_SIZE).map(issue => <li key={issue.key}>{issue.text}</li>)}</ul>
          <Pages name="Unresolved course pages" page={currentIssuePage} pages={issuePages} total={issues.length} busy={busy} onChange={setIssuePage} />
        </div>}
        </>}
      </div>}
      <p className="exam-preparation-note">{generation.method} Drafts remain private to Coordinators and require review before publication.</p>
    </>}
  </section>;
}
