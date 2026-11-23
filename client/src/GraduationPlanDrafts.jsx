import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import GraduationPlanDraftEditor from './GraduationPlanDraftEditor';
import './GraduationPlanDrafts.css';

export default function GraduationPlanDrafts({ studentId, onBack, onError }) {
  const path = '/graduation-plans/students/' + encodeURIComponent(studentId) + '/drafts';
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [planId, setPlanId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    api(path).then(data => { if (active) setResult({ revision, data }); }).catch(err => {
      if (active) { setResult({ revision, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [path, revision, onError]);

  const changed = () => setRevision(n => n + 1);
  if (planId) return <GraduationPlanDraftEditor key={planId} studentId={studentId} planId={planId}
    onError={onError} onBack={() => setPlanId(null)} onChanged={changed}
    onDeleted={message => { setNotice(message); setPlanId(null); changed(); }} />;
  const loading = !result || result.revision !== revision;

  return <section className="graduation-drafts" aria-label="My graduation-plan drafts" aria-busy={busy || loading}>
    <ActionButton type="button" className="text-button" disabled={busy} onClick={onBack}>← Back to advising details</ActionButton>
    <div className="list-heading"><h2>My private graduation-plan drafts{result?.data ? ` · ${result.data.studentId}` : ''}</h2>
      <ActionButton type="button" className="secondary" disabled={busy || loading} onClick={changed}>Refresh drafts</ActionButton></div>
    <p className="muted">These drafts belong to you. Other Advisors, the student and Coordinators cannot view them. Save an unfinished plan now and return to it later.</p>
    {(error || result?.error) && <p className="alert error" role="alert">{error || result.error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {loading && <LoadingIndicator label="Loading your saved drafts" />}
    <ActionButton type="button" className="primary" disabled={busy || loading} onClick={async () => {
      setBusy(true); setError(''); setNotice('');
      try {
        const created = await api(path, { method: 'POST', body: { terms: [] } });
        changed(); setPlanId(created.plan.id);
      } catch (err) { setError(err.message); if (err.status === 401) onError(err); }
      finally { setBusy(false); }
    }}>{busy ? 'Saving new draft…' : 'Save new unfinished draft'}</ActionButton>
    {!loading && result?.data && (result.data.plans.length ? <ul className="graduation-drafts-list">
      {result.data.plans.map(plan => <li key={plan.id}><div><strong>Private draft</strong> · {plan.courseCount} assigned courses
        <p className="muted">Last saved: {plan.updatedAt ? new Date(plan.updatedAt).toLocaleString('en-GB') : 'Not recorded'}</p>
        <p className="muted">Plan reference: {plan.id}</p></div>
        <ActionButton type="button" className="secondary" onClick={() => { setError(''); setNotice(''); setPlanId(plan.id); }}>Open draft</ActionButton>
      </li>)}
    </ul> : <p>No private graduation-plan drafts saved by you for this student.</p>)}
  </section>;
}
