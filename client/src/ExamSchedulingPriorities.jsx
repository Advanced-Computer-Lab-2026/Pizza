import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { recoveryInfo, recoveryMessage } from './examAiRecovery';

const EMPTY = { instructions: '', strategy: 'balanced', spacing: 'medium', dailyWorkload: 'medium', compactness: 'medium' };
const STRATEGIES = { balanced: 'Balanced', max_spacing: 'Maximize preparation gaps', compact: 'Compact examination period' };
const PRIORITIES = { spacing: 'Preparation gaps', dailyWorkload: 'Daily exam workload', compactness: 'Compactness' };
const label = value => value.charAt(0).toUpperCase() + value.slice(1);

export default function ExamSchedulingPriorities({ periodId, initialDraft, onDraftChange, onError, onGenerateCandidates }) {
  const [draft, setDraft] = useState(() => initialDraft || { ...EMPTY });
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pendingMode, setPendingMode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [recovery, setRecovery] = useState(null);
  const manualDetails = useRef(null);
  const hasDraft = useRef(Boolean(initialDraft));
  const mounted = useRef(false);
  const key = `${periodId}:${reload}`;
  const path = '/exam-preparation/' + encodeURIComponent(periodId) + '/priorities';
  const loading = result?.key !== key;
  const context = !loading ? result?.data : null;
  const saved = context?.settings;
  const disabled = loading || busy || !context || !context.courseCount;
  const dirty = Boolean(saved && Object.keys(EMPTY).some(field => draft[field] !== saved[field]));

  useEffect(() => {
    let active = true;
    mounted.current = true;
    api(path).then(data => {
      if (active) {
        setResult({ key, data });
        if (!hasDraft.current) {
          const next = data.settings ? Object.fromEntries(Object.keys(EMPTY).map(field => [field, data.settings[field]])) : { ...EMPTY };
          setDraft(next); onDraftChange(periodId, next); hasDraft.current = true;
        }
      }
    }).catch(err => {
      if (active) { setResult({ key, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; mounted.current = false; };
  }, [path, key, periodId, onDraftChange, onError]);

  function change(field, value) {
    const next = { ...draft, [field]: value };
    setDraft(next); onDraftChange(periodId, next);
  }

  async function apply(mode) {
    if (disabled || (mode === 'AI' && !draft.instructions.trim())) return;
    setBusy(true); setPendingMode(mode); setError(''); setNotice(''); setRecovery(null);
    const body = { instructions: draft.instructions, expectedRevision: context.revision, expectedPeriodVersion: context.periodVersion,
      ...(mode === 'AI' ? {} : { mode }),
      ...(mode === 'Manual' ? Object.fromEntries(['strategy', ...Object.keys(PRIORITIES)].map(field => [field, draft[field]])) : {}) };
    try {
      const response = await api(path + (mode === 'AI' ? '/interpret' : ''), { method: mode === 'AI' ? 'POST' : 'PUT', body, notify: false });
      if (!mounted.current) return;
      setResult({ key, data: response });
      const next = Object.fromEntries(Object.keys(EMPTY).map(field => [field, response.settings[field]]));
      setDraft(next); onDraftChange(periodId, next);
      setNotice(response.message);
    } catch (err) {
      if (!mounted.current) return;
      setError(err.message);
      setRecovery(mode === 'AI' ? recoveryInfo(err, 'priorities') : null);
      if (err.status === 401) onError(err);
    } finally { if (mounted.current) setBusy(false); }
  }

  return <section className="exam-priority-panel" aria-label="Scheduling priorities" aria-busy={loading || busy}>
    <header className="exam-priority-heading"><div><h3>Scheduling preferences</h3><p>Describe general priorities for this examination period.</p></div>
      <ActionButton type="button" className="secondary" disabled={loading || busy} onClick={() => {
        setError(''); setNotice(''); setRecovery(null); setReload(value => value + 1);
      }}>Reload priorities</ActionButton></header>
    {loading && <LoadingIndicator label="Loading saved scheduling priorities" />}
    {(error || (!loading && result?.error)) && <p className="alert error" role="alert">{error || result.error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {context && !context.courseCount && <p className="alert" role="status">No examination courses are available. Review the published offerings and exemptions first.</p>}
    <label htmlFor="exam-ai-instructions">Natural-language preferences</label>
    <textarea id="exam-ai-instructions" rows="3" maxLength={1000} value={draft.instructions} disabled={Boolean(disabled)}
      placeholder="Avoid consecutive exam days, spread each student's daily workload, and favor preparation gaps."
      onChange={event => change('instructions', event.target.value)} />
    <div className="exam-priority-input-note"><span>Use general preferences without student names, IDs or contact details.</span><span>{draft.instructions.length}/1000</span></div>
    <div className="exam-priority-actions">
      <ActionButton type="button" className="primary" icon="check" loading={busy && pendingMode === 'AI'} disabled={Boolean(disabled || !draft.instructions.trim())}
        onClick={() => apply('AI')}>Interpret with local AI</ActionButton>
      {recovery && <ActionButton type="button" className="secondary" disabled={Boolean(disabled)} onClick={() => apply('Fallback')}>Use balanced defaults (non-AI)</ActionButton>}
      {recovery && <ActionButton type="button" className="secondary" disabled={Boolean(disabled)} onClick={() => {
        manualDetails.current.open = true; manualDetails.current.querySelector('select')?.focus();
      }}>Choose manual priorities (non-AI)</ActionButton>}
    </div>
    {recovery && <p className="exam-preparation-note" role="status">{recoveryMessage(recovery)}</p>}
    {busy && <p className="exam-preparation-note" role="status">{pendingMode === 'AI'
      ? 'Interpreting preferences locally. The model output is validated and may be retried once.' : 'Saving non-AI priorities.'}</p>}
    <p className="exam-priority-constraints"><Icon name="shield" size={16} /><span>Priorities cannot relax zero student clashes, required-course coverage, exemptions, or configured examination dates and slots.</span></p>
    {saved && <div className="exam-priority-result" aria-label="Saved scheduling priorities">
      <div className="exam-priority-result-heading"><h4>Last saved priorities</h4><span className="exam-priority-source">
        {saved.mode === 'AI' ? `Local AI · ${saved.model}` : saved.mode === 'Fallback' ? 'Balanced defaults · non-AI' : 'Manual · non-AI'}</span></div>
      <dl><div><dt>Strategy</dt><dd>{STRATEGIES[saved.strategy]}</dd></div>
        {Object.entries(PRIORITIES).map(([field, title]) => <div key={field}><dt>{title}</dt><dd>{label(saved[field])}</dd></div>)}</dl>
      {dirty && <p className="exam-preparation-note">Your current edits are not saved. Interpret them with AI or save the manual selections below.</p>}
      {!context.isCurrent && <p className="alert exam-priority-stale" role="status">Period settings or registrations have changed since these priorities were saved. Interpret or save them again.</p>}
    </div>}
    {saved && saved.mode !== 'AI' && context.isCurrent && !dirty && onGenerateCandidates && <ActionButton type="button" className="secondary" disabled={busy}
      onClick={onGenerateCandidates}>Open candidate generation (non-AI)</ActionButton>}
    <details className="exam-priority-manual" ref={manualDetails}><summary>Set priorities manually (non-AI)</summary>
      <p className="exam-preparation-note">Manual selections use fixed scheduling weights. Natural-language text is not interpreted in this mode.</p>
      <fieldset disabled={Boolean(disabled)}>
        <label>Strategy<select value={draft.strategy} onChange={event => change('strategy', event.target.value)}>
          {Object.entries(STRATEGIES).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
        </select></label>
        {Object.entries(PRIORITIES).map(([field, title]) => <label key={field}>{title}<select value={draft[field]} onChange={event => change(field, event.target.value)}>
          {['low', 'medium', 'high'].map(value => <option key={value} value={value}>{label(value)}</option>)}
        </select></label>)}
      </fieldset>
      <ActionButton type="button" className="secondary" loading={busy && pendingMode === 'Manual'} disabled={Boolean(disabled)} onClick={() => apply('Manual')}>Save manual priorities (non-AI)</ActionButton>
    </details>
  </section>;
}
