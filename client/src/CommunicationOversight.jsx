import { useEffect, useState } from 'react';
import { api } from './api';
import { formatDuration, formatHours, formatPercent } from './chatContext';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import './ChatContext.css';

// Feature 4 — REQ 167: privacy-preserving communication oversight for Coordinators and Administrators.
// Everything shown is computed on the server from timestamps, roles, statuses and categories only.
// There is no way from this page to open a conversation, a message or an attachment.

const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time']];

function Tile({ label, value, detail, tone }) {
  return <div className="ctx-tile" data-tone={tone}>
    <span>{label}</span>
    <strong>{value}</strong>
    {detail && <small>{detail}</small>}
  </div>;
}

// Weekly opened vs resolved discussions: grouped bars, legend, hover tooltip and a table view.
function TrendChart({ trend, unit }) {
  const [hover, setHover] = useState(null);
  const [asTable, setAsTable] = useState(false);
  // Even, whole-number axis so the midpoint label is never a duplicate (e.g. 0 / 1 / 2, not 0 / 1 / 1).
  const max = Math.max(2, Math.ceil(Math.max(...trend.flatMap(week => [week.opened, week.resolved])) / 2) * 2);
  const label = bucket => {
    const date = new Date(`${String(bucket.start ?? bucket.weekStart ?? '').slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString(undefined, unit === 'month'
      ? { month: 'short', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
  };
  const unitWord = { day: 'day', week: 'week', month: 'month' }[unit] || 'week';
  const prefix = { day: '', week: 'Week of ', month: '' }[unit] ?? '';
  // Many daily bars: label every 5th so dates stay readable.
  const showLabel = index => trend.length <= 13 || index % 5 === 0 || index === trend.length - 1;
  return <section className="ctx-panel" aria-labelledby="ctx-trend-title">
    <header className="ctx-panel-head">
      <div>
        <h3 id="ctx-trend-title">Discussions opened and resolved per {unitWord}</h3>
        <p>Last {trend.length} {unitWord}s, all advisors · follows the range above</p>
      </div>
      <div className="ctx-panel-tools">
        <ul className="ctx-legend" aria-label="Series">
          <li data-series="1">Opened</li>
          <li data-series="2">Resolved</li>
        </ul>
        <button type="button" className="ctx-link" aria-pressed={asTable} onClick={() => setAsTable(value => !value)}>
          {asTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
    </header>
    {asTable ? <table className="ctx-table">
      <thead><tr><th scope="col">{unit === 'day' ? 'Day' : unit === 'month' ? 'Month' : 'Week of'}</th><th scope="col">Opened</th><th scope="col">Resolved</th><th scope="col">Messages</th></tr></thead>
      <tbody>{trend.map(bucket => <tr key={bucket.start}><td>{label(bucket)}</td><td>{bucket.opened}</td><td>{bucket.resolved}</td><td>{bucket.messages}</td></tr>)}</tbody>
    </table> : <div className="ctx-chart" role="img"
      aria-label={trend.map(bucket => `${prefix}${label(bucket)}: ${bucket.opened} opened, ${bucket.resolved} resolved`).join('; ')}>
      <div className="ctx-chart-grid" aria-hidden="true"><span>{max}</span><span>{max / 2}</span><span>0</span></div>
      <div className="ctx-chart-plot">
        {trend.map((week, index) => <div key={week.start} className="ctx-chart-week"
          onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}
          tabIndex={0} data-active={hover === index}>
          <div className="ctx-chart-bars">
            <span data-series="1" style={{ height: `${(week.opened / max) * 100}%` }} />
            <span data-series="2" style={{ height: `${(week.resolved / max) * 100}%` }} />
          </div>
          <small>{showLabel(index) ? label(week) : ''}</small>
          {hover === index && <div className="ctx-tooltip" role="tooltip" data-side={index >= trend.length / 2 ? 'left' : 'right'}>
            <strong>{prefix}{label(week)}</strong>
            <span><i data-series="1" />Opened <b>{week.opened}</b></span>
            <span><i data-series="2" />Resolved <b>{week.resolved}</b></span>
            <span><i data-series="0" />Messages <b>{week.messages}</b></span>
          </div>}
        </div>)}
      </div>
    </div>}
  </section>;
}

export default function CommunicationOversight() {
  const [range, setRange] = useState('30d');
  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${range}:${reloadKey}`;
  const [result, setResult] = useState({ key: null, data: null, error: '' });

  useEffect(() => {
    let active = true;
    const [selectedRange] = requestKey.split(':');
    api(`/communication-oversight/metrics?range=${selectedRange}`)
      .then(data => { if (active) setResult({ key: requestKey, data, error: '' }); })
      .catch(error => { if (active) setResult(current => ({ key: requestKey, data: current.data, error: error.message })); });
    return () => { active = false; };
  }, [requestKey]);

  // The previous figures stay on screen (dimmed) while a new range loads.
  const state = { ...result, loading: result.key !== requestKey, error: result.key === requestKey ? result.error : '' };
  const data = state.data;
  return <section className="ctx-oversight" aria-label="Communication oversight">
    <header className="ctx-oversight-head">
      <div>
        <h2>Communication oversight</h2>
        <p>Response times and discussion resolution across advising conversations.</p>
      </div>
      <div className="ctx-oversight-tools">
        <div className="ctx-segmented" role="group" aria-label="Time range">
          {RANGES.map(([value, label]) => <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{label}</button>)}
        </div>
        <ActionButton type="button" className="secondary" icon="refresh" aria-label="Refresh metrics" onClick={() => setReloadKey(key => key + 1)}>Refresh</ActionButton>
      </div>
    </header>
    {data && <p className="ctx-range-note" role="status">
      {data.since
        ? <>Showing activity since <strong>{new Date(data.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</strong></>
        : <>Showing <strong>all recorded activity</strong></>}
      {data.firstActivityAt
        ? <> · earliest activity in this range: <strong>{new Date(data.firstActivityAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</strong></>
        : <> · no activity in this range</>}
    </p>}
    <p className="ctx-privacy" role="note">
      <Icon name="shield" size={16} />
      <span>Aggregate metadata only. Message text, attachments, discussion titles and student identities are never shown, and staff cannot open private conversations.</span>
    </p>

    {state.loading && !data ? <LoadingIndicator label="Loading communication metrics" variant="page" />
      : state.error ? <div className="ctx-empty">
        <p className="alert error" role="alert">{state.error}</p>
        <ActionButton type="button" className="secondary" icon="refresh" onClick={() => setReloadKey(key => key + 1)}>Try again</ActionButton>
      </div>
        : <div aria-busy={state.loading}>
          <div className="ctx-tiles">
            <Tile label="Median advisor response" value={formatDuration(data.responseTimes.advisor.medianMinutes)}
              detail={`${data.responseTimes.advisor.samples} replies · average ${formatDuration(data.responseTimes.advisor.averageMinutes)}`} />
            <Tile label={`Advisor replies within ${data.responseTargetHours} h`} value={formatPercent(data.responseTimes.advisor.withinTargetPercent)}
              detail={`Student median reply ${formatDuration(data.responseTimes.student.medianMinutes)}`} />
            <Tile label="Unresolved discussions" value={data.discussions.open}
              detail={`${data.discussions.awaitingAdvisor} awaiting advisor · ${data.discussions.awaitingStudent} awaiting student`}
              tone={data.discussions.awaitingAdvisor ? 'attention' : undefined} />
            <Tile label="Resolved discussions" value={data.discussions.resolved}
              detail={`Resolution rate ${formatPercent(data.discussions.resolutionRate)} · ${data.discussions.reopened} reopened`} />
            <Tile label="Median time to resolve" value={formatHours(data.discussions.medianResolutionHours)}
              detail={`First reply on average ${formatHours(data.discussions.averageFirstResponseHours)}`} />
            <Tile label={`Inactive for ${data.discussions.staleAfterDays}+ days`} value={data.discussions.staleOpen}
              detail="Open discussions without recent activity" tone={data.discussions.staleOpen ? 'attention' : undefined} />
          </div>

          <TrendChart key={data.range} trend={data.trend} unit={data.trendUnit} />

          <div className="ctx-oversight-grid">
            <section className="ctx-panel" aria-labelledby="ctx-categories-title">
              <header className="ctx-panel-head"><div><h3 id="ctx-categories-title">Discussion categories</h3><p>What advising discussions are about</p></div></header>
              {!data.byCategory.length ? <p className="ctx-hint">No discussions in this period.</p> : <table className="ctx-table">
                <thead><tr><th scope="col">Category</th><th scope="col">Total</th><th scope="col">Open</th><th scope="col">Resolved</th><th scope="col">Rate</th><th scope="col">Avg. time to resolve</th></tr></thead>
                <tbody>{data.byCategory.map(row => <tr key={row.category}>
                  <th scope="row">{row.label}</th><td>{row.total}</td><td>{row.open}</td><td>{row.resolved}</td>
                  <td>{formatPercent(row.resolutionRate)}</td><td>{formatHours(row.averageResolutionHours)}</td>
                </tr>)}</tbody>
              </table>}
            </section>
            <section className="ctx-panel" aria-labelledby="ctx-advisors-title">
              <header className="ctx-panel-head"><div><h3 id="ctx-advisors-title">By advisor</h3><p>Workload and responsiveness</p></div></header>
              {!data.byAdvisor.length ? <p className="ctx-hint">No advisor activity in this period.</p> : <table className="ctx-table">
                <thead><tr><th scope="col">Advisor</th><th scope="col">Active chats</th><th scope="col">Awaiting advisor</th><th scope="col">Open</th><th scope="col">Resolved</th><th scope="col">Median reply</th></tr></thead>
                <tbody>{data.byAdvisor.map(row => <tr key={row.advisorId}>
                  <th scope="row">{row.fullName}<small>{row.email}</small></th><td>{row.activeConversations}</td>
                  <td data-attention={row.awaitingAdvisor > 0}>{row.awaitingAdvisor}</td><td>{row.openThreads}</td><td>{row.resolvedThreads}</td>
                  <td>{formatDuration(row.medianResponseMinutes)}</td>
                </tr>)}</tbody>
              </table>}
            </section>
          </div>
          <p className="ctx-hint ctx-footnote">
            {data.overview.messages} messages ({data.overview.studentMessages} from students, {data.overview.advisorMessages} from advisors) in {data.overview.activeConversations} active conversations · updated {new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>}
  </section>;
}
