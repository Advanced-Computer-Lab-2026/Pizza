import { useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';

export default function ScheduleQualityAssessment({ path, body, blockedReason, disabled, onError, className = '' }) {
  const [assessment, setAssessment] = useState(null);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState([]);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function generate() {
    if (disabled || blockedReason || pending.current) return;
    pending.current = true; setBusy(true); setError(''); setIssues([]);
    try {
      const result = await api(path, { method: 'POST', body });
      setAssessment(result.assessment);
    } catch (err) {
      setAssessment(null); setError(err.message);
      // Completion failures carry existing validator issues in the API response.
      setIssues(err.errors || []);
      if (err.status === 401) onError?.(err);
    } finally { pending.current = false; setBusy(false); }
  }

  return <details className={className} aria-label="Schedule quality assessment">
    <summary>Schedule quality assessment</summary>
    <p>Assess the completed, saved timetable using the published quality policy for its academic term.</p>
    {blockedReason && <p role="status">{blockedReason}</p>}
    <ActionButton type="button" className="secondary" disabled={disabled || Boolean(blockedReason) || busy}
      loading={busy} title={blockedReason || undefined} onClick={generate}>Generate quality assessment</ActionButton>
    {error && <div className="alert error" role="alert"><p>{error}</p>{issues.length > 0 && <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}</div>}
    {assessment && !blockedReason && <div role="region" aria-label="Generated quality assessment">
      <h3>Overall quality score: {assessment.overallScore}/100</h3>
      <p>{assessment.scheduleVersion ? `Saved schedule version ${assessment.scheduleVersion}` : `Saved template from ${new Date(assessment.sourceUpdatedAt).toLocaleString()}`} · Policy version {assessment.policyVersion}</p>
      <p>Recorded {new Date(assessment.createdAt).toLocaleString()}. Scores describe this saved revision.</p>
      <div className="table-container" role="region" tabIndex={0} aria-label="Quality metric scores">
        <table className="student-table"><thead><tr><th scope="col">Metric</th><th scope="col">Score</th><th scope="col">Weight</th><th scope="col">Explanation</th></tr></thead>
          <tbody>{assessment.metrics.map(metric => <tr key={metric.key}><td>{metric.label}</td>
            <td>{metric.score === null ? 'Excluded' : `${metric.score}/100`}</td><td>{metric.weight} ({(metric.normalizedWeight * 100).toFixed(2)}%)</td><td>{metric.explanation}</td></tr>)}</tbody>
        </table>
      </div>
      <h4>Identified issues</h4>
      {assessment.issues.length ? <ul>{assessment.issues.map(issue => <li key={issue}>{issue}</li>)}</ul> : <p>No quality issues were identified for the weighted metrics.</p>}
    </div>}
  </details>;
}
