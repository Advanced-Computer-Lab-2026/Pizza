import { useId } from 'react';
import ActionButton from './ui/ActionButton';
import { meetingsForSlot, slotAvailability, slotClashes } from './slotAvailability';

export default function AdvisingSlotPicker({ offering, type, field, value, savedSlotId, entries, offerings, entryIndex, disabled, onChange }) {
  const selectId = useId();
  const slots = (offering.slots || []).filter(slot => slot.type === type);
  if (!slots.length) return <p className="muted slot-no-component">No {type.toLowerCase()} groups are published for this offering.</p>;
  const selected = slots.find(slot => slot.slotId === value);
  const courseCode = offering.course.courseCode;
  const stateFor = slot => {
    const state = slotAvailability(slot, savedSlotId);
    const clash = slotClashes(slot, entries, offerings, entryIndex, field);
    return { ...state, clash, blocked: (!state.known || state.full) && !state.reserved || clash };
  };
  const pending = (value || '') !== (savedSlotId || '');
  return <fieldset className="advising-slot-picker">
    <legend>{type} assignment</legend>
    <div className="slot-assignment-toolbar"><label htmlFor={selectId}>{type} group for {courseCode}</label>
      <span className={`status-badge ${pending ? 'badge-status-approval' : selected ? 'badge-active' : 'badge-inactive'}`}>{pending ? value ? 'Unsaved assignment' : 'Removal pending' : selected ? 'Saved assignment' : 'Not assigned'}</span></div>
    <div className="slot-assignment-controls"><select id={selectId} value={value || ''} disabled={disabled} onChange={event => onChange(event.target.value)} aria-describedby={`${selectId}-help`}>
      <option value="">No {type.toLowerCase()} group assigned</option>
      {slots.map(slot => {
        const state = stateFor(slot);
        const seats = state.known ? `${state.remaining} of ${slot.maxCapacity} seats remaining` : 'Availability unavailable';
        return <option key={slot.slotId} value={slot.slotId} disabled={state.blocked}>
          Group {slot.groupNumber} · {seats}{state.reserved ? ' · Your saved group' : state.full ? ' · Full' : ''}{state.clash ? ' · Time conflict' : ''} · {meetingsForSlot(slot).map(m => `${m.day} ${m.startTime}–${m.endTime}`).join(', ')}
        </option>;
      })}
    </select><ActionButton type="button" className="secondary danger" disabled={disabled || !value} title={!value ? `No ${type.toLowerCase()} assignment to remove.` : undefined} onClick={() => onChange('')}>Remove {type.toLowerCase()} assignment</ActionButton></div>
    <p id={`${selectId}-help`} className="muted slot-help">{pending && !value ? 'This group will be removed and its seat released when you save. The course stays in the draft.' : 'Choose a group or remove this component. Changes take effect when you save the draft.'}</p>
    {selected && <div className="slot-selected-meetings" aria-label={`Selected ${type.toLowerCase()} meetings for ${courseCode}`}>
      {meetingsForSlot(selected).map((meeting, index) => <span key={index}>{meeting.day} {meeting.startTime}–{meeting.endTime} · Room {meeting.room}</span>)}
      {stateFor(selected).blocked && <p className="alert error" role="alert">{stateFor(selected).clash ? 'This group overlaps another selected group. Choose another group or remove the conflicting assignment.' : 'This group is no longer available. Choose another group or refresh seat availability.'}</p>}
    </div>}
    <details className="slot-group-details"><summary>View all {slots.length} {type.toLowerCase()} group{slots.length === 1 ? '' : 's'} and capacities</summary>
      <div className="slot-group-cards">{slots.map(slot => { const state = stateFor(slot); return <div key={slot.slotId} className={`slot-group-card${slot.slotId === value ? ' is-selected' : ''}`}>
        <div className="slot-assignment-toolbar"><strong>Group {slot.groupNumber}</strong><span className={`status-badge ${state.clash || (state.full && !state.reserved) || !state.known ? 'badge-inactive' : 'badge-active'}`}>{state.clash ? 'Time conflict' : state.reserved ? 'Your saved group' : !state.known ? 'Availability unavailable' : state.full ? 'Full' : 'Available'}</span></div>
        <ul>{meetingsForSlot(slot).map((meeting, index) => <li key={index}>{meeting.day} {meeting.startTime}–{meeting.endTime}<span>Room {meeting.room}</span></li>)}</ul>
        <dl className="slot-capacities"><div><dt>Maximum</dt><dd>{slot.maxCapacity ?? '—'}</dd></div><div><dt>Assigned</dt><dd>{slot.assignedCount ?? '—'}</dd></div><div><dt>Remaining</dt><dd>{state.remaining ?? '—'}</dd></div></dl>
      </div>; })}</div>
    </details>
  </fieldset>;
}
