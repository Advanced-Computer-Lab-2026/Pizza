import { useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './AiDraftOptimizer.css';

const week = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

function TimetableComparison({ options, rank, onSelect, busy }) {
  return <div className="ai-draft-scroll" tabIndex={0} role="region" aria-label="Weekly timetable comparison">
    <table className="ai-draft-table">
      <thead><tr>
        <th scope="col">Day</th>
        {options.map(option => <th key={option.rank} scope="col" className={rank === option.rank ? 'is-selected' : undefined}>
          <label className="ai-draft-choice">
            <input type="radio" name="ai-draft-option" checked={rank === option.rank} disabled={busy} onChange={() => onSelect(option.rank)} />
            Option {option.rank}{option.rank === 1 && <small>Top ranked</small>}
          </label>
          <dl className="ai-draft-metrics">
            <div><dt>Credit hours</dt><dd>{option.credits}</dd></div>
            <div><dt>Days off</dt><dd>{option.daysOff.length}</dd></div>
            <div><dt>Gaps</dt><dd>{option.gapMinutes} min</dd></div>
            {option.preferenceMatch !== null && <div><dt>Ranked preferences</dt><dd>{option.preferenceMatch}%</dd></div>}
          </dl>
        </th>)}
      </tr></thead>
      <tbody>
        {week.map(day => <tr key={day}>
          <th scope="row">{day}</th>
          {options.map(option => {
            const events = option.events.filter(event => event.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
            return <td key={option.rank} className={rank === option.rank ? 'is-selected' : undefined}>
              {events.length ? <ul className="ai-draft-meetings">
                {events.map(event => <li key={`${event.courseCode}-${event.type}-${event.startTime}`} data-type={event.type}>
                  <span>{event.startTime}–{event.endTime}</span>
                  <strong title={event.courseName}>{event.courseCode}</strong>
                  <small>{event.type} · G{event.groupNumber} · {event.room}</small>
                </li>)}
              </ul> : <span className="ai-draft-day-off">Day off</span>}
            </td>;
          })}
        </tr>)}
        <tr>
          <th scope="row">Rationale</th>
          {options.map(option => <td key={option.rank} className={rank === option.rank ? 'is-selected' : undefined}>
            <p className="ai-draft-rationale">{option.rationale}</p>
            {option.tradeOffs.length > 0 && <div className="ai-draft-tradeoffs"><strong>Trade-offs</strong>
              <ul>{option.tradeOffs.map((tradeOff, index) => <li key={index}>{tradeOff}</li>)}</ul>
            </div>}
          </td>)}
        </tr>
      </tbody>
    </table>
  </div>;
}

export default function AiDraftOptimizer({ studentId, termId, version, saving, onApply, onError }) {
  const [preview, setPreview] = useState(null);
  const [rank, setRank] = useState(1);
  const [instruction, setInstruction] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [operation, setOperation] = useState('');
  const path = `/schedules/students/${encodeURIComponent(studentId)}/draft/ai`;
  const busy = saving || Boolean(operation);

  async function generate(action) {
    setOperation(action);
    setError('');
    setNotice('');
    try {
      const body = action === 'generate' ? { termId, expectedVersion: version ?? null }
        : { runId: preview.runId, rank, instruction: instruction.trim() };
      const data = await api(`${path}/${action}`, { method: 'POST', body, notify: false });
      setNotice(data.notice);
      if (data.options.length) {
        setPreview(data);
        setRank(data.options[0].rank);
        setInstruction('');
      } else if (action === 'generate') {
        setPreview(null);
      }
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    } finally {
      setOperation('');
    }
  }

  async function apply() {
    setOperation('apply');
    setError('');
    try {
      await onApply({ runId: preview.runId, rank });
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    } finally {
      setOperation('');
    }
  }

  const constraints = preview?.constraints;
  return <section className="ads-card ads-card--gold ai-draft" aria-labelledby="ai-draft-heading">
    <header className="ads-card-head">
      <div>
        <h3 id="ai-draft-heading"><Icon name="grid" size={17} />AI draft optimizer</h3>
        <p className="ads-card-sub">Compare ranked schedules based on this student’s preferences. Seats are reserved when you apply an option.</p>
      </div>
      <ActionButton type="button" className="primary" disabled={busy} onClick={() => generate('generate')}>
        {preview ? 'Generate new options' : 'Generate AI draft'}
      </ActionButton>
    </header>
    {operation && <LoadingIndicator variant="inline" label={operation === 'apply' ? 'Applying draft and checking seats' :
      operation === 'refine' ? 'Refining the schedule with Ollama' : 'Finding and ranking schedules with Ollama'} />}
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert info" role="status">{notice}{preview && instruction.trim() ? ' The previous options are still available below.' : ''}</p>}
    {preview && <>
      <TimetableComparison options={preview.options} rank={rank} onSelect={setRank} busy={busy} />
      <form className="ai-draft-refine" onSubmit={event => { event.preventDefault(); if (!busy && instruction.trim()) generate('refine'); }}>
        <label htmlFor="ai-draft-instruction">Refine option {rank}</label>
        {constraints && (constraints.keepSameCourses || constraints.lockedCourseIds.length > 0 || constraints.freeWindows.length > 0) &&
          <p className="ads-card-sub">{[
            constraints.keepSameCourses && 'Keep the same courses',
            constraints.lockedCourseIds.length > 0 && `${constraints.lockedCourseIds.length} course groups locked`,
            ...constraints.freeWindows.map(window => `${window.day} ${window.startTime}–${window.endTime} free`)
          ].filter(Boolean).join(' · ')}</p>}
        <textarea id="ai-draft-instruction" rows={2} maxLength={1000} disabled={busy} value={instruction}
          placeholder="Keep the same courses and free up Monday afternoon."
          onChange={event => setInstruction(event.target.value)} />
        <div className="ai-draft-actions">
          <ActionButton type="submit" className="secondary" disabled={busy || !instruction.trim()}>Refine option</ActionButton>
          <ActionButton type="button" className="primary" disabled={busy} onClick={apply}>Apply option {rank} to draft</ActionButton>
        </div>
      </form>
    </>}
  </section>;
}
