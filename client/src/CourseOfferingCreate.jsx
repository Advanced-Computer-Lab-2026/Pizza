import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import { useEffect, useState } from 'react';
import { api } from './api';
import './CourseOfferingCreate.css';
import DraftBar from './ui/DraftBar';
import { useLocalDraft } from './ui/useLocalDraft';
import { offeringConflicts, offeringResourceConflicts } from './scheduleConflicts';
import { showToast } from './ui/feedback';

const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const newMeeting = () => ({ key: crypto.randomUUID(), day: 'Saturday', startTime: '', endTime: '', room: '' });
const newSlot = () => ({ key: crypto.randomUUID(), type: 'Lecture', groupNumber: '', maxCapacity: '', instructor: '', meetings: [newMeeting()] });
const newEligibleGroup = () => ({ key: crypto.randomUUID(), major: '', semester: '' });
const newForm = () => ({ course: '', term: '', instructors: [], eligibleGroups: [newEligibleGroup()], slots: [newSlot()] });
const idOf = value => value?._id || value;
const resourceSignature = value => JSON.stringify({ term: value.term, instructors: value.instructors.slice().sort(), slots: value.slots.map(slot => ({ instructor: slot.instructor, meetings: slot.meetings.map(meeting => ({ day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room, instructor: meeting.instructor || '' })) })) });
function editForm(offering, slotId) {
  return {
    course: idOf(offering.course), term: idOf(offering.term), instructors: offering.instructors.filter(Boolean).map(idOf),
    eligibleGroups: offering.eligibleGroups.map(group => ({ key: crypto.randomUUID(), major: group.major, semester: group.semester })),
    slots: offering.slots.filter(slot => !slotId || slot.slotId === slotId).map(slot => ({
      key: slot.slotId, slotId: slot.slotId, type: slot.type, groupNumber: slot.groupNumber,
      maxCapacity: slot.maxCapacity, assignedCount: slot.assignedCount, instructor: slot.instructor ? idOf(slot.instructor) : '',
      meetings: (slot.meetings?.length ? slot.meetings : [slot]).map(meeting => ({
        key: crypto.randomUUID(), day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
        instructor: meeting.instructor ? idOf(meeting.instructor) : ''
      }))
    }))
  };
}

