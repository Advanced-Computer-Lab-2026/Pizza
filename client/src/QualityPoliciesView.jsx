import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { policyBody, policyForm } from './qualityPolicyForm';
import { QualityMeter, QualityMetricIcon } from './QualityMetricVisuals';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import './ScheduleTemplatesView.css';

const metricDescriptions = {
  preferenceSatisfaction: 'How much of the student’s scheduling preference list is met.',
  idleGaps: 'Total time between classes across the week.',
  dailyWorkloadBalance: 'How evenly teaching time is spread across class days.',
  campusDays: 'How many days the student needs to come to campus.',
  compactness: 'The share of time from first to last class spent in class.'
};

const percentage = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, style: 'percent' });

function WeightDistribution({ metrics, weights }) {
  const values = metrics.map(metric => Number(weights[metric.key]));
  const total = values.reduce((sum, value) => sum + value, 0);
  const ready = total > 0 && Number.isFinite(total) &&
    metrics.every((metric, index) => weights[metric.key] !== '' && values[index] >= 0);
  const shares = ready ? values.map(value => value / total) : null;

  return <section className="quality-policy-panel" aria-label="Weight distribution">
    <h3>Weight distribution</h3>
    <p>Relative influence when all metrics apply.</p>
    {shares ? <>
      <div className="quality-weight-bar" aria-hidden="true">
        {metrics.map((metric, index) => shares[index] > 0 &&
          <span key={metric.key} data-metric={metric.key} style={{ width: `${shares[index] * 100}%` }} />)}
      </div>
      <ul className="quality-weight-list" role="list">
        {metrics.map((metric, index) => <li key={metric.key} data-metric={metric.key}>
          <span className="quality-weight-dot" aria-hidden="true" /><span>{metric.label}</span>
          <strong>{percentage.format(shares[index])}</strong>
        </li>)}
      </ul>
    </> : <p className="quality-hint">Enter valid weights to preview their distribution.</p>}
  </section>;
}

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
  const threshold = Number(form?.threshold);
  const showThreshold = form?.threshold !== '' && Number.isFinite(threshold) && threshold >= 0 && threshold <= 100;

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

  return <section className="std-schedules quality-policy" aria-label="Schedule quality policy" aria-busy={busy}>
    <header className="std-hero quality-policy-hero">
      <div className="std-hero-copy"><span className="std-hero-icon" aria-hidden="true"><Icon name="shield" size={25} /></span>
        <div><h2>Schedule Quality Policy</h2><p>Shared across all academic terms</p></div>
      </div>
      {data && <span className="quality-policy-version">Current version {data.version}</span>}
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
      <form className="quality-policy-layout" onSubmit={save}>
        <section className="quality-policy-metrics" aria-label="Scoring metrics">
          <div className="quality-policy-intro">
            <h3>Scoring metrics</h3>
            <p id="quality-applicability">Higher weights give a metric more influence. Use zero to exclude it. Preference satisfaction applies only when structured preferences are available, so keep at least one other weight above zero.</p>
          </div>
          {data.metrics.map(metric => <div className="quality-policy-metric" data-metric={metric.key} key={metric.key}>
            <div className="quality-metric-heading">
              <QualityMetricIcon metric={metric.key} />
              <div><h4>{metric.label}</h4><p>{metricDescriptions[metric.key]}</p></div>
            </div>
            <div className="quality-policy-fields">
              <label><span aria-hidden="true">Weight</span>
                <input type="number" min="0" step="any" required value={form.weights[metric.key]} disabled={busy || stale}
                  aria-label={`${metric.label} weight`}
                  onChange={event => update('weights', metric.key, event.target.value)} />
              </label>
              <label><span>{metric.targetLabel}</span>
                <input type="number" min={metric.min} max={metric.max} step={metric.integer ? '1' : 'any'}
                  required={Number(form.weights[metric.key]) > 0} value={form.targets[metric.key]} disabled={busy || stale}
                  onChange={event => update('targets', metric.key, event.target.value)} />
              </label>
            </div>
          </div>)}
        </section>
        <aside className="quality-policy-sidebar" aria-label="Scoring policy preview">
          <WeightDistribution metrics={data.metrics} weights={form.weights} />
          <section className="quality-policy-panel quality-threshold">
            <h3>Certification threshold</h3>
            <p>Minimum overall score for certification.</p>
            <label className="quality-threshold-field">
              <input type="number" min="0" max="100" step="any" required aria-label="Certification threshold (0–100)"
                value={form.threshold} disabled={busy || stale} onChange={event => update('threshold', '', event.target.value)} />
              <span aria-hidden="true">/ 100</span>
            </label>
            {showThreshold && <QualityMeter value={threshold} label="Minimum certification score" />}
          </section>
          <div className="quality-policy-save">
            {reason && <p id="quality-validation" role="status">{reason}</p>}
            <ActionButton type="submit" className="primary" disabled={busy || stale || Boolean(reason) || unchanged}
              aria-describedby={reason ? 'quality-validation' : 'quality-applicability'}
              title={stale ? 'Reload the policy before saving.' : reason || (unchanged ? 'Change a setting to save a new version.' : undefined)} loading={busy}>Save changes</ActionButton>
          </div>
        </aside>
      </form>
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
