import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

export default function ExamSchedulingPriorities({
  periodId, courseCount, initialDraft, onDraftChange, onError, onBusyChange, onGenerated,
}) {
  const [result, setResult] = useState(null);
  const [reload, setReload] = useState(0);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(null);
  const mounted = useRef(false);
  const periodPath = '/exam-preparation/' + encodeURIComponent(periodId);
  const context = result?.reload === reload ? result?.data : null;
  const loadError = result?.reload === reload ? result?.error : '';
  const instructions = initialDraft ?? context?.settings?.instructions ?? '';

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api(periodPath + '/priorities').then(data => {
      if (active) setResult({ reload, data });
    }).catch(error => {
      if (active) { setResult({ reload, error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [periodPath, reload, onError]);

  async function generate(startFromSaved) {
    if (phase || !context || !instructions.trim()) return;
    let priorities = startFromSaved ? retry : null;
    setError('');
    setRetry(null);
    onBusyChange(true);
    try {
      if (!priorities) {
        setPhase('Interpreting your priorities…');
        priorities = await api(periodPath + '/priorities/interpret', { method: 'POST', notify: false, body: {
          instructions: instructions.trim(), expectedRevision: context.revision, expectedPeriodVersion: context.periodVersion,
        } });
        if (!mounted.current) return;
        setResult({ reload, data: priorities });
      }
      setPhase('Building candidate timetables…');
      const current = await api(periodPath + '/candidates');
      if (!mounted.current) return;
      const data = await api(periodPath + '/candidates', { method: 'POST', notify: false, body: {
        expectedPeriodVersion: priorities.periodVersion, expectedPriorityRevision: priorities.revision,
        expectedGenerationRevision: current.generationRevision,
      } });
      if (mounted.current) onGenerated(data);
    } catch (error) {
      if (!mounted.current) return;
      setError(error.message);
      if (error.status === 401) onError(error);
      else if (error.status === 409) setReload(value => value + 1);
      else if (priorities) setRetry(priorities);
    } finally {
      if (mounted.current) setPhase('');
      onBusyChange(false);
    }
  }

  const canRetry = retry && retry.settings?.instructions === instructions.trim();
  return <section className="exam-priorities-panel" aria-label="Scheduling priorities" aria-busy={Boolean(phase)}>
    <div className="exam-section-heading">
      <div className="exam-heading-with-icon">
        <span className="exam-ai-icon"><Icon name="sparkles" size={22} /></span>
        <h3>Scheduling priorities</h3>
      </div>
      <span className="exam-model-label">Qwen3 · 1.7B</span>
    </div>
    {loadError && <div className="exam-section-heading"><p className="alert error" role="alert">{loadError}</p>
      <ActionButton type="button" className="secondary" onClick={() => setReload(value => value + 1)}>Retry</ActionButton></div>}
    {!context && !loadError && <LoadingIndicator label="Loading scheduling priorities" />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {!courseCount && <p className="exam-empty">Publish eligible course offerings to generate a timetable.</p>}
    {courseCount > 0 && <form className="exam-prompt" onSubmit={event => { event.preventDefault(); void generate(Boolean(canRetry)); }}>
      <label htmlFor="exam-ai-prompt">What should the timetable prioritize?</label>
      <textarea id="exam-ai-prompt" aria-label="Natural-language preferences" value={instructions} maxLength={1000} rows={4} disabled={Boolean(phase)}
        placeholder="Give students more time between exams and avoid multiple exams on the same day."
        onChange={event => { onDraftChange(event.target.value); setRetry(null); setError(''); }} />
      <div className="exam-prompt-actions">
        <ActionButton type="submit" className="primary exam-ai-button" icon="sparkles" disabled={!context || !instructions.trim() || Boolean(phase)} loading={Boolean(phase)}>
          {phase || (canRetry ? 'Retry generation' : 'Generate timetables')}
        </ActionButton>
        {phase && <span className="exam-sr-only" role="status">{phase}</span>}
      </div>
    </form>}
  </section>;
}
