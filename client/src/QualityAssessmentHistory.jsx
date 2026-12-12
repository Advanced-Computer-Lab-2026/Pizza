import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { QualityMeter, QualityMetricIcon } from './QualityMetricVisuals';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './QualityAssessmentHistory.css';

const date = value => value ? new Date(value).toLocaleString() : 'Not recorded';
const revision = assessment => assessment.scheduleVersion
  ? `Saved schedule version ${assessment.scheduleVersion}` : `Saved template from ${date(assessment.sourceUpdatedAt)}`;
const label = assessment => `${date(assessment.createdAt)} · ${revision(assessment)} · Policy version ${assessment.policyVersion}`;
const score = value => value === null ? 'Excluded' : `${value}/100`;
const change = row => row.delta === null ? 'Unavailable (excluded in one or both assessments)'
  : `${row.delta > 0 ? '+' : ''}${row.delta} points · ${row.direction}`;
const changeIcons = { Improved: 'forward', Decreased: 'forward', Unchanged: 'swap' };
const concernGroups = [
  ['beforeOnly', 'Concerns recorded only before', 'clock'],
  ['afterOnly', 'Concerns recorded only after', 'inbox'],
  ['shared', 'Concerns recorded in both assessments', 'swap']
];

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

function AssessmentMeta({ assessment }) {
  return <>
    <time dateTime={assessment.createdAt}>{date(assessment.createdAt)}</time>
    <span>{revision(assessment)} · Policy version {assessment.policyVersion}</span>
  </>;
}

function ScoreChange({ row }) {
  const icon = changeIcons[row.direction];
  return <span className="quality-score-change" data-direction={row.direction}>
    {icon && <Icon name={icon} size={15} />}{change(row)}
  </span>;
}

function ComparisonScore({ value, side }) {
  return <div className="quality-comparison-score" data-side={side}>
    <strong>{score(value)}</strong>
    {Number.isFinite(value) && <div aria-hidden="true"><QualityMeter value={value} /></div>}
  </div>;
}

