import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { planTerms, creditTotals } from './graduationPlanForm';
import './GraduationPlanCreate.css';

export default function GraduationPlanCreate({ studentId, onBack, onError }) {
  const path = '/graduation-plans/students/' + encodeURIComponent(studentId);
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [assignments, setAssignments] = useState({});
  const [errors, setErrors] = useState([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let active = true;
    api(path + '/options').then(data => { if (active) setResult({ data }); }).catch(error => {
      if (active) { setResult({ error: error.message }); if (error.status === 401) onError(error); }
    });
    return () => { active = false; };
  }, [path, revision, onError]);

  async function leave() {
    if (!dirty || await askToConfirm('Leave without creating this graduation plan?', { title: 'Unsaved graduation plan', confirmLabel: 'Discard changes', destructive: true })) onBack();
  }
  const data = result?.data;
  const totals = data ? creditTotals(data, assignments) : [];
  const overLimit = totals.some(total => total.hours > total.limit);

  async function create(event) {
    event.preventDefault(); setBusy(true); setErrors([]); setMessage('');
    try {
      const response = await api(path, { method: 'POST', body: { terms: planTerms(data.terms, assignments) } });
      setCreated(response.plan); setMessage(response.message); setDirty(false);
    } catch (error) {
      setMessage(error.message); setErrors(error.errors || []);
      if (error.status === 401) onError(error);
    } finally { setBusy(false); }
  }

  return <section className="graduation-create" aria-label="Create graduation plan" aria-busy={busy}>
    <ActionButton type="button" className="text-button" disabled={busy} onClick={leave}>← Back to advising details</ActionButton>
    <div className="list-heading"><h2>Create graduation plan</h2>
      {!created && <ActionButton type="button" className="secondary" disabled={busy} onClick={() => {
        setResult(null); setRevision(n => n + 1); setErrors([]); setMessage('');
      }}>Refresh academic data</ActionButton>}</div>
    {!result && <LoadingIndicator label="Loading remaining courses and upcoming terms" />}
    {result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {message && <p className={created ? 'alert success' : 'alert error'} role={created ? 'status' : 'alert'}>{message}</p>}
    {errors.length > 0 && <ul className="alert error" aria-label="Graduation-plan validation issues">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
    {data && <>
      <p><strong>{data.student.fullName}</strong> · {data.student.studentId}</p>
      <p>Standard allowance: {data.standardHours} hours per term. Current allowance: {data.allowedHours} hours{data.probation ? ' (probation; no increase permitted)' : ''}.</p>
      <p className="muted">Assign every remaining course. Published offerings, offering seasons, prerequisite order and credit limits are checked again when you create the plan.</p>
      {data.currentRegistrationNote && <p className="muted">{data.currentRegistrationNote}</p>}
      {data.terms.length !== 3 && <p className="alert error" role="status">An Administrator needs to configure the next Winter, Spring and Summer terms before a plan can be created.</p>}
      {created && <p role="status">Plan reference: <strong>{created.id}</strong>. The plan has been created privately with Draft status.</p>}
      {!data.courses.length && <p>No remaining courses are listed in this student’s academic history.</p>}
      <form onSubmit={create}>
        <div className="graduation-create-scroll"><table className="student-table">
          <thead><tr><th scope="col">Remaining course</th><th scope="col">Hours</th><th scope="col">Season / prerequisites</th><th scope="col">Planned term</th></tr></thead>
          <tbody>{data.courses.map(course => <tr key={course.id}>
            <th scope="row">{course.courseCode}<br /><span className="muted">{course.title}</span></th>
            <td>{course.credits}</td>
            <td>{course.offeringSeason || 'Not configured'}<br /><span className="muted">Prerequisites: {course.prerequisites.join(', ') || 'None'}</span></td>
            <td><select aria-label={`Planned term for ${course.courseCode}`} value={assignments[course.id] || ''} required disabled={busy || Boolean(created)}
              onChange={event => { setAssignments(previous => ({ ...previous, [course.id]: event.target.value })); setDirty(true); }}>
              <option value="">Select a term</option>
              {data.terms.map(term => <option key={term.id} value={term.id} disabled={!course.availableTerms.includes(term.id)}>
                {term.termCode}{!course.availableTerms.includes(term.id) ? ' · not offered' : ''}
              </option>)}
              {course.exitExamApproved && data.terms.map(term => <option key={term.id + ':exit'} value={term.id + ':exit'}>{term.termCode} · Approved exit exam</option>)}
            </select>
              {!course.availableTerms.length && !course.exitExamApproved && <p className="alert error">No published offering in its season for the upcoming terms.</p>}
            </td>
          </tr>)}</tbody>
        </table></div>
        <div className="graduation-create-totals" aria-live="polite">{totals.map(total => <p key={total.term}>
          <strong>{data.terms.find(term => term.id === total.term)?.termCode}:</strong> {total.hours} / {total.limit} hours{total.hours > total.limit ? ' · Over limit' : ''}
        </p>)}</div>
        {!created && <ActionButton type="submit" className="primary" disabled={busy || data.terms.length !== 3 || overLimit}>Create graduation plan</ActionButton>}
      </form>
    </>}
  </section>;
}
