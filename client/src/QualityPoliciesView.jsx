import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { policyBody, policyForm } from './qualityPolicyForm';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import './ScheduleTemplatesView.css';

export default function QualityPoliciesView({ onError }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [reload, setReload] = useState(0);
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    api('/quality-policies').then(result => {
      if (!active) return;
      setData(result);
      setForm(policyForm(result.metrics, result.versions.at(-1)));
      setError(''); setStale(false);
    }).catch(err => {
      if (!active) return;
      setError(err.message);
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [onError, reload]);

  let reason = '';
  let body;
  let unchanged = false;
  if (form) {
    try {
      body = policyBody(data.metrics, form, data.version);
      const current = policyBody(data.metrics, policyForm(data.metrics, data.versions.at(-1)), data.version);
      unchanged = JSON.stringify(body) === JSON.stringify(current);
    } catch (err) { reason = err.message; }
  }

  function update(group, key, value) {
    setForm(current => group === 'threshold' ? { ...current, threshold: value }
      : { ...current, [group]: { ...current[group], [key]: value } });
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    if (!body || reason || stale || saving.current || unchanged) return;
    saving.current = true; setBusy(true);
    try {
      if (!await askToConfirm('Save this policy for all academic terms? Certifications under earlier policy versions will expire. Assessment and decision history will stay available.', {
        title: 'Save quality policy', confirmLabel: 'Save policy'
      })) return;
      setError(''); setNotice('');
      const result = await api('/quality-policies', { method: 'POST', body });
      setData(current => ({ ...current, version: result.version, versions: result.versions }));
      setForm(policyForm(data.metrics, result.versions.at(-1)));
      setNotice(result.message);
    } catch (err) {
      setError(err.message);
      // A disconnected write may have committed; reload before saving again.
      setStale(true);
      if (err.status === 401) onError(err);
    } finally { saving.current = false; setBusy(false); }
  }

  return <section className="std-schedules" aria-label="Schedule quality policy" aria-busy={busy}>
    <header className="std-hero">
      <div className="std-hero-copy"><span className="std-hero-icon" aria-hidden="true"><Icon name="check" size={24} /></span><h2>Schedule Quality Policy</h2></div>
    </header>
    {error && <div className="alert error" role="alert"><p>{error}</p>
      <ActionButton type="button" className="secondary" disabled={busy} onClick={async () => {
        if (form && !unchanged && !await askToConfirm('Reload the current policy and discard unsaved changes?', { title: 'Reload quality policy', confirmLabel: 'Reload policy' })) return;
        setData(null); setForm(null); setError(''); setNotice(''); setReload(value => value + 1);
      }}>Reload policy</ActionButton>
    </div>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {!data && !error && <LoadingIndicator label="Loading schedule quality policy" />}
    {data && form && <>
      <div className="std-wizard-card">
        <div className="std-wizard-header"><h2>Scoring settings</h2>
          <span className="std-mode-pill">Current version {data.version}</span>
        </div>
        <div className="std-wizard-body"><form onSubmit={save}>
          <p>This policy applies automatically across academic terms. You can edit and save these settings at any time.</p>
          <p id="quality-applicability">Preference satisfaction applies when structured preferences are available. At least one other metric must have a positive weight so the policy also applies without preferences. A zero weight excludes a metric.</p>
          {data.metrics.map(metric => <div className="std-step-panel" key={metric.key}>
            <h3>{metric.label}</h3>
            <div className="std-details-grid">
              <label>{metric.label} weight
                <input type="number" min="0" step="any" required value={form.weights[metric.key]} disabled={busy || stale}
                  onChange={event => update('weights', metric.key, event.target.value)} />
              </label>
              <label>{metric.targetLabel}
                <input type="number" min={metric.min} max={metric.max} step={metric.integer ? '1' : 'any'}
                  required={Number(form.weights[metric.key]) > 0} value={form.targets[metric.key]} disabled={busy || stale}
                  onChange={event => update('targets', metric.key, event.target.value)} />
              </label>
            </div>
          </div>)}
          <div className="std-details-grid"><label>Certification threshold (0–100)
            <input type="number" min="0" max="100" step="any" required value={form.threshold} disabled={busy || stale}
              onChange={event => update('threshold', '', event.target.value)} />
          </label></div>
          {reason && <p id="quality-validation" role="status">{reason}</p>}
          <div className="std-assign-actions">
            <ActionButton type="submit" className="primary" disabled={busy || stale || Boolean(reason) || unchanged}
              aria-describedby={reason ? 'quality-validation' : 'quality-applicability'}
              title={stale ? 'Reload the policy before saving.' : reason || (unchanged ? 'Change a setting to save a new version.' : undefined)} loading={busy}>Save changes</ActionButton>
          </div>
        </form></div>
      </div>
      <div className="std-wizard-card">
        <div className="std-wizard-header"><h2>Policy history</h2></div>
        <div className="std-wizard-body">
          {[...data.versions].reverse().map(snapshot => <details key={snapshot.version}>
            <summary>Version {snapshot.version}{snapshot.publishedBy ? '' : ' (default)'}{snapshot.version === data.version ? ' (current)' : ''} — {new Date(snapshot.publishedAt).toLocaleString()}</summary>
            <p>Certification threshold: {snapshot.threshold}/100</p>
            <div className="table-container" role="region" tabIndex={0} aria-label={`Policy version ${snapshot.version} metrics`}>
            <table className="student-table"><thead><tr><th scope="col">Metric</th><th scope="col">Weight</th><th scope="col">Scoring target</th></tr></thead>
              <tbody>{data.metrics.map(metric => <tr key={metric.key}><td>{metric.label}</td><td>{snapshot.weights[metric.key]}</td>
                <td>{snapshot.targets[metric.key] === undefined ? 'Not configured (excluded)' : `${metric.targetLabel}: ${snapshot.targets[metric.key]}`}</td></tr>)}</tbody>
            </table></div>
          </details>)}
        </div>
      </div>
    </>}
  </section>;
}