export default function CourseOfferingCreate({ onError, offering, slotId, onSaved, onCancel, onReload, draftOwner }) {
  const editing = Boolean(offering);
  const [options, setOptions] = useState({ courses: [], terms: [], instructors: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => editing ? editForm(offering, slotId) : newForm());
  const [created, setCreated] = useState(null);
  const localDraft = useLocalDraft(`${draftOwner}:offering:${offering?._id || 'new'}:${slotId || 'all'}`);
  const [resources, setResources] = useState(null);
  const checkingResources = Boolean(form.term) && resources?.term !== form.term;
  const relatedOfferings = resources?.term === form.term ? resources.offerings : [];
  const otherSlots = slotId ? offering.slots.filter(slot => slot.slotId !== slotId) : [];
  const timetableChanged = !editing || resourceSignature(form) !== resourceSignature(editForm(offering, slotId));
  const clashes = timetableChanged ? [...offeringConflicts([...form.slots, ...otherSlots], form.instructors), ...offeringResourceConflicts(form.slots, form.instructors, relatedOfferings.filter(item => item._id !== offering?._id))] : [];

  useEffect(() => {
    if (!form.term) return;
    let active = true;
    api('/course-offerings?term=' + encodeURIComponent(form.term)).then(data => {
      if (active) setResources({ term: form.term, offerings: data.offerings || [] });
    }).catch(err => {
      if (active) setResources({ term: form.term, offerings: [], error: err.message });
      if (active && err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [form.term, refresh, onError]);

  useEffect(() => {
    let active = true;
    api('/course-offerings/options').then(data => {
      if (active) { setOptions(data); setError(''); }
    }).catch(err => {
      if (active) { setError(err.message); if (err.status === 401) onError(err); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, onError]);

  const selectedCourse = options.courses.find(course => course._id === form.course);
  const selectedTerm = options.terms.find(term => term._id === form.term);
  const unavailable = !editing && (!options.courses.length || !options.terms.length || !options.instructors.length);
  const hasAssignments = editing && offering.slots.some(slot => slot.assignedCount > 0);
  const invalidReason = resources?.term === form.term && resources.error ? 'The conflict check could not load. Refresh choices before saving.' : clashes.length ? 'Resolve the meeting conflicts listed below.' : unavailable ? 'Create a catalogue course and academic term, then add an active instructor.'
    : !form.course || !form.term ? 'Choose a course and academic term.'
      : !editing && !selectedCourse?.recommendedSemester ? 'The selected course needs a recommended semester in the catalogue.'
        : !form.instructors.length ? 'Select at least one instructor.'
          : form.eligibleGroups.some(group => !group.major.trim() || (editing && !Number(group.semester))) ? 'Complete every eligible student group.'
            : !form.slots.length || form.slots.some(slot => !Number.isInteger(Number(slot.groupNumber)) || Number(slot.groupNumber) < 1 || slot.maxCapacity === '' || !Number.isInteger(Number(slot.maxCapacity)) || Number(slot.maxCapacity) < 0 || Number(slot.maxCapacity) < (slot.assignedCount || 0)
              || slot.meetings.some(meeting => !meeting.day || !meeting.startTime || !meeting.endTime || meeting.startTime >= meeting.endTime || !meeting.room.trim()))
              ? 'Complete each meeting and set a capacity at least as large as the assigned count.' : '';
  const instructorChoices = [...options.instructors];
  if (editing) for (const instructor of offering.instructors.filter(Boolean)) {
    if (!instructorChoices.some(item => item._id === instructor._id)) instructorChoices.push(instructor);
  }

  function updateSlot(key, updates) {
    setForm(current => ({ ...current, slots: current.slots.map(slot => slot.key === key ? { ...slot, ...updates } : slot) }));
  }

  function updateMeeting(slotKey, meetingKey, updates) {
    setForm(current => ({ ...current, slots: current.slots.map(slot => slot.key === slotKey ? {
      ...slot, meetings: slot.meetings.map(meeting => meeting.key === meetingKey ? { ...meeting, ...updates } : meeting)
    } : slot) }));
  }

  function toggleInstructor(id, checked) {
    setForm(current => ({
      ...current,
      instructors: checked ? [...current.instructors, id] : current.instructors.filter(value => value !== id),
      slots: current.slots.map(slot => ({
        ...slot, instructor: !checked && slot.instructor === id ? '' : slot.instructor,
        meetings: slot.meetings.map(meeting => !checked && meeting.instructor === id ? { ...meeting, instructor: '' } : meeting)
      }))
    }));
  }

  async function submit(event) {
    event.preventDefault();
    if (checkingResources) return;
    setError(''); setCreated(null);
    if (invalidReason) { showToast(invalidReason, 'error'); return; }
    if (!form.instructors.length) { setError('Select at least one instructor.'); return; }
    setSaving(true);
    try {
      const slots = form.slots.map(slot => ({
        ...(editing ? { slotId: slot.slotId } : {}),
        type: slot.type, groupNumber: Number(slot.groupNumber), maxCapacity: Number(slot.maxCapacity),
        ...(slot.instructor ? { instructor: slot.instructor } : {}),
        meetings: slot.meetings.map(meeting => ({ day: meeting.day, startTime: meeting.startTime, endTime: meeting.endTime, room: meeting.room,
          ...(meeting.instructor ? { instructor: meeting.instructor } : {}) }))
      }));
      let body = {
        course: form.course, term: form.term, instructors: form.instructors,
        // REQ 22: on creation the server uses the course's recommended semester for every group.
        eligibleGroups: form.eligibleGroups.map(group => editing ? { major: group.major, semester: Number(group.semester) } : { major: group.major }),
        slots, ...(editing ? { expectedVersion: offering.__v || 0 } : {})
      };
      if (slotId) {
        const { slotId: unchangedId, ...changes } = slots[0];
        body = { ...changes, instructor: form.slots[0].instructor || null, expectedVersion: offering.__v || 0 };
        if (unchangedId !== slotId) throw new Error('Reload the slot before editing.');
      }
      const path = editing ? '/course-offerings/' + offering._id + (slotId ? '/slots/' + encodeURIComponent(slotId) : '') : '/course-offerings';
      const data = await api(path, { method: editing ? 'PATCH' : 'POST', body });
      localDraft.clear();
      if (editing) onSaved(data.offering);
      else { setCreated({ offering: data.offering, course: selectedCourse, term: selectedTerm }); setForm(newForm()); }
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally { setSaving(false); }
  }

  return <section className="offering-create" aria-busy={loading || checkingResources || saving}>
    <div className="list-heading">
      <span>{editing ? 'Update saved details. Assigned counts and remaining seats are calculated by the system.' : 'Create an offering from an existing course and academic term.'}</span>
      <ActionButton type="button" className="secondary" disabled={loading || saving} onClick={() => { setLoading(true); setRefresh(value => value + 1); }}>Refresh choices</ActionButton>
    </div>
    {error && <p className="alert error" role="alert">{error}</p>}
    {editing && error.includes('offering changed') && <ActionButton type="button" className="secondary" onClick={onReload}>Reload latest offering</ActionButton>}
    {loading && <LoadingIndicator label="Loading courses, terms and instructors" />}
    {!loading && unavailable && <p className="alert error">Create at least one catalogue course and academic term, and ensure an active GUC staff account exists before creating an offering.</p>}
    {created && <div className="offering-summary">
      <p className="alert success" role="status">{created.course.courseCode} created for {created.term.year} {created.term.season} as an unpublished draft.</p>
      <p className="muted">Eligible groups: {created.offering.eligibleGroups.map(group => `${group.major} / semester ${group.semester}`).join(', ')}</p>
      <p className="muted">Assigned students start at zero. The draft must be published before scheduling can use it.</p>
      <div className="offering-table-scroll"><table className="management-table">
        <thead><tr><th scope="col">Component</th><th scope="col">Group</th><th scope="col">Meetings</th><th scope="col">Maximum</th><th scope="col">Assigned</th><th scope="col">Remaining</th></tr></thead>
        <tbody>{created.offering.slots.map(slot => <tr key={slot.slotId}>
          <td>{slot.type}</td><td>{slot.groupNumber}</td>
          <td>{slot.meetings.map((meeting, index) => <div key={index}>{meeting.day} {meeting.startTime}–{meeting.endTime}, {meeting.room}</div>)}</td>
          <td>{slot.maxCapacity}</td><td>{slot.assignedCount}</td><td>{slot.remainingCapacity}</td>
        </tr>)}</tbody>
      </table></div>
    </div>}
    <DraftBar controller={localDraft} value={form} onRestore={setForm} disabled={loading || saving}/>
    {checkingResources && <LoadingIndicator label="Checking room and instructor availability for this term" />}
    {resources?.term === form.term && resources.error && <p className="alert error" role="alert">{resources.error} Use Refresh choices to retry the conflict check.</p>}
    {clashes.length > 0 && <section className="alert error" role="status"><strong>Scheduling conflicts</strong><p>Resolve these room, instructor or group overlaps before saving. Final availability is checked again when you submit.</p><ul>{clashes.map(clash => <li key={clash}>{clash}</li>)}</ul></section>}
    <form onSubmit={submit}>
      <fieldset disabled={loading || saving || unavailable} className="offering-fieldset">
        <legend>{slotId ? 'Edit slot group' : 'Course and term'}</legend>
        <div className="offering-grid">
          <label>Catalogue course<select required disabled={Boolean(slotId || hasAssignments)} value={form.course} onChange={event => setForm({ ...form, course: event.target.value })}>
            <option value="">Select a course</option>
            {options.courses.map(course => <option key={course._id} value={course._id}>{course.courseCode} — {course.title}</option>)}
          </select></label>
          <label>Academic year and term<select required disabled={Boolean(slotId || hasAssignments)} value={form.term} onChange={event => setForm({ ...form, term: event.target.value })}>
            <option value="">Select an academic term</option>
            {options.terms.map(term => <option key={term._id} value={term._id}>{term.year} {term.season} ({term.termCode})</option>)}
          </select></label>
        </div>
        <p className="muted">Publication status: <strong>{editing && offering.isPublished ? 'Published' : 'Unpublished draft'}</strong></p>
        {editing && !slotId && <p className="muted">An offering used by schedules or templates cannot change its course or term.</p>}
        {!slotId && <fieldset className="offering-instructors"><legend>Assigned instructors — choose at least one</legend>
          {instructorChoices.map(instructor => <label key={instructor._id}>
            <input type="checkbox" checked={form.instructors.includes(instructor._id)} onChange={event => toggleInstructor(instructor._id, event.target.checked)} />
            <span>{instructor.fullName}<small>{instructor.email}</small></span>
          </label>)}
        </fieldset>}
        {!slotId && <><h2>Eligible student groups</h2>
        {!editing && <p className="muted" role="status">Semester: {!selectedCourse ? 'select a catalogue course to use its recommended semester.'
          : selectedCourse.recommendedSemester ? <><strong>{selectedCourse.recommendedSemester}</strong> — the recommended semester of {selectedCourse.courseCode}, used for every eligible major.</>
          : `${selectedCourse.courseCode} has no recommended semester in the course catalogue. Update the course before creating its offering.`}</p>}
        {form.eligibleGroups.map((group, index) => <div className="offering-grid offering-eligible" key={group.key}>
          <label>Major<input required placeholder="e.g. CS or DMET" value={group.major} onChange={event => setForm({ ...form, eligibleGroups: form.eligibleGroups.map(item => item.key === group.key ? { ...item, major: event.target.value } : item) })} /></label>
          {editing ? <label>Semester<input required type="number" min="1" step="1" value={group.semester} onChange={event => setForm({ ...form, eligibleGroups: form.eligibleGroups.map(item => item.key === group.key ? { ...item, semester: event.target.value } : item) })} /></label>
            : <label>Semester<input readOnly value={selectedCourse?.recommendedSemester ?? ''} placeholder="From course" /></label>}
          <ActionButton type="button" className="secondary" disabled={form.eligibleGroups.length === 1} title={form.eligibleGroups.length === 1 ? 'At least one eligible group is required' : undefined} aria-label={`Remove eligible group ${index + 1}`} onClick={() => setForm({ ...form, eligibleGroups: form.eligibleGroups.filter(item => item.key !== group.key) })}>Remove</ActionButton>
        </div>)}
        <ActionButton type="button" className="secondary" onClick={() => setForm({ ...form, eligibleGroups: [...form.eligibleGroups, newEligibleGroup()] })}>{editing ? 'Add eligible group' : 'Add eligible major'}</ActionButton></>}
        <h2>Lecture, tutorial and lab groups</h2>
        <p className="muted">Add the groups and weekly meetings required by the curriculum. Two hours represent one lecture, tutorial or lab meeting. A group can have several meetings that share the same seats.</p>
        {selectedCourse?.components && Object.values(selectedCourse.components).some(hours => hours > 0) && <p className="muted">Catalogue hours: {selectedCourse.components.lectureHours} lecture / {selectedCourse.components.tutorialHours} tutorial / {selectedCourse.components.labHours} lab.</p>}
        {form.slots.map((slot, index) => <fieldset className="offering-slot" key={slot.key}>
          <legend>Slot group {index + 1}</legend>
          <div className="offering-grid">
            <label>Component<select disabled={Boolean(slot.assignedCount)} value={slot.type} onChange={event => updateSlot(slot.key, { type: event.target.value })}>
              <option>Lecture</option><option>Tutorial</option><option>Lab</option>
            </select></label>
            <label>Group number<input required type="number" min="1" step="1" value={slot.groupNumber} onChange={event => updateSlot(slot.key, { groupNumber: event.target.value })} /></label>
            <label>Maximum capacity<input required type="number" min={slot.assignedCount || 0} step="1" value={slot.maxCapacity} onChange={event => updateSlot(slot.key, { maxCapacity: event.target.value })} /></label>
            <label>Group instructor<select value={slot.instructor} onChange={event => updateSlot(slot.key, { instructor: event.target.value })}>
              <option value="">Offering instructors</option>
              {instructorChoices.filter(instructor => form.instructors.includes(instructor._id)).map(instructor => <option key={instructor._id} value={instructor._id}>{instructor.fullName}</option>)}
            </select></label>
          </div>
          <p className="muted">Assigned: {slot.assignedCount || 0} · Remaining: {slot.maxCapacity === '' ? '—' : Number(slot.maxCapacity) - (slot.assignedCount || 0)}{editing && ' · Capacity cannot be below the assigned count.'}</p>
          {slot.meetings.map((meeting, meetingIndex) => <div className="offering-meeting" key={meeting.key}>
            <h3>Meeting {meetingIndex + 1}</h3>
            <div className="offering-grid">
              <label>Day<select value={meeting.day} onChange={event => updateMeeting(slot.key, meeting.key, { day: event.target.value })}>{days.map(day => <option key={day}>{day}</option>)}</select></label>
              <label>Start time<input required type="time" value={meeting.startTime} onChange={event => updateMeeting(slot.key, meeting.key, { startTime: event.target.value })} /></label>
              <label>End time<input required type="time" value={meeting.endTime} onChange={event => updateMeeting(slot.key, meeting.key, { endTime: event.target.value })} /></label>
              <label>Room<input required value={meeting.room} placeholder="e.g. C7.301" onChange={event => updateMeeting(slot.key, meeting.key, { room: event.target.value })} /></label>
              {editing && <label>Meeting instructor<select value={meeting.instructor || ''} onChange={event => updateMeeting(slot.key, meeting.key, { instructor: event.target.value })}>
                <option value="">Use group / offering instructors</option>
                {instructorChoices.filter(instructor => form.instructors.includes(instructor._id)).map(instructor => <option key={instructor._id} value={instructor._id}>{instructor.fullName}</option>)}
              </select></label>}
            </div>
            <ActionButton type="button" className="secondary" disabled={slot.meetings.length === 1} title={slot.meetings.length === 1 ? 'Each group needs at least one meeting' : undefined} aria-label={`Remove meeting ${meetingIndex + 1} from slot group ${index + 1}`} onClick={() => updateSlot(slot.key, { meetings: slot.meetings.filter(item => item.key !== meeting.key) })}>Remove meeting</ActionButton>
          </div>)}
          <div className="offering-actions">
            <ActionButton type="button" className="secondary" onClick={() => updateSlot(slot.key, { meetings: [...slot.meetings, newMeeting()] })}>Add weekly meeting</ActionButton>
            {!editing && <ActionButton type="button" className="secondary" disabled={form.slots.length === 1} title={form.slots.length === 1 ? 'At least one slot group is required' : undefined} aria-label={`Remove slot group ${index + 1}`} onClick={() => setForm({ ...form, slots: form.slots.filter(item => item.key !== slot.key) })}>Remove group</ActionButton>}
          </div>
        </fieldset>)}
        <div className="offering-actions">
          {!editing && <ActionButton type="button" className="secondary" onClick={() => setForm({ ...form, slots: [...form.slots, newSlot()] })}>Add lecture / tutorial / lab group</ActionButton>}
          <ActionButton type="button" className="secondary" onClick={() => { setForm(editing ? editForm(offering, slotId) : newForm()); setError(''); setCreated(null); }}>{editing ? 'Reset changes' : 'Clear form'}</ActionButton>
          {onCancel && <ActionButton type="button" className="secondary" onClick={onCancel}>{editing ? 'Cancel editing' : 'Cancel and return to catalogue'}</ActionButton>}
          <ActionButton type="submit" className="primary" disabled={checkingResources || Boolean(invalidReason) || saving} aria-busy={checkingResources} title={invalidReason || undefined} aria-describedby={invalidReason ? 'offering-save-reason' : undefined}>{saving ? (editing ? 'Saving…' : 'Creating…') : editing ? 'Save changes' : 'Create unpublished offering'}</ActionButton>
        </div>
        {invalidReason && <p className="field-hint" id="offering-save-reason">{invalidReason}</p>}
      </fieldset>
    </form>
  </section>;
}
