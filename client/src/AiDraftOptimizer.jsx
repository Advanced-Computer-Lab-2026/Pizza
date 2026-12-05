import { useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import WeeklyCalendar from './WeeklyCalendar';
import './AiDraftOptimizer.css';

export default function AiDraftOptimizer({ studentId, termId, version, canEdit, saving, selection, edited,
  schedule, hasCourses, timetableOpen, onTimetableToggle, onSelect, onError }) {
  const [preview, setPreview] = useState(null);
  const [instruction, setInstruction] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [operation, setOperation] = useState('');
  const path = `/schedules/students/${encodeURIComponent(studentId)}/draft/ai`;
  const busy = saving || Boolean(operation);
  const selected = selection?.runId === preview?.runId && preview?.options.find(option => option.rank === selection?.rank);
  const constraints = selected && preview.constraints && [
    preview.constraints.keepSameCourses && 'Same courses',
    preview.constraints.lockedCourseIds.length > 0 && `${preview.constraints.lockedCourseIds.length} locked courses`,
    ...preview.constraints.freeWindows.map(window => `${window.day} ${window.startTime}–${window.endTime} free`)
  ].filter(Boolean).join(' · ');

  async function generate(action) {
    setOperation(action);
    setError('');
    setNotice('');
    try {
      const body = action === 'generate' ? { termId, expectedVersion: version ?? null }
        : { runId: selection.runId, rank: selection.rank, instruction: instruction.trim() };
      const data = await api(`${path}/${action}`, { method: 'POST', body, notify: false });
      setNotice(data.notice);
      if (data.options.length) {
        setPreview(data);
        setInstruction('');
      }
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    } finally {
      setOperation('');
    }
  }

  async function select(option) {
    setOperation('select');
    setError('');
    try {
      await onSelect({ option, runId: preview.runId });
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    } finally {
      setOperation('');
    }
  }

  return <section className="ads-card ads-card--schwarz ai-draft" aria-labelledby="draft-timetable-title">
    <header className="ads-card-head">
      <h3 id="draft-timetable-title"><Icon name="calendar" size={17} />Weekly timetable</h3>
      {canEdit && <ActionButton type="button" className="primary" disabled={busy} onClick={() => generate('generate')}>
        Generate AI draft
      </ActionButton>}
    </header>
    {operation && <LoadingIndicator variant="inline" label={operation === 'select' ? 'Loading option into the draft' :
      operation === 'refine' ? 'Refining the selected option with Ollama' : 'Finding and ranking schedules with Ollama'} />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert info" role="status">{notice}</p>}
    {canEdit && preview && <div className="ai-draft-options" role="group" aria-label="AI draft options">
      {preview.options.map(option => <button key={option.rank} type="button" className="ai-draft-option"
        aria-pressed={selected?.rank === option.rank} disabled={busy} onClick={() => select(option)}>
        <span className="ai-draft-option-title">Option {option.rank}</span>
        <span>{option.credits} credit hours · {option.daysOff.length} days off</span>
        <span>{option.gapMinutes} min between classes{option.preferenceMatch !== null && ` · ${option.preferenceMatch}% preference match`}</span>
      </button>)}
    </div>}
    {selected && <div className="ai-draft-reason">
      <p>{selected.rationale}</p>
      {selected.tradeOffs.length > 0 && <p><strong>Trade-off</strong> {selected.tradeOffs.join(' ')}</p>}
      {constraints && <p className="ads-card-sub">{constraints}</p>}
    </div>}
    {selection && <div className="ai-draft-selection">
      <p role="status">{edited ? `Editing AI option ${selection.rank} with manual changes.`
        : `Previewing AI option ${selection.rank}. Courses and groups are loaded into the draft editor.`}</p>
      <a href="#draft-courses-heading">Edit courses and groups</a>
    </div>}
    {hasCourses && <details className="ads-details schedule-preview" open={timetableOpen}
      onToggle={event => onTimetableToggle(event.currentTarget.open)}>
      <summary><Icon name="calendar" size={16} />Preview weekly timetable</summary>
      <WeeklyCalendar schedule={schedule} title={null} />
    </details>}
    {!hasCourses && <p className="empty">{canEdit ? 'Add a course below or generate AI options to preview the timetable.' : 'No courses are scheduled.'}</p>}
    {canEdit && selected && <form className="ai-draft-refine" onSubmit={event => {
      event.preventDefault();
      if (!busy && instruction.trim()) generate('refine');
    }}>
      <label htmlFor="ai-draft-instruction">Refine option {selected.rank}</label>
      <textarea id="ai-draft-instruction" rows={2} maxLength={1000} disabled={busy} value={instruction}
        placeholder="Keep the same courses and free up Monday afternoon."
        onChange={event => setInstruction(event.target.value)} />
      <div className="ai-draft-actions">
        <ActionButton type="submit" className="secondary" disabled={busy || !instruction.trim()}>Refine option</ActionButton>
      </div>
    </form>}
  </section>;
}
