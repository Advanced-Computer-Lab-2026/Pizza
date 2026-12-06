import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { policyBody, policyForm } from './qualityPolicyForm';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import './ScheduleTemplatesView.css';

function TermPolicy({ termId, termLabel, onError, onBusy }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [reload, setReload] = useState(0);
  const publishing = useRef(false);

  useEffect(() => {
    let active = true;
    api('/quality-policies/' + encodeURIComponent(termId)).then(result => {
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
  }, [termId, onError, reload]);

  let reason = '';
  if (form) {
    try { policyBody(data.metrics, form, data.version); } catch (err) { reason = err.message; }
  }
  const unchanged = data?.version > 0 && form && JSON.stringify(form) === JSON.stringify(policyForm(data.metrics, data.versions.at(-1)));

  function update(group, key, value) {
    setForm(current => group === 'threshold' ? { ...current, threshold: value }
      : { ...current, [group]: { ...current[group], [key]: value } });
    setNotice('');
  }

  async function publish(event) {
    event.preventDefault();
    if (!form || reason || stale || publishing.current || unchanged) return;
    publishing.current = true; setBusy(true); onBusy(true);
    try {
      const body = policyBody(data.metrics, form, data.version);
      if (!await askToConfirm(`Publish schedule quality policy version ${data.version + 1} for ${termLabel}? Earlier published versions will be retained.`, {
        title: 'Publish quality policy', confirmLabel: 'Publish policy'
      })) return;
      setError(''); setNotice('');
      const result = await api('/quality-policies/' + encodeURIComponent(termId) + '/publish', { method: 'POST', body });
      setData(current => ({ ...current, version: result.version, versions: result.versions }));
      setForm(policyForm(data.metrics, result.versions.at(-1)));
      setNotice(result.message);
    } catch (err) {
      setError(err.message);
      // A disconnected write may have committed; reload before attempting another publication.
      setStale(true);
      if (err.status === 401) onError(err);
    } finally { publishing.current = false; setBusy(false); onBusy(false); }
  }

  return <>
    {error && <div className="alert error" role="alert"><p>{error}</p>
      <ActionButton type="button" className="secondary" disabled={busy} onClick={async () => {
        if (form && !unchanged && !await askToConfirm('Reload the published policy and discard unpublished changes?', { title: 'Reload quality policy', confirmLabel: 'Reload policy' })) return;
        setData(null); setForm(null); setError(''); setNotice(''); setReload(value => value + 1);
      }}>Reload term policy</ActionButton>
    </div>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {!data && !error && <LoadingIndicator label="Loading schedule quality policy" />}
    {data && form && <>
      <div className="std-wizard-card">
        <div className="std-wizard-header"><h2>Configure schedule quality policy</h2>
          <span className="std-mode-pill">{data.version ? `Published version ${data.version}` : 'No published policy'}</span>
        </div>
        <div className="std-wizard-body"><form onSubmit={publish}>
          <p>Publishing creates version {data.version + 1} for {termLabel}. Published versions remain available below.</p>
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
              title={stale ? 'Reload the term policy before publishing.' : reason || (unchanged ? 'Change the policy before publishing a new version.' : undefined)} loading={busy}>Publish policy</ActionButton>
          </div>
        </form></div>
      </div>
      <div className="std-wizard-card">
        <div className="std-wizard-header"><h2>Published policy versions</h2></div>
        <div className="std-wizard-body">
          {!data.versions.length && <p>No policy has been published for this term.</p>}
          {[...data.versions].reverse().map(snapshot => <details key={snapshot.version}>
            <summary>Version {snapshot.version}{snapshot.version === data.version ? ' (current)' : ''} — {new Date(snapshot.publishedAt).toLocaleString()}</summary>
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
  </>;
}

export default function QualityPoliciesView({ onError }) {
  const [terms, setTerms] = useState(null);
  const [termId, setTermId] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api('/schedule-templates/terms').then(result => { if (active) { setTerms(result.terms); setError(''); } }).catch(err => {
      if (!active) return;
      setError(err.message);
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [onError, reload]);
  const term = terms?.find(item => item._id === termId);
  const termLabel = term ? `${term.year} ${term.season} (${term.termCode})` : '';
  return <section className="std-schedules" aria-label="Schedule quality policies" aria-busy={busy}>
    <header className="std-hero">
      <div className="std-hero-copy"><span className="std-hero-icon" aria-hidden="true"><Icon name="check" size={24} /></span><h2>Schedule Quality Policy</h2></div>
      <div className="std-hero-term"><label>Academic year and term
        <select value={termId} disabled={busy || !terms} onChange={event => setTermId(event.target.value)}>
          <option value="">Select an academic term</option>
          {terms?.map(item => <option key={item._id} value={item._id}>{item.year} {item.season} ({item.termCode})</option>)}
        </select>
      </label></div>
    </header>
    {error && <div className="alert error" role="alert"><p>{error}</p><ActionButton type="button" className="secondary" onClick={() => { setError(''); setReload(value => value + 1); }}>Retry loading terms</ActionButton></div>}
    {!terms && !error && <LoadingIndicator label="Loading academic terms" />}
    {terms?.length === 0 && <p>No academic terms are available.</p>}
    {!termId && Boolean(terms?.length) && <div className="std-empty"><h2>Choose an academic term</h2><p>Select a term above to configure and publish its schedule quality policy.</p></div>}
    {term && <TermPolicy key={termId} termId={termId} termLabel={termLabel} onError={onError} onBusy={setBusy} />}
  </section>;
}
