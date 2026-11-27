import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import GraduationPlanDraftEditor from './GraduationPlanDraftEditor';
import './GraduationPlanCreate.css';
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
  if (planId) {
    return <GraduationPlanDraftEditor
      key={planId}
      studentId={studentId}
      planId={planId}
      onError={onError}
      onBack={() => setPlanId(null)}
      onChanged={changed}
      onDeleted={message => { setNotice(message); setPlanId(null); changed(); }}
    />;
  }

  const loading = !result || result.revision !== revision;
  const plans = result?.data?.plans || [];

  return <section className="gpc-page gpd-page" aria-label="My graduation-plan drafts" aria-busy={busy || loading}>
    <header className="gpc-hero">
      <div className="gpc-hero-copy">
        <div className="gpc-hero-pills">
          <span className="gpc-pill gpc-pill--gold"><Icon name="save" size={12} />Private drafts</span>
          {result?.data?.studentId && <span className="gpc-pill gpc-pill--mono">{result.data.studentId}</span>}
          {!loading && result?.data && <span className="gpc-pill gpc-pill--glass">
            {plans.length} {plans.length === 1 ? 'draft' : 'drafts'}
          </span>}
        </div>
        <h2>My private graduation-plan drafts</h2>
      </div>

      <div className="gpc-hero-actions">
        <ActionButton type="button" className="secondary gpc-hero-btn" disabled={busy} onClick={onBack}>
          Back to profile
        </ActionButton>
        <ActionButton type="button" className="secondary gpc-hero-btn" disabled={busy || loading} onClick={changed}>
          <Icon name="refresh" size={14} />Refresh
        </ActionButton>
      </div>
    </header>

    <div className="gpd-action-strip">
      <span className="gpd-privacy-note">
        <Icon name="shield" size={15} />Only visible to you until submitted to the Coordinator.
      </span>
      <ActionButton type="button" className="primary" icon="plus" disabled={busy || loading} onClick={async () => {
        setBusy(true); setError(''); setNotice('');
        try {
          const created = await api(path, { method: 'POST', body: { terms: [] } });
          changed(); setPlanId(created.plan.id);
        } catch (err) { setError(err.message); if (err.status === 401) onError(err); }
        finally { setBusy(false); }
      }}>
        {busy ? 'Creating draft…' : 'Save new unfinished draft'}
      </ActionButton>
    </div>

    {(error || result?.error) && <p className="alert error" role="alert">{error || result.error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {loading && <LoadingIndicator label="Loading your saved drafts" />}

    {!loading && result?.data && (plans.length ? (
      <ul className="gpd-cards-grid" role="list">
        {plans.map((plan, index) => (
          <li key={plan.id} className="gpd-draft-card" style={{ '--draft-i': index }}>
            <div className="gpd-draft-top">
              <span className="gpd-status-pill">Private draft</span>
              <span className="gpc-credit-chip">{plan.courseCount} {plan.courseCount === 1 ? 'course' : 'courses'}</span>
            </div>
            <div className="gpd-draft-meta">
              <span><Icon name="clock" size={13} />Last saved: {plan.updatedAt ? new Date(plan.updatedAt).toLocaleString('en-GB') : 'Not recorded'}</span>
              <span className="gpd-ref-chip">{plan.id}</span>
            </div>
            <div className="gpd-draft-footer">
              <ActionButton type="button" className="secondary gpd-open-btn" onClick={() => { setError(''); setNotice(''); setPlanId(plan.id); }}>
                Open draft <Icon name="forward" size={14} />
              </ActionButton>
            </div>
          </li>
        ))}
      </ul>
    ) : (
      <div className="empty gpd-empty">
        <span className="gpd-empty-icon"><Icon name="save" size={24} /></span>
        <strong>No private graduation-plan drafts saved yet</strong>
        <p>Start a new unfinished draft above and return to finish it anytime.</p>
      </div>
    ))}
  </section>;
}
