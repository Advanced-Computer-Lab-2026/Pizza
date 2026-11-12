import { useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import ExtraHoursRequestForm from './ExtraHoursRequestForm';

const labels = { FirstMakeup: 'First-makeup eligibility', SecondMakeup: 'Second-makeup eligibility', Completed157Hours: 'Completed more than 157 hours', RestrictedPair: 'Restricted CS, Math or Physics pair' };
export default function AdvisingApprovalForms({ studentId, rules, onChanged }) {
  const [course, setCourse] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  async function submit(event, path, body) {
    event.preventDefault(); setBusy(true); setMessage(null);
    try { await api(`/schedules/students/${studentId}/${path}`, { method: 'POST', body }); setMessage({ text: 'Request submitted. Track its decision in Advising requests.' }); onChanged(); }
    catch (error) { setMessage({ text: error.message, error: true }); } finally { setBusy(false); }
  }
  const selected = rules.mandatoryCourses.find(c => c._id === course);
  return <section className="profile-card advising-approval-forms"><h3>Request academic approval</h3>
    {message && <p className={`alert ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    <details><summary>Request mandatory-course removal</summary><form onSubmit={e => submit(e, 'mandatory-removals', { course, reasonCode, reason })}>
      <label>Mandatory course<select required value={course} disabled={busy} onChange={e => { setCourse(e.target.value); setReasonCode(''); }}><option value="">Select course</option>{rules.mandatoryCourses.map(c => <option key={c._id} value={c._id}>{c.courseCode} · {c.title}</option>)}</select></label>
      <label>Eligible removal case<select required value={reasonCode} disabled={busy} onChange={e => setReasonCode(e.target.value)}><option value="">Select case</option>{selected?.removalCases.map(c => <option key={c} value={c}>{labels[c]}</option>)}</select></label>
      {selected && !selected.removalCases.length && <p>No removal case is supported by this academic record.</p>}
      <label>Reason<textarea required maxLength={2000} value={reason} disabled={busy} onChange={e => setReason(e.target.value)}/></label>
      <ActionButton className="primary" disabled={busy || !reasonCode || !reason.trim()} type="submit">Submit removal request</ActionButton>
    </form></details>
    <details><summary>Request extra hours</summary><ExtraHoursRequestForm key={studentId} studentId={studentId} onChanged={onChanged}/></details>
  </section>;
}
