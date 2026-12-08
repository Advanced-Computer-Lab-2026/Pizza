import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { newClientMessageId } from './chatState';
import { WEEK_ORDER, findOpenThread, formatFactValue, groupShareable, shortDay } from './chatContext';
import WeeklyCalendar from './WeeklyCalendar';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { showToast } from './ui/feedback';
import './WeeklySchedule.css';
import './ChatContext.css';

// Feature 4 academic context UI (REQ 159, 160). Owner: Zeyad.
// Cards only ever display what the server resolves live for the current viewer.

function WeekStrip({ days }) {
  const byDay = new Map((days || []).map(entry => [entry.day, entry.meetings]));
  return <ol className="ctx-week" aria-label="Meetings per day">
    {WEEK_ORDER.map(day => {
      const count = byDay.get(day) || 0;
      return <li key={day} data-busy={count > 0} title={`${day}: ${count ? `${count} meeting${count === 1 ? '' : 's'}` : 'day off'}`}>
        <span>{shortDay(day)}</span><strong>{count || '–'}</strong>
      </li>;
    })}
  </ol>;
}

// REQ 159/160: one live record card. `card` comes from the resolve endpoint.
export function RecordCard({ card, onOpen, onPreview, onDiscuss, compact = false }) {
  if (!card) {
    return <div className="ctx-card" data-state="loading"><LoadingIndicator label="Loading record" /></div>;
  }
  if (card.failed) {
    return <div className="ctx-card" data-state="unavailable"><Icon name="refresh" size={18} /><p>The record details could not be loaded right now.</p></div>;
  }
  if (!card.available) {
    return <div className="ctx-card" data-state="unavailable" role="note">
      <Icon name="shield" size={18} />
      <div><strong>{card.typeLabel}</strong><p>{card.message}</p></div>
    </div>;
  }
  const facts = compact ? card.facts.slice(0, 2) : card.facts;
  return <div className="ctx-card" data-type={card.entityType}>
    <header className="ctx-card-head">
      <span className="ctx-card-icon" aria-hidden="true"><Icon name={card.entityType === 'Schedule' ? 'calendar' : card.entityType === 'GraduationPlan' ? 'book' : ['PaymentTransaction', 'DeferredCharge'].includes(card.entityType) ? 'wallet' : 'inbox'} size={17} /></span>
      <div className="ctx-card-title">
        <small>{card.typeLabel}</small>
        <strong>{card.title}</strong>
      </div>
      <span className="ctx-status" data-tone={card.tone}>{card.statusLabel}</span>
    </header>
    {card.schedule && <WeekStrip days={card.schedule.days} />}
    {facts.length > 0 && <dl className="ctx-facts">
      {facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{formatFactValue(fact)}</dd></div>)}
    </dl>}
    {(onPreview || onOpen || onDiscuss) && <div className="ctx-card-actions">
      {card.entityType === 'Schedule' && onPreview && <button type="button" className="ctx-link" onClick={() => onPreview(card)}>
        <Icon name="eye" size={14} />Preview timetable</button>}
      {card.open && onOpen && <button type="button" className="ctx-link" onClick={() => onOpen(card)}>
        <Icon name="external" size={14} />Open record</button>}
      {onDiscuss && <button type="button" className="ctx-link" onClick={() => onDiscuss(card)}>
        <Icon name="chat" size={14} />Discuss</button>}
    </div>}
  </div>;
}

function useModal(open) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return ref;
}

