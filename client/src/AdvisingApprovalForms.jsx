import { useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';

const labels = { FirstMakeup: 'First-makeup eligibility', SecondMakeup: 'Second-makeup eligibility', Completed157Hours: 'Completed more than 157 hours', RestrictedPair: 'Restricted CS, Math or Physics pair' };
export default function AdvisingApprovalForms({ studentId, rules, offerings, onChanged }) {
  const [course, setCourse] = useState('');
  const [reasonCode, setReasonCode] = useState('');
  const [reason, setReason] = useState('');
  const [courses, setCourses] = useState([]);
  const [hours, setHours] = useState('');
  const [bachelor, setBachelor] = useState(false);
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
    <details><summary>Request extra hours</summary>{rules.probation ? <p>Probation students cannot receive extra hours.</p> : <form onSubmit={e => submit(e, 'extra-hours', { courses, hours: Number(hours), bachelorCompanions: bachelor })}>
      <p className="muted">New-course hours cost EGP 800; repeated-course hours cost EGP 1,000. Coordinator approval is followed by the student’s wallet payment or installment deferral.</p>
      <label><input type="checkbox" checked={bachelor} disabled={busy || !rules.bachelorEligible} onChange={e => setBachelor(e.target.checked)}/> Bachelor-project companion courses (all companion hours require approval)</label>
      <fieldset disabled={busy}><legend>Courses requiring extra hours</legend>{offerings.filter(o => !/bachelor.*project/i.test(o.course.title)).map(o => <label className="preference-row" key={o._id}><input type="checkbox" checked={courses.includes(o.course._id)} onChange={e => setCourses(c => e.target.checked ? [...c, o.course._id] : c.filter(id => id !== o.course._id))}/>{o.course.courseCode} · {o.course.title} · {o.course.credits} hours</label>)}</fieldset>
      <label>Requested hours<input required type="number" min="0.5" max="34" step="0.5" value={hours} onChange={e => setHours(e.target.value)} disabled={busy}/></label>
      <ActionButton className="primary" type="submit" disabled={busy || !courses.length || !hours}>Submit extra-hours request</ActionButton>
    </form>}</details>
  </section>;
}
