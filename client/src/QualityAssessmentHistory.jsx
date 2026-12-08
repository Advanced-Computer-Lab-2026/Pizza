import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { QualityMeter, QualityMetricIcon } from './QualityMetricVisuals';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';

const date = value => value ? new Date(value).toLocaleString() : 'Not recorded';
const revision = assessment => assessment.scheduleVersion
  ? `Saved schedule version ${assessment.scheduleVersion}` : `Saved template from ${date(assessment.sourceUpdatedAt)}`;
const label = assessment => `${date(assessment.createdAt)} · ${revision(assessment)} · Policy version ${assessment.policyVersion}`;
const score = value => value === null ? 'Excluded' : `${value}/100`;
const change = row => row.delta === null ? 'Unavailable (excluded in one or both assessments)'
  : `${row.delta > 0 ? '+' : ''}${row.delta} points · ${row.direction}`;

export function AssessmentDetails({ assessment, regionLabel = 'Assessment details' }) {
  const issues = assessment.issues;
  return <div className="quality-report" role="region" aria-label={regionLabel}>
    <header className="quality-report-overview">
      <div>
        <h3 aria-label={`Overall quality score: ${assessment.overallScore}/100`}>Overall quality score</h3>
        <p className="quality-overall-score" aria-hidden="true"><strong>{assessment.overallScore}</strong><span>/ 100</span></p>
      </div>
      <div className="quality-report-scale">
        <QualityMeter value={assessment.overallScore} label="Overall quality score" />
        <div className="quality-scale-labels" aria-hidden="true"><span>0</span><span>50</span><span>100</span></div>
      </div>
    </header>
    <div className="quality-report-meta">
      <span><Icon name="calendar" size={15} />{revision(assessment)}</span>
      <span><Icon name="shield" size={15} />Policy version {assessment.policyVersion}</span>
      <span><Icon name="clock" size={15} />Recorded {date(assessment.createdAt)}</span>
      {assessment.scheduleRevision && <span>Revision <code title={assessment.scheduleRevision}>{assessment.scheduleRevision.slice(0, 12)}</code></span>}
    </div>
    <section role="region" aria-label="Quality metric scores">
      <h4 className="quality-section-title">Metric breakdown</h4>
      <div className="quality-score-grid">
        {assessment.metrics.map(metric => <article className="quality-score-card" data-metric={metric.key}
          data-excluded={!Number.isFinite(metric.score) || undefined} key={metric.key}>
          <div className="quality-metric-heading"><QualityMetricIcon metric={metric.key} /><h5>{metric.label}</h5></div>
          {Number.isFinite(metric.score) ? <>
            <div className="quality-card-score"><strong>{metric.score}</strong><span>/ 100</span></div>
            <QualityMeter value={metric.score} label={`${metric.label} score`} />
          </> : <p className="quality-excluded">Excluded</p>}
          <p className="quality-score-weight">Weight {metric.weight} · {(metric.normalizedWeight * 100).toFixed(2)}% of score</p>
          <p className="quality-score-explanation">{metric.explanation}</p>
        </article>)}
      </div>
    </section>
    <section className="quality-issues" data-clear={issues.length === 0}>
      <h4><Icon name={issues.length ? 'inbox' : 'check'} size={18} />Identified issues{issues.length > 0 && <span>{issues.length}</span>}</h4>
      {issues.length ? <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>No quality issues were identified for the weighted metrics.</p>}
    </section>
  </div>;
}

