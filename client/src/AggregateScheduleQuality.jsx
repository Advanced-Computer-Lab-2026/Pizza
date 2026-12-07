import { useEffect, useState } from 'react';
import { api } from './api';
import { AssessmentDetails } from './QualityAssessmentHistory';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';

const advisorName = advisor => advisor?.kind === 'NotApplicable' ? 'Not applicable (template)'
  : advisor?.kind === 'Unassigned' ? 'Unassigned' : advisor?.fullName || 'Advisor name unavailable';
const score = value => value === null ? 'Not assessed' : `${value}/100`;

function TermResults({ termId, onError }) {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [groupBy, setGroupBy] = useState('majorAdvisor');
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const key = `${termId}:${page}:${reload}`;
  useEffect(() => {
    let active = true;
    api(`/quality-results?term=${encodeURIComponent(termId)}&page=${page}`).then(data => {
      if (active) setResult({ key, data });
    }).catch(error => {
      if (!active) return;
      setResult({ key, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [termId, page, key, onError]);
  useEffect(() => {
    if (!selected || selected.key !== key) return;
    let active = true;
    api(selected.path).then(data => { if (active) setDetail({ key: selected.path, data: data.assessment }); }).catch(error => {
      if (!active) return;
      setDetail({ key: selected.path, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [selected, key, onError]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  const selectedCurrent = selected?.key === key ? selected : null;
  const selectedDetail = selectedCurrent && detail?.key === selectedCurrent.path ? detail : null;

  return <section aria-label="Aggregate quality results">
    <ActionButton type="button" className="secondary" disabled={!current} onClick={() => { setSelected(null); setDetail(null); setPage(1); setReload(value => value + 1); }}>Refresh quality results</ActionButton>
    {!current && <LoadingIndicator label="Loading aggregate schedule quality" />}
    {current?.error && <p className="alert error" role="alert">{current.error}</p>}
    {data && <>
      <p>{data.term.termCode} · Published policy version {data.policy.version} · Low-scoring threshold: {data.policy.threshold}/100</p>
      <p>Each advising schedule and normal-student template is counted once. Missing, outdated or unverifiable assessments are excluded from averages. Template Advisors are not applicable.</p>
      <p>Results read {new Date(data.generatedAt).toLocaleString()}.</p>
      <div className="admin-kpi-grid" role="list" aria-label="Quality result totals">
        {[
          ['Assessed schedules and templates', data.summary.assessedCount, 'schwarz'],
          ['Without a current assessment', data.summary.unassessedCount, 'gold'],
          ['Low-scoring schedules and templates', data.summary.lowCount, 'rot'],
          ['Average quality score', score(data.summary.averageScore), 'schwarz']
        ].map(([label, value, tone]) => <div className={`admin-kpi-card admin-kpi-card--${tone}`} role="listitem" key={label}><div><strong>{value}</strong><span>{label}</span></div></div>)}
      </div>
      {data.summary.excludedSourceCount > 0 && <p role="status">{data.summary.excludedSourceCount} schedules have no valid advising student profile and are excluded.</p>}
      <label>Group quality results by
        <select value={groupBy} onChange={event => setGroupBy(event.target.value)}>
          <option value="majorAdvisor">Major and Advisor</option><option value="major">Major</option><option value="advisor">Advisor</option>
        </select>
      </label>
      {data.groups[groupBy].length ? <div className="table-container" role="region" tabIndex={0} aria-label="Grouped quality results">
        <table className="student-table"><thead><tr>
          {groupBy !== 'advisor' && <th scope="col">Major</th>}{groupBy !== 'major' && <th scope="col">Advisor</th>}
          <th scope="col">Sources</th><th scope="col">Current assessments</th><th scope="col">Without current assessment</th><th scope="col">Average score</th><th scope="col">Low scoring</th>
        </tr></thead><tbody>{data.groups[groupBy].map(group => <tr key={group.key}>
          {groupBy !== 'advisor' && <td>{group.major || 'Unknown major'}</td>}{groupBy !== 'major' && <td>{advisorName(group.advisor)}</td>}
          <td>{group.sourceCount}</td><td>{group.assessedCount}</td><td>{group.unassessedCount}</td><td>{score(group.averageScore)}</td><td>{group.lowCount}</td>
        </tr>)}</tbody></table>
      </div> : <p>No advising schedules or normal-student templates exist for this term.</p>}
      <h3>Low-scoring schedules</h3>
      {data.lowScoring.length > 0 ? <div className="table-container" role="region" tabIndex={0} aria-label="Low-scoring schedule results">
        <table className="student-table"><thead><tr><th scope="col">Schedule</th><th scope="col">Major</th><th scope="col">Advisor</th><th scope="col">Score</th><th scope="col">Recorded assessment</th><th scope="col">Details</th></tr></thead>
          <tbody>{data.lowScoring.map(row => <tr key={`${row.sourceType}:${row.sourceId}`}>
            <td>{row.sourceType === 'AdvisingDraft' ? `Advising student ${row.studentId || row.sourceId}` : `Normal template · Semester ${row.semester} · Group ${row.groupNumber}`}
              <p>{row.currentVersion ? `Current schedule version ${row.currentVersion}` : `Template updated ${new Date(row.currentUpdatedAt).toLocaleString()}`}</p></td>
            <td>{row.major || 'Unknown major'}</td><td>{advisorName(row.advisor)}</td><td>{row.assessment.score}/100</td>
            <td>Policy version {row.assessment.policyVersion}<p>{row.assessment.scheduleVersion ? `Assessed schedule version ${row.assessment.scheduleVersion}` : `Assessed template from ${new Date(row.assessment.sourceUpdatedAt).toLocaleString()}`}</p>
              <code title={row.assessment.scheduleRevision}>{row.assessment.scheduleRevision.slice(0, 12)}</code></td>
            <td><ActionButton type="button" className="secondary" onClick={() => setSelected({ key,
              path: `/quality-assessments/${row.sourceType === 'AdvisingDraft' ? 'advising' : 'templates'}/${encodeURIComponent(row.sourceId)}/assessments/${encodeURIComponent(row.assessment.id)}` })}>Inspect assessment</ActionButton></td>
          </tr>)}</tbody>
        </table>
      </div> : <p>{data.summary.assessedCount === 0 ? 'No current assessments are available to identify low-scoring schedules.'
        : page > 1 ? 'No more low-scoring schedules on this page.' : 'No current assessed schedules are below this policy’s threshold.'}</p>}
      <div><ActionButton type="button" className="secondary" disabled={page === 1} onClick={() => { setSelected(null); setDetail(null); setPage(value => value - 1); }}>Previous quality results</ActionButton>
        <span>Page {page}</span><ActionButton type="button" className="secondary" disabled={!data.hasMore} onClick={() => { setSelected(null); setDetail(null); setPage(value => value + 1); }}>Next quality results</ActionButton></div>
      {selectedCurrent && <section aria-label="Low-scoring assessment details">
        {!selectedDetail && <LoadingIndicator label="Loading recorded assessment" />}
        {selectedDetail?.error && <div className="alert error" role="alert"><p>{selectedDetail.error}</p><ActionButton type="button" className="secondary" onClick={() => { setDetail(null); setSelected({ ...selectedCurrent }); }}>Retry assessment details</ActionButton></div>}
        {selectedDetail?.data && <AssessmentDetails assessment={selectedDetail.data} />}
      </section>}
    </>}
  </section>;
}

export default function AggregateScheduleQuality({ onError }) {
  const [open, setOpen] = useState(false);
  const [termId, setTermId] = useState('');
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    api('/schedule-templates/terms').then(data => { if (active) setResult({ key: reload, data }); }).catch(error => {
      if (!active) return;
      setResult({ key: reload, error: error.message });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [open, reload, onError]);
  const current = result?.key === reload ? result : null;
  return <details className="profile-card" aria-label="Aggregate schedule quality" onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary>Aggregate schedule quality</summary>
    {open && <>
      {!current && <LoadingIndicator label="Loading academic terms for quality results" />}
      {current?.error && <div className="alert error" role="alert"><p>{current.error}</p><ActionButton type="button" className="secondary" onClick={() => setReload(value => value + 1)}>Retry quality terms</ActionButton></div>}
      {current?.data && <label>Quality results academic term
        <select value={termId} onChange={event => setTermId(event.target.value)}><option value="">Select an academic term</option>
          {current.data.terms.map(term => <option key={term._id} value={term._id}>{term.year} {term.season} ({term.termCode})</option>)}
        </select>
      </label>}
      {current?.data?.terms.length === 0 && <p>No academic terms are available.</p>}
      {termId && current?.data && <TermResults key={termId} termId={termId} onError={onError} />}
    </>}
  </details>;
}
