import { useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import QualityAssessmentHistory, { AssessmentDetails } from './QualityAssessmentHistory';

export default function ScheduleQualityAssessment({ path, body, blockedReason, disabled, onError }) {
  const [assessment, setAssessment] = useState(null);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState([]);
  const [busy, setBusy] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const pending = useRef(false);

  async function generate() {
    if (disabled || blockedReason || pending.current) return;
    pending.current = true; setBusy(true); setError(''); setIssues([]);
    try {
      const result = await api(path, { method: 'POST', body });
      setAssessment(result.assessment);
      setHistoryRevision(value => value + 1);
    } catch (err) {
      setAssessment(null); setError(err.message);
      // Completion failures carry existing validator issues in the API response.
      setIssues(err.errors || []);
      if (err.status === 401) onError?.(err);
    } finally { pending.current = false; setBusy(false); }
  }

  return <details className="quality-assessment" aria-label="Schedule quality assessment">
    <summary><span className="quality-metric-icon"><Icon name="shield" size={19} /></span>
      <span>Schedule quality assessment</span><Icon name="chevron" size={17} />
    </summary>
    <div className="quality-assessment-body">
      <div className="quality-assessment-toolbar">
        <p>Score the saved timetable against the current policy.</p>
        <ActionButton type="button" className="primary" icon="check" disabled={disabled || Boolean(blockedReason) || busy}
          loading={busy} title={blockedReason || undefined} onClick={generate}>Generate quality assessment</ActionButton>
      </div>
      {blockedReason && <p className="quality-hint" role="status">{blockedReason}</p>}
      {error && <div className="alert error" role="alert"><p>{error}</p>{issues.length > 0 && <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}</div>}
      {assessment && !blockedReason && <AssessmentDetails assessment={assessment} regionLabel="Generated quality assessment" />}
      <QualityAssessmentHistory path={path} onError={onError} refreshKey={historyRevision} />
    </div>
  </details>;
}
