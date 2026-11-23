import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import { exitRequestBody } from './exitExamForm';
import ExitExamRequests from './ExitExamRequests';
import './ExitExams.css';

export default function ExitExamRequestCreate({ studentId, onBack, onError }) {
  const path = '/exit-exams/students/' + encodeURIComponent(studentId);
  const [planId, setPlanId] = useState('');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const key = `${planId}:${revision}`;
  useEffect(() => {
    let active = true;
    api(path + '/options' + (planId ? '?planId=' + encodeURIComponent(planId) : '')).then(data => {
      if (active) setResult({ key, data });
    }).catch(err => {
      if (active) { setResult({ key, error: err.message }); if (err.status === 401) onError(err); }
    });
    return () => { active = false; };
  }, [path, planId, revision, key, onError]);
  const loading = result?.key !== key;
  const data = !loading ? result?.data : null;

  return <section className="exit-exams" aria-label="Request an exit exam" aria-busy={loading || busy}>
    <ActionButton type="button" className="text-button" disabled={busy} onClick={async () => {
      if (!reason.trim() || await askToConfirm('Discard the exit-exam explanation you have not submitted?', { title: 'Unsubmitted exit-exam request', destructive: true, confirmLabel: 'Discard explanation' })) onBack();
    }}>← Back to advising details</ActionButton>
    <div className="list-heading"><h2>Request an exit exam</h2><ActionButton type="button" className="secondary" disabled={loading || busy}
      onClick={() => { setRevision(n => n + 1); setError(''); }}>Refresh eligibility</ActionButton></div>
    <p className="muted">The student needs exactly one remaining failed course that cannot be repeated in the next Winter, Spring or Summer term. An unattended course alone does not qualify.</p>
    {loading && <LoadingIndicator label="Checking the student’s remaining failed courses and repeat placements" />}
    {(error || (!loading && result?.error)) && <p className="alert error" role="alert">{error || result.error}</p>}
    {!loading && result?.error && planId && <ActionButton type="button" className="secondary" onClick={() => { setPlanId(''); setError(''); }}>Check without the unavailable draft</ActionButton>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {data && <>
      <p><strong>{data.student.fullName}</strong> · {data.student.studentId}</p>
      <label>Use my saved graduation-plan draft (optional)
        <select value={planId} disabled={busy || loading} onChange={event => setPlanId(event.target.value)}>
          <option value="">Check the course and its prerequisites without a saved draft</option>
          {data.drafts.map(draft => <option key={draft.id} value={draft.id}>
            {draft.courseCount} placed courses · {draft.updatedAt ? new Date(draft.updatedAt).toLocaleString('en-GB') : 'Private draft'} · {draft.id.slice(-6)}
          </option>)}
        </select>
      </label>
      <p className="muted">A selected draft uses its saved placements and credit loads. Save draft edits first. Its contents remain private to you.</p>
      <p className={data.canRequest ? 'alert success' : 'alert'} role="status">{data.eligibility.message}</p>
      {data.eligibility.checks.length > 0 && <ul className="exit-exam-checks">{data.eligibility.checks.map(check => <li key={check}>{check}</li>)}</ul>}
      {data.existingRequest && <p className="alert" role="status">An existing request is {data.existingRequest.status}. A second Pending or Approved request is not allowed.</p>}
      {data.eligibility.course && <form className="exit-exam-form" onSubmit={async event => {
        event.preventDefault(); setBusy(true); setError(''); setNotice('');
        try {
          const response = await api(path + '/requests', { method: 'POST', body: exitRequestBody(data, reason) });
          setNotice(response.message); setReason(''); setRevision(n => n + 1);
        } catch (err) { setError(err.message); if (err.status === 401) onError(err); }
        finally { setBusy(false); }
      }}>
        <p><strong>Failed course:</strong> {data.eligibility.course.courseCode} · {data.eligibility.course.title} · {data.eligibility.course.credits} hours</p>
        <label>Why the course cannot be repeated before graduation
          <textarea required maxLength={2000} value={reason} disabled={busy || !data.canRequest}
            onChange={event => setReason(event.target.value)} placeholder="Explain the unavailable offering or why no valid placement remains." />
        </label>
        <ActionButton type="submit" className="primary" disabled={busy || !data.canRequest || !reason.trim()}>{busy ? 'Submitting…' : 'Submit exit-exam request'}</ActionButton>
      </form>}
    </>}
    <ExitExamRequests role="Advisor" studentId={studentId} onError={onError} refreshKey={revision} />
  </section>;
}