function AssessmentComparison({ comparison }) {
  const { before, after, overall, metrics, warnings, concerns } = comparison;
  return <section className="quality-comparison" aria-label="Assessment comparison">
    <header className="quality-comparison-overview">
      <div className="quality-comparison-title">
        <h3>Before and after comparison</h3>
        <ScoreChange row={overall} />
      </div>
      <div className="quality-comparison-totals">
        {[['Before', before, overall.beforeScore], ['After', after, overall.afterScore]].map(([side, assessment, value]) => (
          <article className="quality-comparison-total" key={side}>
            <h4>{side}</h4>
            <ComparisonScore value={value} side={side.toLowerCase()} />
            <AssessmentMeta assessment={assessment} />
          </article>
        ))}
      </div>
    </header>
    {warnings.map(warning => <p className="quality-comparison-warning" role="status" key={warning}>
      <Icon name="shield" size={17} />{warning}
    </p>)}
    <div className="quality-comparison-metrics">
      <h4>Score breakdown</h4>
      <p className="quality-comparison-scroll-hint"><Icon name="swap" size={15} />Scroll sideways to see all scores.</p>
      <div className="table-container quality-comparison-scroll" role="region" tabIndex={0} aria-label="Quality score comparison">
        <table className="quality-comparison-table">
          <thead><tr><th scope="col">Metric</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">Change</th></tr></thead>
          <tbody>
            {[{ ...overall, key: 'overall', label: 'Overall quality' }, ...metrics].map(metric => (
              <tr key={metric.key} data-metric={metric.key}>
                <th scope="row"><span className="quality-metric-heading"><QualityMetricIcon metric={metric.key} />{metric.label}</span></th>
                <td><ComparisonScore value={metric.beforeScore} side="before" /></td>
                <td><ComparisonScore value={metric.afterScore} side="after" /></td>
                <td><ScoreChange row={metric} />{metric.settingsChanged && <p>Weight, target or normalized weight differs.</p>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    <section className="quality-comparison-concerns" aria-label="Recorded concerns">
      <h4>Recorded concerns</h4>
      <div className="quality-concern-grid">
        {concernGroups.map(([key, title, icon]) => <article className="quality-concern" data-group={key} key={key}>
          <h5><Icon name={icon} size={16} />{title}</h5>
          {concerns[key].length ? <ul>{concerns[key].map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>None recorded.</p>}
        </article>)}
      </div>
    </section>
    <div className="quality-comparison-explanations">
      {[['Before', before], ['After', after]].map(([side, assessment]) => (
        <details className="quality-comparison-explanation" data-side={side.toLowerCase()} key={side}>
          <summary><Icon name="file" size={17} /><span>{side} assessment explanations and concerns</span><Icon name="chevron" size={15} /></summary>
          <div><AssessmentDetails assessment={assessment} regionLabel={`${side} assessment details`} /></div>
        </details>
      ))}
    </div>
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
  const hasSelection = Boolean(before && after);
  const sameAssessment = hasSelection && before._id === after._id;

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
    <summary>
      <span className="quality-history-emblem"><Icon name="clock" size={21} /></span>
      <span>Assessment history and comparison</span>
      <Icon name="chevron" size={17} className="quality-history-chevron" />
    </summary>
    <div className="quality-history-body">
      <div className="quality-history-toolbar">
        <div>
          <h3>Recorded assessments</h3>
          <p>Inspect past scores or choose two assessments to compare.</p>
        </div>
        <ActionButton type="button" className="secondary" disabled={loading} onClick={() => { setPage(1); setReload(value => value + 1); }}>Refresh assessment history</ActionButton>
      </div>
      {loading && <LoadingIndicator label="Loading assessment history" />}
      {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
      {rows?.length === 0 && <p className="quality-history-empty"><Icon name="inbox" size={22} />No quality assessments have been recorded for this schedule.</p>}
      {rows?.length > 0 && <section aria-label="Recorded assessment history">
        <ul className="quality-history-list" role="list">
          {rows.map(row => <li className="quality-history-record" key={row._id}>
            <div className="quality-history-record-meta">
              <span className="quality-history-record-icon"><Icon name="calendar" size={19} /></span>
              <div>
                <time dateTime={row.createdAt}>{date(row.createdAt)}</time>
                <span>{revision(row)}</span>
                <div className="quality-history-tags">
                  <span>Policy version {row.policyVersion}</span>
                  {row.scheduleRevision && <code title={`Schedule revision ${row.scheduleRevision}`}>{row.scheduleRevision.slice(0, 12)}</code>}
                </div>
              </div>
            </div>
            <div className="quality-history-record-score"><strong>{score(row.overallScore)}</strong><span>Overall score</span></div>
            <div className="quality-history-actions">
              <ActionButton type="button" className="secondary" icon="eye" onClick={() => setSelected(row)} aria-label={`Inspect assessment ${label(row)}`}>Inspect</ActionButton>
              <ActionButton type="button" className="secondary" data-side="before" aria-pressed={before?._id === row._id} disabled={comparing} onClick={() => choose('before', row)} aria-label={`Use as before: ${label(row)}`}>Use as before</ActionButton>
              <ActionButton type="button" className="secondary" data-side="after" aria-pressed={after?._id === row._id} disabled={comparing} onClick={() => choose('after', row)} aria-label={`Use as after: ${label(row)}`}>Use as after</ActionButton>
            </div>
          </li>)}
        </ul>
      </section>}
      {result?.data && !loading && (page > 1 || result.data.hasMore) && <div className="quality-history-pagination">
        <ActionButton type="button" className="secondary" icon="arrow" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous assessments</ActionButton>
        <span>Page {page}</span>
        <ActionButton type="button" className="secondary" disabled={!result.data.hasMore} onClick={() => setPage(value => value + 1)}>Next assessments<Icon name="forward" size={16} /></ActionButton>
      </div>}
      {selected && <section className="quality-history-inspection" aria-label="Historical assessment inspection">
        <div className="quality-history-toolbar">
          <h3>Recorded assessment</h3>
          <ActionButton type="button" className="secondary" icon="close" onClick={() => setSelected(null)}>Close details</ActionButton>
        </div>
        {detailLoading && <LoadingIndicator label="Loading assessment details" />}
        {!detailLoading && detail?.error && <div className="alert error" role="alert"><p>{detail.error}</p>
          <ActionButton type="button" className="secondary" onClick={() => setDetailReload(value => value + 1)}>Retry assessment details</ActionButton></div>}
        {!detailLoading && detail?.data && <AssessmentDetails assessment={detail.data} regionLabel="Historical assessment details" />}
      </section>}
      {(result?.data?.assessments.length > 0 || before || after) && <section className="quality-compare-picker" aria-label="Choose assessments to compare">
        <h3><Icon name="swap" size={20} />Compare recorded assessments</h3>
        <div className="quality-picker-slots">
          {[['Before', before], ['After', after]].map(([side, assessment]) => <div className="quality-picker-slot"
            data-side={side.toLowerCase()} data-filled={Boolean(assessment)} key={side}>
            <h4><Icon name={assessment ? 'check' : 'plus'} size={16} />{side}</h4>
            {assessment ? <AssessmentMeta key={assessment._id} assessment={assessment} /> : <p>Choose an assessment from the history.</p>}
          </div>)}
        </div>
        <div className="quality-compare-footer">
          {sameAssessment && <p role="status">Choose two different assessments.</p>}
          <ActionButton type="button" className="primary" icon="swap" loading={comparing} disabled={comparing || !hasSelection || sameAssessment} onClick={compare}>Compare assessments</ActionButton>
        </div>
        {comparisonError && <p className="alert error" role="alert">{comparisonError}</p>}
      </section>}
      {comparison && <AssessmentComparison comparison={comparison} />}
    </div>
  </details>;
}