function AssessmentComparison({ comparison }) {
  return <section className="quality-comparison" aria-label="Assessment comparison">
    <h3>Before and after comparison</h3>
    <p>Before: {label(comparison.before)}</p>
    <p>After: {label(comparison.after)}</p>
    {comparison.warnings.map(warning => <p className="alert" role="status" key={warning}>{warning}</p>)}
    <div className="table-container" role="region" tabIndex={0} aria-label="Quality score comparison">
      <table className="student-table"><thead><tr><th scope="col">Metric</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
        <tbody><tr><th scope="row">Overall quality</th><td>{score(comparison.overall.beforeScore)}</td><td>{score(comparison.overall.afterScore)}</td><td>{change(comparison.overall)}</td></tr>
          {comparison.metrics.map(metric => <tr key={metric.key}><td>{metric.label}</td><td>{score(metric.beforeScore)}</td><td>{score(metric.afterScore)}</td>
            <td>{change(metric)}{metric.settingsChanged && <p>Weight, target or normalized weight differs.</p>}</td></tr>)}
        </tbody>
      </table>
    </div>
    <details><summary>Before assessment explanations and concerns</summary><AssessmentDetails assessment={comparison.before} regionLabel="Before assessment details" /></details>
    <details><summary>After assessment explanations and concerns</summary><AssessmentDetails assessment={comparison.after} regionLabel="After assessment details" /></details>
    {[
      ['beforeOnly', 'Concerns recorded only before'], ['afterOnly', 'Concerns recorded only after'], ['shared', 'Concerns recorded in both assessments']
    ].map(([key, title]) => <div key={key}><h4>{title}</h4>{comparison.concerns[key].length
      ? <ul>{comparison.concerns[key].map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>None recorded.</p>}</div>)}
  </section>;
}

export default function QualityAssessmentHistory({ path, onError, refreshKey }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailReload, setDetailReload] = useState(0);
  const [before, setBefore] = useState(null);
  const [after, setAfter] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [comparisonError, setComparisonError] = useState('');
  const [comparing, setComparing] = useState(false);
  const compareAttempt = useRef(0);
  const listKey = `${path}:${page}:${reload}:${refreshKey}`;
  const detailKey = selected ? `${path}:${selected._id}:${detailReload}` : '';

  useEffect(() => {
    if (!open) return;
    let active = true;
    api(path + '?page=' + page).then(data => {
      if (active) setResult({ key: listKey, data });
    }).catch(error => {
      if (!active) return;
      setResult({ key: listKey, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [open, path, page, listKey, onError]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    api(path + '/assessments/' + encodeURIComponent(selected._id)).then(data => {
      if (active) setDetail({ key: detailKey, data: data.assessment });
    }).catch(error => {
      if (!active) return;
      setDetail({ key: detailKey, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [selected, path, detailKey, onError]);

  const loading = open && result?.key !== listKey;
  const rows = !loading ? result?.data?.assessments : null;
  const detailLoading = selected && detail?.key !== detailKey;

  function choose(side, row) {
    compareAttempt.current += 1;
    setComparing(false); setComparison(null); setComparisonError('');
    if (side === 'before') setBefore(row); else setAfter(row);
  }

  async function compare() {
    if (!before || !after || before._id === after._id || comparing) return;
    const attempt = ++compareAttempt.current;
    setComparing(true); setComparison(null); setComparisonError('');
    try {
      const result = await api(`${path}/compare?before=${encodeURIComponent(before._id)}&after=${encodeURIComponent(after._id)}`);
      if (attempt === compareAttempt.current) setComparison(result.comparison);
    } catch (error) {
      if (attempt !== compareAttempt.current) return;
      setComparisonError(error.message);
      if (error.status === 401) onError?.(error);
    } finally { if (attempt === compareAttempt.current) setComparing(false); }
  }

  return <details className="quality-history" aria-label="Assessment history and comparison" onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary><Icon name="clock" size={17} />Assessment history and comparison<Icon name="chevron" size={15} /></summary>
    <p>Inspect recorded results or select assessments before and after saved edits. Historical scores keep their recorded schedule revision and policy version.</p>
    <ActionButton type="button" className="secondary" disabled={loading} onClick={() => { setPage(1); setReload(value => value + 1); }}>Refresh assessment history</ActionButton>
    {loading && <LoadingIndicator label="Loading assessment history" />}
    {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {rows?.length === 0 && <p>No quality assessments have been recorded for this schedule.</p>}
    {rows && rows.length > 0 && <div className="table-container" role="region" tabIndex={0} aria-label="Recorded assessment history">
      <table className="student-table"><thead><tr><th scope="col">Recorded</th><th scope="col">Schedule revision</th><th scope="col">Policy version</th><th scope="col">Overall score</th><th scope="col">Actions</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row._id}><td>{date(row.createdAt)}</td><td>{revision(row)}<p><code title={row.scheduleRevision}>{row.scheduleRevision.slice(0, 12)}</code></p></td>
          <td>{row.policyVersion}</td><td>{row.overallScore}/100</td><td>
            <ActionButton type="button" className="secondary" onClick={() => setSelected(row)} aria-label={`Inspect assessment ${label(row)}`}>Inspect</ActionButton>
            <ActionButton type="button" className="secondary" disabled={comparing} onClick={() => choose('before', row)} aria-label={`Use as before: ${label(row)}`}>Use as before</ActionButton>
            <ActionButton type="button" className="secondary" disabled={comparing} onClick={() => choose('after', row)} aria-label={`Use as after: ${label(row)}`}>Use as after</ActionButton>
          </td></tr>)}</tbody>
      </table>
    </div>}
    {result?.data && !loading && <div>
      <ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous assessments</ActionButton>
      <span>Page {page}</span>
      <ActionButton type="button" className="secondary" disabled={!result.data.hasMore} onClick={() => setPage(value => value + 1)}>Next assessments</ActionButton>
    </div>}
    {selected && <section aria-label="Historical assessment inspection"><h3>Recorded assessment</h3>
      {detailLoading && <LoadingIndicator label="Loading assessment details" />}
      {!detailLoading && detail?.error && <div className="alert error" role="alert"><p>{detail.error}</p>
        <ActionButton type="button" className="secondary" onClick={() => setDetailReload(value => value + 1)}>Retry assessment details</ActionButton></div>}
      {!detailLoading && detail?.data && <AssessmentDetails assessment={detail.data} regionLabel="Historical assessment details" />}
    </section>}
    <p>Before: {before ? label(before) : 'Choose an assessment.'}</p>
    <p>After: {after ? label(after) : 'Choose an assessment.'}</p>
    <ActionButton type="button" className="secondary" loading={comparing} disabled={comparing || !before || !after || before._id === after._id} onClick={compare}>Compare assessments</ActionButton>
    {before && after && before._id === after._id && <p role="status">Choose two different assessments.</p>}
    {comparisonError && <p className="alert error" role="alert">{comparisonError}</p>}
    {comparison && <AssessmentComparison comparison={comparison} />}
  </details>;
}
