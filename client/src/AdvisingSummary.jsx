import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';

export default function AdvisingSummary({ studentId, showReasons = true }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true;
    api(`/schedules/students/${encodeURIComponent(studentId)}/advising-summary`).then(data => active && setState({ data })).catch(error => active && setState({ error: error.message }));
    return () => { active = false; };
  }, [studentId]);
  if (!state) return <LoadingIndicator label="Loading academic eligibility" />;
  if (state.error) return <p role="alert" className="alert error">{state.error}</p>;
  const r = state.data;
  return <section className="profile-card" aria-label="Academic eligibility"><h3>Academic eligibility</h3><dl className="details">
    {showReasons && <div><dt>Advising reasons</dt><dd>{r.reasons.map(reason => reason.replace(/([a-z])([A-Z])/g, '$1 $2')).join(', ') || 'None recorded'}</dd></div>}
    <div><dt>Allowed credit hours</dt><dd>{r.allowed}{r.probation ? ' · probation reduction; increases unavailable' : ''}</dd></div>
    <div><dt>Workflow status</dt><dd>{r.workflowStatus.replace(/([a-z])([A-Z])/g, '$1 $2')}</dd></div>
    <div><dt>Bachelor project</dt><dd>{r.bachelorEligible ? 'Eligible' : 'Not eligible'}<p className="muted">{r.bachelorExplanation}</p></dd></div>
  </dl></section>;
}