// REQ 160: read-only timetable behind a schedule card. Opening it never changes or approves the schedule.
export function SchedulePreviewDialog({ conversationId, scheduleId, onClose, onOpen }) {
  const ref = useModal(Boolean(scheduleId));
  const [result, setResult] = useState({ key: null, schedule: null, error: '' });

  useEffect(() => {
    if (!scheduleId) return undefined;
    let active = true;
    api(`/advising-context/conversations/${conversationId}/schedules/${scheduleId}`)
      .then(data => { if (active) setResult({ key: scheduleId, schedule: data.schedule, error: '' }); })
      .catch(error => { if (active) setResult({ key: scheduleId, schedule: null, error: error.message }); });
    return () => { active = false; };
  }, [conversationId, scheduleId]);

  const state = { ...result, loading: result.key !== scheduleId };
  const schedule = state.loading ? null : state.schedule;
  return <dialog ref={ref} className="ctx-dialog ctx-dialog-wide" aria-label="Shared schedule preview" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <header className="ctx-dialog-head">
      <div>
        <small>Shared draft schedule · read-only preview</small>
        <h2>{schedule ? `${schedule.term || 'Schedule'} · version ${schedule.version}` : 'Schedule preview'}</h2>
      </div>
      <button type="button" className="chat-icon-button" aria-label="Close preview" onClick={onClose}><Icon name="close" size={18} /></button>
    </header>
    <div className="ctx-dialog-body">
      {state.loading ? <LoadingIndicator label="Loading timetable" />
        : state.error ? <p className="alert error" role="alert">{state.error}</p>
          : <>
            <div className="ctx-preview-summary">
              <span className="ctx-status" data-tone="pending">{schedule.statusLabel}</span>
              <span><strong>{schedule.courseCount}</strong> courses</span>
              <span><strong>{schedule.creditHours}</strong> credit hours</span>
              <span><strong>{schedule.daysOff.length}</strong> days off</span>
            </div>
            {schedule.issues?.length > 0 && <div className="alert error" role="status">
              <strong>Open validation issues</strong>
              <ul>{schedule.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
            </div>}
            <WeeklyCalendar schedule={{ events: schedule.events, issues: schedule.issues }} title="Shared timetable" />
            {schedule.courses.length > 0 && <table className="ctx-course-table">
              <thead><tr><th scope="col">Course</th><th scope="col">Category</th><th scope="col">Credits</th></tr></thead>
              <tbody>{schedule.courses.map(course => <tr key={course.courseCode}>
                <td><strong>{course.courseCode}</strong> {course.title}</td><td>{course.category}</td><td>{course.credits ?? '—'}</td>
              </tr>)}</tbody>
            </table>}
          </>}
    </div>
    <footer className="ctx-dialog-foot">
      <p>Discussing a schedule does not change or approve it.</p>
      <div>
        {onOpen && <ActionButton type="button" className="secondary" icon="external" showLabel onClick={onOpen}>Open schedule page</ActionButton>}
        <ActionButton type="button" className="primary" onClick={onClose}>Close</ActionButton>
      </div>
    </footer>
  </dialog>;
}

// REQ 159/160: choose a live record of this student to share as a card, or to start a discussion about.
// Mounted only while open, so every opening starts from a clean selection.
export function SharePicker({ conversationId, threadId, initialGroup, threads = [], onClose, onShared, onThreadOpened }) {
  const ref = useModal(true);
  const [state, setState] = useState({ loading: true, records: [], error: '' });
  const [selected, setSelected] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [group, setGroup] = useState(initialGroup || 'all');

  useEffect(() => {
    let active = true;
    api(`/advising-context/conversations/${conversationId}/shareable`)
      .then(data => { if (active) setState({ loading: false, records: data.records || [], error: '' }); })
      .catch(error => { if (active) setState({ loading: false, records: [], error: error.message }); });
    return () => { active = false; };
  }, [conversationId]);

  const groups = groupShareable(state.records).filter(entry => group === 'all' || entry.key === group);
  const record = state.records.find(entry => `${entry.entityType}:${entry.entityId}` === selected);
  const reference = record ? { entityType: record.entityType, entityId: record.entityId } : null;
  // REQ 161: a record with an open discussion gets "Go to discussion" instead of a second thread.
  const openThread = reference ? findOpenThread(threads, reference) : null;

  async function share() {
    if (!reference) return;
    setBusy('share');
    try {
      const data = await api(`/advising-context/conversations/${conversationId}/cards`, {
        method: 'POST', notify: false,
        body: { reference, body: note.trim(), clientMessageId: newClientMessageId(), ...(threadId ? { threadId } : {}) }
      });
      onShared?.(data.message);
      showToast(`${record.typeLabel} shared.`);
      onClose();
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function discuss() {
    if (!reference) return;
    if (openThread) {
      onThreadOpened?.(openThread.id);
      onClose();
      return;
    }
    if (!note.trim()) {
      showToast('Write the first message of the discussion in the note.', 'error');
      return;
    }
    setBusy('discuss');
    try {
      const data = await api(`/advising-context/conversations/${conversationId}/threads`, {
        method: 'POST', notify: false, body: { reference, body: note.trim(), clientMessageId: newClientMessageId() }
      });
      onShared?.(data.message);
      onThreadOpened?.(data.thread.id);
      showToast('Discussion started.');
      onClose();
    } catch (error) {
      showToast(error.message, 'error');
      // An open discussion about this record already exists: take the user there instead.
      if (error.status === 409 && /already exists/i.test(error.message)) {
        onThreadOpened?.({ reference });
        onClose();
      }
    } finally {
      setBusy('');
    }
  }

  const filters = [['all', 'All'], ['Schedule', 'Schedules'], ['Request', 'Requests'], ['GraduationPlan', 'Plan'], ['Payment', 'Payments']];
  return <dialog ref={ref} className="ctx-dialog" aria-label="Share an academic record" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <header className="ctx-dialog-head">
      <div>
        <small>{threadId ? 'Share in this discussion' : 'Share in the conversation'}</small>
        <h2>Share an academic record</h2>
      </div>
      <button type="button" className="chat-icon-button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
    </header>
    <div className="ctx-dialog-body">
      <p className="ctx-hint">Select a record, then share it as a card or start a discussion about it. Cards show the record's live status to both of you; only a link to the record is stored in the chat.</p>
      <div className="ctx-segmented" role="group" aria-label="Record type">
        {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={group === value} onClick={() => setGroup(value)}>{label}</button>)}
      </div>
      {state.loading ? <LoadingIndicator label="Loading records" />
        : state.error ? <p className="alert error" role="alert">{state.error}</p>
          : !groups.length ? <div className="ctx-empty"><Icon name="inbox" size={24} /><p>No records of this type are available to share.</p></div>
            : <div className="ctx-picker" role="radiogroup" aria-label="Records">
              {groups.map(entry => <fieldset key={entry.key}>
                <legend>{entry.label}</legend>
                {entry.records.map(item => {
                  const key = `${item.entityType}:${item.entityId}`;
                  return <label key={key} className="ctx-pick" data-disabled={!item.shareable}>
                    <input type="radio" name="ctx-record" value={key} checked={selected === key} disabled={!item.shareable}
                      onChange={() => setSelected(key)} />
                    <span className="ctx-pick-copy">
                      <strong>{item.title}</strong>
                      <small>{item.facts.slice(0, 2).map(fact => `${fact.label}: ${formatFactValue(fact)}`).join(' · ')}</small>
                      {!item.shareable && <small className="ctx-pick-warning">Not visible to the other participant yet</small>}
                      {findOpenThread(threads, item) && <small className="ctx-pick-thread"><Icon name="chat" size={12} />Has an open discussion</small>}
                    </span>
                    <span className="ctx-status" data-tone={item.tone}>{item.statusLabel}</span>
                  </label>;
                })}
              </fieldset>)}
            </div>}
      <label className="ctx-field">
        <span>{threadId ? 'Note (optional)' : openThread ? 'Note (optional)' : 'Note — optional for sharing, required to start a discussion'}</span>
        <textarea rows={2} maxLength={1000} value={note} onChange={event => setNote(event.target.value)}
          placeholder="e.g. Could you check the lab time on Sunday?" />
      </label>
    </div>
    <footer className="ctx-dialog-foot">
      <ActionButton type="button" className="secondary" onClick={onClose}>Cancel</ActionButton>
      <div>
        {!threadId && <ActionButton type="button" className="secondary" icon="chat" showLabel disabled={!reference || Boolean(busy)}
          loading={busy === 'discuss'} onClick={discuss}>{openThread ? 'Go to discussion' : 'Start discussion'}</ActionButton>}
        <ActionButton type="button" className="primary" icon="send" showLabel disabled={!reference || Boolean(busy)} loading={busy === 'share'} onClick={share}>
          {threadId ? 'Share in discussion' : 'Share card'}
        </ActionButton>
      </div>
    </footer>
  </dialog>;
}
