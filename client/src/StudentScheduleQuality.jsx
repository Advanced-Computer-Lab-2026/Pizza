import { useEffect, useState } from 'react';
import { api } from './api';
import { AssessmentDetails } from './QualityAssessmentHistory';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './TodaySchedule.css';

export default function StudentScheduleQuality({ schedule, onRefresh, onError }) {
  const [open, setOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const query = new URLSearchParams();
  if (Number.isSafeInteger(schedule.version)) query.set('expectedVersion', String(schedule.version));
  if (schedule.updatedAt) query.set('expectedUpdatedAt', schedule.updatedAt);
  const path = '/my-schedule-quality' + (query.size ? '?' + query : '');
  const key = `${path}:${reload}`;
  useEffect(() => {
    if (!open) return;
    let active = true;
    api(path).then(data => { if (active) setResult({ key, data }); }).catch(error => {
      if (!active) return;
      setResult({ key, error: error.message, status: error.status });
      if (error.status === 401) onError?.(error);
    });
    return () => { active = false; };
  }, [open, path, key, onError]);
  const current = result?.key === key ? result : null;
  const data = current?.data;
  return <details className="student-today" aria-label="My schedule quality" onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary className="student-today-heading"><span className="student-today-icon"><Icon name="check" size={21} /></span>
      <h2>Schedule quality and certification</h2><Icon name="chevron" size={14} /></summary>
    <div className="student-today-body">
      {open && !current && <LoadingIndicator label="Loading your schedule quality" />}
      {current?.error && <div className="alert error" role="alert"><p>{current.error}</p>
        <ActionButton type="button" className="secondary" onClick={current.status === 409 ? onRefresh : () => setReload(value => value + 1)}>
          {current.status === 409 ? 'Refresh schedule' : 'Retry quality assessment'}
        </ActionButton>
      </div>}
      {data && <>
        <p role="status" className={data.state === 'HistoricalPolicy' ? 'alert' : undefined}>{data.message}</p>
        {data.schedule && <p>Your final schedule version {data.schedule.version}{data.publishedPolicyVersion ? ` · Published policy version ${data.publishedPolicyVersion}` : ''}</p>}
        <p><strong>Certification status: </strong>{data.certification.supported ? data.certification.status : 'Unavailable'}</p>
        <p>{data.certification.message}</p>
        {data.assessment && <>
          <AssessmentDetails assessment={data.assessment} regionLabel="My quality assessment" />
          {data.assessment.excludedMetrics.length > 0 && <div><h4>Excluded metrics</h4><ul>{data.assessment.excludedMetrics.map(metric => <li key={metric.key}>
            {metric.label}: {metric.explanation}
          </li>)}</ul></div>}
        </>}
        <ActionButton type="button" className="secondary" onClick={() => setReload(value => value + 1)}>Refresh quality assessment</ActionButton>
      </>}
    </div>
  </details>;
}
