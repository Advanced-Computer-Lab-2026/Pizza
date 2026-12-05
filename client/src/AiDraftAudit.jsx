import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './AdvisingDraftSchedule.css';
import './AiDraftOptimizer.css';

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
const formatTime = seconds => `${Math.round(seconds / 6) / 10} min`;

export default function AiDraftAudit() {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api(`/schedules/ai-draft-audit?page=${page}`).then(data => {
      if (active) setResult(data);
    }).catch(err => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [page, revision]);

  function showPage(next) {
    setError('');
    setResult(null);
    if (next === page) setRevision(value => value + 1);
    else setPage(next);
  }

  return <section className="ads-card" aria-labelledby="ai-draft-audit-title">
    <header className="ads-card-head">
      <div><h3 id="ai-draft-audit-title">AI draft audit trail</h3>
        <p className="ads-card-sub">AI drafts saved by staff and their edit history.</p></div>
      <ActionButton type="button" className="secondary" onClick={() => showPage(page)}>Refresh</ActionButton>
    </header>
    {error && <p className="alert error" role="alert">{error}</p>}
    {!result && !error && <LoadingIndicator label="Loading AI draft audit" />}
    {result && <>
      <dl className="ai-draft-audit-metrics">
        <div><dt>AI-assisted drafts</dt><dd>{result.metrics.drafts}</dd></div>
        <div><dt>Applications</dt><dd>{result.metrics.applications}</dd></div>
        <div><dt>Unchanged</dt><dd>{result.metrics.applications - result.metrics.modified}</dd></div>
        <div><dt>Modified</dt><dd>{result.metrics.modified}</dd></div>
        <div><dt>Estimated time saved</dt><dd>{formatTime(result.metrics.estimatedSecondsSaved)}</dd></div>
      </dl>
      <p className="ads-card-sub">The estimate compares elapsed time from generation to apply with the configured manual baseline for each application.</p>
      {result.entries.length ? <div className="ai-draft-scroll" tabIndex={0} role="region" aria-label="AI draft applications">
        <table className="ai-draft-table">
          <thead><tr>{['Student', 'Draft', 'Applied by', 'Adoption', 'Estimated savings'].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{result.entries.map(entry => <tr key={entry._id}>
            <th scope="row">{entry.studentId}</th>
            <td>{entry.termCode} · Version {entry.version}<br />Option {entry.optionRank} · {entry.model}</td>
            <td>{entry.actorName || entry.actorRole}<br />{date.format(new Date(entry.appliedAt))}</td>
            <td>{entry.modifiedOnApply ? 'Edited before saving' : entry.modifiedAt
              ? <>Modified later<br />{date.format(new Date(entry.modifiedAt))}</> : 'Applied unchanged'}</td>
            <td>{formatTime(entry.estimatedSecondsSaved)}<br /><small>{formatTime(entry.elapsedSeconds)} elapsed · {formatTime(entry.baselineSeconds)} baseline</small></td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="empty">No AI draft applications to show.</p>}
      {result.metrics.applications > result.pageSize && <nav className="ai-draft-actions" aria-label="AI audit pages">
        <ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => showPage(page - 1)}>Previous</ActionButton>
        <ActionButton type="button" className="secondary" disabled={page * result.pageSize >= result.metrics.applications} onClick={() => showPage(page + 1)}>Next</ActionButton>
      </nav>}
    </>}
  </section>;
}
