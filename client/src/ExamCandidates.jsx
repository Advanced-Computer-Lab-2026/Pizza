import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { examDate } from './examPeriodForm';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import ExamCandidateComparison from './ExamCandidateComparison';
import { clearCandidate, metricValue } from './examCandidateMetricView';

const PAGE_SIZE = 5;

export default function ExamCandidates({ periodId, initialData, onError, onBusyChange, onPriorities, onDraftSaved }) {
  const [result, setResult] = useState(() => initialData ? { reload: 0, data: initialData } : null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const periodPath = '/exam-preparation/' + encodeURIComponent(periodId);
  const path = periodPath + '/candidates';
  const loading = result?.reload !== reload;
  const context = loading ? null : result?.data;
  const generation = context?.generation;
  const candidates = generation?.candidates || [];
  const recommendation = generation?.recommendation;
  const recommended = recommendation?.isCurrent && recommendation.mode === 'AI'
    ? candidates.find(item => item.candidateId === recommendation.candidateId) : null;
  const candidate = candidates.find(item => item.candidateId === selected) || recommended || candidates[0];
  const pages = Math.max(1, Math.ceil((candidate?.entries.length || 0) / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const busy = Boolean(action);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (reload === 0 && initialData) return undefined;
    let active = true;
    api(path).then(data => {
      if (active) setResult({ reload, data });
    }).catch(error => {
      if (active) { setResult({ reload, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [path, reload, onError, initialData]);

  function selectCandidate(id) {
    setSelected(id);
    setPage(1);
  }

  async function manageDraft(nextAction) {
    if (busy) return;
    setAction(nextAction);
    setError('');
    onBusyChange(true);
    try {
      if (nextAction === 'recommend') {
        const data = await api(path + '/recommendation', { method: 'POST', notify: false, body: {
          expectedPeriodVersion: context.periodVersion, expectedPriorityRevision: context.priorityRevision,
          expectedGenerationRevision: context.generationRevision, expectedRecommendationRevision: context.recommendationRevision,
        } });
        if (mounted.current) {
          setResult({ reload, data });
          selectCandidate(data.generation?.recommendation?.candidateId || '');
        }
        return;
      }
      const timetablePath = periodPath + '/timetable';
      const current = await api(timetablePath);
      if (!mounted.current) return;
      if (current.draft && !await askToConfirm('Replace the current review draft with ' + candidate.label + '?', {
        title: 'Replace review draft', confirmLabel: 'Replace draft',
      })) return;
      if (!mounted.current) return;
      const timetable = await api(timetablePath + '/draft', { method: 'POST', notify: false, body: {
        candidateId: candidate.id, expectedGenerationRevision: context.generationRevision,
        expectedPeriodVersion: current.periodVersion, expectedDraftId: current.draft?.id || null,
        expectedDraftVersion: current.draft?.version || 0, expectedPublicationRevision: current.publicationRevision,
      } });
      if (mounted.current) onDraftSaved(timetable);
    } catch (error) {
      if (!mounted.current) return;
      setError(error.message);
      if (error.status === 401) onError(error);
      else if (error.status === 409) setReload(value => value + 1);
    } finally {
      if (mounted.current) setAction('');
      onBusyChange(false);
    }
  }

  return <section className="exam-candidate-panel" aria-label="Candidate timetables" aria-busy={loading || busy}>
    <header className="exam-section-heading">
      <h3>Choose a draft</h3>
      {generation?.isCurrent && context.canRecommend && <ActionButton type="button" className="secondary" icon="sparkles" disabled={busy}
        loading={action === 'recommend'} onClick={() => void manageDraft('recommend')}>AI recommendation</ActionButton>}
    </header>
    {loading && <LoadingIndicator label="Loading candidate timetables" />}
    {(error || (!loading && result?.error)) && <p className="alert error" role="alert">{error || result.error}</p>}
    {!loading && result?.error && <ActionButton type="button" className="secondary" onClick={() => setReload(value => value + 1)}>Retry</ActionButton>}
    {context && !generation && <div className="exam-empty">
      <p>Generate timetables from your scheduling priorities.</p>
      <ActionButton type="button" className="secondary" icon="sparkles" onClick={onPriorities}>Set AI priorities</ActionButton>
    </div>}
    {generation && <>
      {!generation.isCurrent && <div className="exam-section-heading">
        <p className="alert" role="status">Registrations or priorities changed. Generate fresh candidates.</p>
        <ActionButton type="button" className="secondary" icon="sparkles" onClick={onPriorities}>Set AI priorities</ActionButton>
      </div>}
      <div className="exam-candidate-grid" aria-label="Generated alternatives">
        {candidates.map((item, index) => <button type="button" className="exam-candidate-card" data-tone={index % 3}
          key={item.candidateId} aria-pressed={candidate?.candidateId === item.candidateId} disabled={busy}
          onClick={() => selectCandidate(item.candidateId)}>
          <span className="exam-candidate-name"><strong>{item.label}</strong><span className="exam-candidate-selected" aria-hidden="true">
            {candidate?.candidateId === item.candidateId && <Icon name="check" size={13} />}
          </span></span>
          <span className="exam-candidate-status" data-valid={clearCandidate(item)}>
            {recommended?.candidateId === item.candidateId && <><Icon name="sparkles" size={14} /> AI pick · </>}
            {clearCandidate(item) ? 'Clash-free' : 'Needs edits'}
          </span>
          <span className="exam-candidate-metrics">
            <span><strong>{metricValue(item, 'scheduledCourses')}</strong><span>Courses</span></span>
            <span><strong>{metricValue(item, 'studentClashes')}</strong><span>Clashes</span></span>
            <span><strong>{metricValue(item, 'examDays')}</strong><span>Exam days</span></span>
          </span>
        </button>)}
      </div>
      {candidates.length === 1 && <p className="exam-note">One distinct draft was generated.</p>}
      {recommended && <p className="exam-ai-rationale" role="status"><Icon name="sparkles" size={17} />
        <span><strong>{recommended.label}</strong> · {recommendation.rationale}</span></p>}
      <ExamCandidateComparison candidates={candidates} selected={candidate?.candidateId} busy={busy} onSelect={selectCandidate} metricsInfo={context.metricsInfo} />
      {candidate && <div className="exam-candidate-preview" aria-label="Candidate preview">
        <div className="exam-section-heading">
          <h4>{candidate.label} preview</h4>
          <ActionButton type="button" className="primary" icon="edit" showLabel disabled={busy || !generation.isCurrent}
            loading={action === 'edit'} onClick={() => void manageDraft('edit')}>Edit selected draft</ActionButton>
        </div>
        {candidate.metricsAvailable === false && <p className="alert error" role="alert">Metrics unavailable. {candidate.metricsError}</p>}
        {candidate.publication?.blockers?.length > 0 && <p className="exam-note">{candidate.publication.blockers.join(' ')}</p>}
        {candidate.metricsAvailable !== false && <ul className="exam-data-list" aria-label="Scheduled examinations">
          {candidate.entries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map(entry => <li key={entry.courseId}>
            <div><strong>{entry.courseCode}</strong><span>{entry.title}</span></div>
            <div><strong>{examDate(entry.date)}</strong><span>{entry.startTime}–{entry.endTime} · {entry.duration} min</span></div>
          </li>)}
        </ul>}
        {candidate.metricsAvailable !== false && pages > 1 && <nav className="exam-preparation-pagination" aria-label="Candidate examination pages">
          <ActionButton type="button" className="secondary" icon="arrow" disabled={currentPage === 1 || busy} onClick={() => setPage(currentPage - 1)}>Previous</ActionButton>
          <span>Page {currentPage} of {pages}</span>
          <ActionButton type="button" className="secondary" icon="chevron" disabled={currentPage === pages || busy} onClick={() => setPage(currentPage + 1)}>Next</ActionButton>
        </nav>}
        {(candidate.unscheduledCourses.length > 0 || candidate.unresolvedClashes.length > 0) && <details className="exam-draft-issues">
          <summary>Unscheduled courses and clashes</summary>
          <ul>{candidate.unscheduledCourses.map(course => <li key={course.courseId}>{course.courseCode} · {course.title}</li>)}
            {candidate.unresolvedClashes.map(pair => <li key={pair.courseA + ':' + pair.courseB}>
              {candidate.entries.find(entry => entry.courseId === pair.courseA)?.courseCode} and {candidate.entries.find(entry => entry.courseId === pair.courseB)?.courseCode} · {pair.sharedStudents} shared
            </li>)}</ul>
        </details>}
      </div>}
    </>}
  </section>;
}
