import { useState } from 'react';
import useConsultationData from './useConsultationData';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './ConsultationFollowUps.css';
import './ConsultationOverview.css';

const statusLabels = { Booked: 'Booked', Completed: 'Completed', Cancelled: 'Cancelled', Rescheduled: 'Rescheduled', NoShow: 'No-show' };
const rate = value => value === null || value === undefined ? '—' : `${value}%`;
function initialDates() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [year, month] = today.split('-').map(Number);
  return { fromDate: `${today.slice(0, 7)}-01`, toDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10), advisor: '' };
}

export default function ConsultationOverview() {
  const [filters, setFilters] = useState(initialDates);
  const [applied, setApplied] = useState(initialDates);
  const query = new URLSearchParams({ fromDate: applied.fromDate, toDate: applied.toDate, ...(applied.advisor ? { advisor: applied.advisor } : {}) });
  const report = useConsultationData(`/consultations/overview?${query}`);
  const totals = report.data?.totals;
  const update = (field, value) => setFilters(current => ({ ...current, [field]: value }));
  return <section className="consultation-overview" aria-labelledby="consultation-overview-title">
    <header className="consultation-page-heading"><div>
      <h1 id="consultation-overview-title">Consultation overview</h1>
      <p>Monitor appointment utilization, outcomes and follow-up completion.</p></div>
      <ActionButton type="button" className="secondary" disabled={report.loading} onClick={report.reload}>Refresh overview</ActionButton>
    </header>
    <form className="consultation-overview-filters consultation-report-card" onSubmit={event => {
      event.preventDefault(); setApplied({ ...filters }); report.reload();
    }}>
      <label>From date<input type="date" required value={filters.fromDate} onChange={event => update('fromDate', event.target.value)} /></label>
      <label>Through date<input type="date" required min={filters.fromDate} value={filters.toDate} onChange={event => update('toDate', event.target.value)} /></label>
      <label>Advisor<select value={filters.advisor} onChange={event => update('advisor', event.target.value)}>
        <option value="">All Advisors</option>{report.data?.advisors.map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.name}</option>)}
      </select></label>
      <div className="consultation-filter-actions"><ActionButton className="primary" disabled={report.loading}>Apply filters</ActionButton>
        <ActionButton type="button" className="secondary" disabled={report.loading} onClick={() => {
          const defaults = initialDates(); setFilters(defaults); setApplied(defaults); report.reload();
        }}>Reset filters</ActionButton></div>
    </form>
    {report.error && <div className="alert error" role="alert">{report.error} <button type="button" onClick={report.reload}>Retry</button></div>}
    {report.loading && <LoadingIndicator label="Loading consultation overview" />}
    {!report.loading && !report.error && totals && <>
      <p className="consultation-report-range">Consultations starting {report.data.range.fromDate} through {report.data.range.toDate}, inclusive · Cairo time</p>
      <div className="consultation-metrics" aria-label="Consultation totals">
        {[
          ['Total bookings', totals.bookings], ['Completed consultations', totals.statuses.Completed],
          ['Cancelled consultations', totals.statuses.Cancelled], ['No-shows', totals.statuses.NoShow],
          ['Utilization', rate(totals.utilizationPercent)], ['Follow-up completion', rate(totals.followUps.completionPercent)]
        ].map(([label, value]) => <div className="consultation-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      {!totals.bookings && <p className="consultation-empty" role="status">No consultations were booked in this date range.</p>}
      <div className="consultation-report-columns">
        <section className="consultation-report-card" aria-labelledby="consultation-outcomes-title"><h2 id="consultation-outcomes-title">Appointment outcomes</h2>
          {Object.entries(statusLabels).map(([status, label]) => <div className="consultation-outcome-row" key={status}>
            <div><span>{label}</span><strong>{totals.statuses[status]}</strong></div>
            <progress aria-label={`${label} consultations`} value={totals.statuses[status]} max={Math.max(1, totals.bookings)} />
          </div>)}
          <p className="consultation-metric-help">Attendance: {rate(totals.attendancePercent)} of completed or no-show consultations were attended.</p>
        </section>
        <section className="consultation-report-card" aria-labelledby="consultation-follow-up-report-title"><h2 id="consultation-follow-up-report-title">Follow-up completion</h2>
          <dl className="consultation-follow-up-counts">
            {[['Total action items', totals.followUps.total], ['Not started', totals.followUps.statuses.Pending],
              ['In progress', totals.followUps.statuses.InProgress], ['Awaiting Advisor closure', totals.followUps.statuses.Completed],
              ['Closed', totals.followUps.statuses.Closed], ['Overdue', totals.followUps.overdue]
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <p className="consultation-metric-help">Closure rate: {rate(totals.followUps.closurePercent)}. Completed items remain available for Advisor review until closed.</p>
        </section>
      </div>
      <section className="consultation-report-card" aria-labelledby="consultation-advisor-report-title"><h2 id="consultation-advisor-report-title">By Advisor</h2>
        <div className="consultation-report-table"><table><thead><tr>
          <th>Advisor</th><th>Bookings</th><th>Completed</th><th>Cancelled</th><th>No-show</th><th>Utilization</th><th>Actions complete</th><th>Overdue</th>
        </tr></thead><tbody>{report.data.byAdvisor.map(row => <tr key={row.advisor.id}>
          <td>{row.advisor.name}</td><td>{row.bookings}</td><td>{row.statuses.Completed}</td><td>{row.statuses.Cancelled}</td>
          <td>{row.statuses.NoShow}</td><td>{rate(row.utilizationPercent)}</td>
          <td>{row.followUps.statuses.Completed + row.followUps.statuses.Closed} / {row.followUps.total}</td><td>{row.followUps.overdue}</td>
        </tr>)}</tbody></table></div>
        {!report.data.byAdvisor.length && <p>No Advisor activity or configured availability in this range.</p>}
      </section>
      <section className="consultation-report-definitions"><h2>How these figures are calculated</h2>
        <p>{report.data.definitions.utilization}</p><p>{report.data.definitions.followUps}</p>
        <p>“—” means there is no applicable denominator or availability has not been configured.</p>
      </section>
    </>}
  </section>;
}
