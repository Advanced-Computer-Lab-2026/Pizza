import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { askToConfirm } from './ui/feedback';
import { exitRequestBody } from './exitExamForm';
import ExitExamRequests from './ExitExamRequests';
import './ExitExams.css';
import './ExitExamRequestCreate.css';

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

  async function handleBack() {
    if (!reason.trim() || await askToConfirm('Discard the exit-exam explanation you have not submitted?', {
      title: 'Unsubmitted exit-exam request',
      destructive: true,
      confirmLabel: 'Discard explanation'
    })) onBack();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await api(path + '/requests', { method: 'POST', body: exitRequestBody(data, reason) });
      setNotice(response.message);
      setReason('');
      setRevision(n => n + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally {
      setBusy(false);
    }
  }

  const eligibilityPill = data
    ? (data.canRequest
      ? { label: 'Eligible to request', tone: 'eec-pill--ok', icon: 'check' }
      : data.existingRequest
        ? { label: `Existing: ${data.existingRequest.status}`, tone: 'eec-pill--gold', icon: 'clock' }
        : { label: 'Not eligible', tone: 'eec-pill--rot', icon: 'close' })
    : null;

  return <section className="eec-page" aria-label="Request an exit exam" aria-busy={loading || busy}>
    <header className="eec-hero">
      <div className="eec-hero-copy">
        <div className="eec-hero-pills">
          <span className="eec-pill eec-pill--gold"><Icon name="check" size={12} />Exit exam</span>
          {data?.student?.studentId && <span className="eec-pill eec-pill--mono">{data.student.studentId}</span>}
          {eligibilityPill && <span className={`eec-pill ${eligibilityPill.tone}`}>
            <Icon name={eligibilityPill.icon} size={12} />{eligibilityPill.label}
          </span>}
        </div>
        <h2>Request an exit exam</h2>
        {data?.student?.fullName && <p className="eec-hero-student">
          <Icon name="user" size={14} />{data.student.fullName}
        </p>}
      </div>
      <div className="eec-hero-actions">
        <ActionButton type="button" className="secondary eec-hero-btn" disabled={busy} onClick={handleBack}>
          ← Back to advising details
        </ActionButton>
        <ActionButton type="button" className="secondary eec-hero-btn" icon="refresh" disabled={loading || busy}
          onClick={() => { setRevision(n => n + 1); setError(''); }}>
          Refresh eligibility
        </ActionButton>
      </div>
    </header>

    <p className="eec-rule-banner">
      <Icon name="shield" size={16} />
      <span>The student needs exactly one remaining failed course that cannot be repeated in the next Winter, Spring or Summer term. An unattended course alone does not qualify.</span>
    </p>

    {loading && <LoadingIndicator label="Checking the student’s remaining failed courses and repeat placements" />}

    {(error || (!loading && result?.error) || notice) && <div className="eec-feedback-stack">
      {(error || (!loading && result?.error)) && <div className="alert error eec-error-row" role="alert">
        <span>{error || result.error}</span>
        {!loading && result?.error && planId && <ActionButton type="button" className="secondary"
          onClick={() => { setPlanId(''); setError(''); }}>Check without the unavailable draft</ActionButton>}
      </div>}
      {notice && <p className="alert success" role="status">{notice}</p>}
    </div>}

    {data && <div className="eec-grid">
      <article className="eec-card eec-card--eligibility">
        <div className="eec-card-head">
          <h3 className="eec-card-title">
            <span className="eec-card-icon"><Icon name="check" size={15} /></span>
            Eligibility check
          </h3>
          {data.drafts?.length > 0 && <span className="eec-char-count">{data.drafts.length} {data.drafts.length === 1 ? 'draft' : 'drafts'}</span>}
        </div>

        <label className="eec-field">
          <span>Use my saved graduation-plan draft (optional)</span>
          <select value={planId} disabled={busy || loading} onChange={event => setPlanId(event.target.value)}>
            <option value="">Check the course and its prerequisites without a saved draft</option>
            {data.drafts.map(draft => <option key={draft.id} value={draft.id}>
              {draft.courseCount} placed courses · {draft.updatedAt ? new Date(draft.updatedAt).toLocaleString('en-GB') : 'Private draft'} · {draft.id.slice(-6)}
            </option>)}
          </select>
          <p className="eec-field-hint">A selected draft uses its saved placements and credit loads. Save draft edits first. Its contents remain private to you.</p>
        </label>

        <p className={`eec-status-box ${data.canRequest ? 'eec-status-box--ok' : 'eec-status-box--blocked'}`} role="status">
          <Icon name={data.canRequest ? 'check' : 'close'} size={16} />
          <span>{data.eligibility.message}</span>
        </p>

        {data.existingRequest && <p className="eec-status-box eec-status-box--existing" role="status">
          <Icon name="clock" size={16} />
          <span>An existing request is <strong>{data.existingRequest.status}</strong>. A second Pending or Approved request is not allowed.</span>
        </p>}

        {data.eligibility.checks.length > 0 && <div className="eec-checks-wrap">
          <h4 className="eec-checks-heading">Evaluation details</h4>
          <ul className="eec-checks-list">
            {data.eligibility.checks.map((check, index) => <li key={check} style={{ animationDelay: `${index * 45}ms` }}>
              <span className="eec-check-dot" aria-hidden="true" />
              <span>{check}</span>
            </li>)}
          </ul>
        </div>}
      </article>

      <article className="eec-card eec-card--form">
        <div className="eec-card-head">
          <h3 className="eec-card-title">
            <span className="eec-card-icon eec-card-icon--rot"><Icon name="edit" size={15} /></span>
            Request submission
          </h3>
        </div>

        {data.eligibility.course ? <form className="eec-form" onSubmit={handleSubmit}>
          <div className="eec-course-spotlight">
            <div className="eec-course-meta">
              <span className="eec-course-kicker">Qualifying failed course</span>
              <p className="eec-course-title">{data.eligibility.course.title}</p>
            </div>
            <div className="eec-course-badges">
              <span className="eec-course-code">{data.eligibility.course.courseCode}</span>
              <span className="eec-course-credits">{data.eligibility.course.credits} {data.eligibility.course.credits === 1 ? 'credit' : 'credits'}</span>
            </div>
          </div>

          <label className="eec-field">
            <span className="eec-field-label-row">
              <span>Why the course cannot be repeated before graduation</span>
              <span className={`eec-char-count ${reason.length > 1800 ? 'eec-char-count--warn' : ''}`}>{reason.length} / 2000</span>
            </span>
            <textarea required maxLength={2000} value={reason} disabled={busy || !data.canRequest}
              onChange={event => setReason(event.target.value)}
              placeholder="Explain the unavailable offering or why no valid placement remains." />
          </label>

          <div className="eec-form-actions">
            <span className="eec-field-hint">
              {data.canRequest ? 'Sent directly to the Coordinator for approval.' : 'Submission is locked until eligibility requirements are met.'}
            </span>
            <ActionButton type="submit" className="primary eec-submit-btn" icon="check"
              disabled={busy || !data.canRequest || !reason.trim()}>
              {busy ? 'Submitting…' : 'Submit'}
            </ActionButton>
          </div>
        </form> : <div className="eec-empty-course">
          <span className="eec-empty-course-icon"><Icon name="book" size={20} /></span>
          <h4>No qualifying failed course</h4>
          <p>An exit-exam request form will appear here when the student has a single remaining failed course eligible for review.</p>
        </div>}
      </article>
    </div>}

    <section className="eec-card eec-card--history" aria-label="Student exit-exam history">
      <div className="eec-card-head">
        <h3 className="eec-card-title">
          <span className="eec-card-icon eec-card-icon--gold"><Icon name="clock" size={15} /></span>
          Student’s exit-exam requests
        </h3>
      </div>
      <ExitExamRequests role="Advisor" studentId={studentId} onError={onError} refreshKey={revision} />
    </section>
  </section>;
}
