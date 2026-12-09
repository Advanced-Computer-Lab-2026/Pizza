import { metricValue } from './examCandidateMetricView';

const ROWS = [
  ['scheduledCourses', 'Scheduled / required courses'], ['unscheduledCourses', 'Unscheduled courses'],
  ['studentClashes', 'Student-course-pair clashes'], ['affectedStudents', 'Distinct affected students'],
  ['averagePreparationGapDays', 'Average preparation gap'], ['examDays', 'Exam days'], ['publication', 'Publication status']
];

export default function ExamCandidateComparison({ candidates, selected, busy, onSelect, metricsInfo }) {
  return <details className="exam-candidate-comparison">
    <summary>Compare metrics side by side</summary>
    <div className="exam-comparison-scroll" tabIndex={0} aria-label="Candidate scheduling metrics">
      <table className="exam-comparison-table">
      <caption>Candidate scheduling metrics</caption>
      <thead><tr><th scope="col">Metric</th>{candidates.map(candidate => <th scope="col" key={candidate.candidateId}>
        <button type="button" className="exam-comparison-select" aria-pressed={candidate.candidateId === selected} disabled={busy}
          onClick={() => onSelect(candidate.candidateId)}>{candidate.label}<span>{candidate.candidateId === selected ? 'Selected preview' : 'Preview draft'}</span></button>
      </th>)}</tr></thead>
      <tbody>{ROWS.map(([field, label]) => <tr key={field}><th scope="row">{label}</th>{candidates.map(candidate =>
        <td key={candidate.candidateId} className={candidate.candidateId === selected ? 'selected' : ''}>{metricValue(candidate, field)}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {metricsInfo?.definitions && <details className="exam-metric-definitions"><summary>How these metrics are calculated</summary><dl>
      {Object.entries(metricsInfo.definitions).map(([field, definition]) => <div key={field}>
        <dt>{ROWS.find(([name]) => name === field)?.[1] || 'University time zone'}</dt><dd>{definition}</dd>
      </div>)}
    </dl></details>}
  </details>;
}
