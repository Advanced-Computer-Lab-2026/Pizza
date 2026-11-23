import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import SlotChangeReviewList from './SlotChangeReviewList';
import ExtraHoursRequests from './ExtraHoursRequests';
import ExitExamRequests from './ExitExamRequests';
import './AdvisingWorkflow.css';
import './AdvisingRequests.css';

const requestTypes = [
  { value: 'SlotChange', label: 'Slot changes', option: 'Slot-change requests', icon: 'swap' },
  { value: 'MandatoryRemoval', label: 'Course removals', option: 'Mandatory-course removal', icon: 'book' },
  { value: 'ExtraHour', label: 'Extra hours', option: 'Extra hours', icon: 'clock' },
  { value: 'ExitExam', label: 'Exit exams', icon: 'check' },
];
const empty = { search: '', advisor: '', status: '', from: '', to: '' };

function MandatoryRemovalRequests({ role, visible, onBack, onError }) {
  const [filters, setFilters] = useState(empty);
  const [query, setQuery] = useState(empty);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    const params = new URLSearchParams({ type: 'MandatoryRemoval', page, ...Object.fromEntries(Object.entries(query).filter(([, value]) => value)) });
    api(`/schedules/advising-requests?${params}`).then(result => {
      if (active) { setData(result); setError(''); setLoading(false); }
    }).catch(err => {
      if (active) { setError(err.message); setLoading(false); if (err.status === 401) onError?.(err); }
    });
    return () => { active = false; };
  }, [visible, page, query, revision, onError]);

  async function decide(status) {
    if (!note.trim()) { setError('Provide a response note.'); return; }
    if (!await askToConfirm(`${status === 'Approved' ? 'Approve' : 'Reject'} this request?`, { title: 'Confirm request action' })) return;
    setBusy(true);
    setError('');
    try {
      await api(`/schedules/advising-requests/${selected._id}/decision`, { method: 'POST', body: { status, responseNote: note } });
      setSelected(null);
      setNote('');
      setLoading(true);
      setRevision(value => value + 1);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError?.(err);
    } finally {
      setBusy(false);
    }
  }

  return <div aria-busy={busy || loading}>
    <div className="advising-request-heading">
      <h2>Mandatory-course removal requests</h2>
      <ActionButton type="button" className="secondary" disabled={busy} onClick={() => selected ? setSelected(null) : onBack()}>
        {selected ? 'Back to results' : 'Back to home'}
      </ActionButton>
    </div>
    {error && <p className="alert error" role="alert">{error}</p>}
    {selected ? <section className="profile-card">
      <h3>Request details</h3>
      <dl className="details">
        <div><dt>Student</dt><dd>{selected.student?.studentId || 'Unavailable'}</dd></div>
        <div><dt>Advisor</dt><dd>{selected.submittedBy?.fullName}<br />{selected.submittedBy?.email}</dd></div>
        <div><dt>Status</dt><dd><span data-request-status={selected.status}>{selected.status}</span></dd></div>
        <div><dt>Submitted</dt><dd>{new Date(selected.submittedAt).toLocaleString()}</dd></div>
        <div><dt>Course / hours</dt><dd>{selected.course?.courseCode || selected.items?.map(item => `${item.course?.courseCode}: ${item.hours} hours (EGP ${item.subtotal})`).join(', ')}</dd></div>
        <div><dt>Reason</dt><dd>{selected.reasonCode} {selected.reason || (selected.bachelorCompanions ? 'Bachelor-project companion courses' : 'Additional credit hours')}</dd></div>
        <div><dt>Response</dt><dd>{selected.responseNote || 'Awaiting decision'}</dd></div>
        {selected.totalCost != null && <div><dt>Total cost</dt><dd>EGP {selected.totalCost}</dd></div>}
      </dl>
      {role === 'Coordinator' && selected.status === 'Pending' && <>
        <label>Response note<textarea maxLength={2000} value={note} onChange={event => setNote(event.target.value)} disabled={busy} /></label>
        <div className="draft-actions">
          <ActionButton className="primary" disabled={busy || !note.trim()} onClick={() => decide('Approved')}>Approve</ActionButton>
          <ActionButton className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject</ActionButton>
        </div>
      </>}
    </section> : <>
      <form className={role === 'Coordinator' ? 'advising-request-toolbar' : 'profile-card'} aria-label="Filter mandatory-course removal requests" onSubmit={event => {
        event.preventDefault(); setPage(1); setQuery({ ...filters }); setLoading(true);
      }}>
        <div className="advising-filters advising-request-filter-fields">
          <label className="advising-request-search-label">Search
            {role === 'Coordinator' && <Icon name="search" size={16} className="advising-request-search-icon" />}
            <input type="search" maxLength={100} placeholder="Student ID, course code, advisor name or email" value={filters.search} onChange={event => setFilters({ ...filters, search: event.target.value })} />
          </label>
          {role === 'Coordinator' && <label>Advisor<select value={filters.advisor} onChange={event => setFilters({ ...filters, advisor: event.target.value })}>
            <option value="">All advisors</option>{data?.advisors?.map(advisor => <option key={advisor._id} value={advisor._id}>{advisor.fullName} · {advisor.email}</option>)}
          </select></label>}
          <label>Status<select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}>
            <option value="">All statuses</option>{['Pending', 'Approved', 'Rejected'].map(status => <option key={status}>{status}</option>)}
          </select></label>
          <label>Submitted from (UTC)<input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
          <label>Submitted through (UTC)<input type="date" min={filters.from} value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} /></label>
        </div>
        <div className="draft-actions advising-request-filter-actions">
          <ActionButton className="primary" type="submit" disabled={loading}>Apply filters</ActionButton>
          <ActionButton className="secondary" type="button" onClick={() => {
            setFilters(empty); setQuery(empty); setPage(1); setRevision(value => value + 1); setLoading(true);
          }}>Clear filters</ActionButton>
        </div>
      </form>
      {loading ? <LoadingIndicator label="Loading requests" /> : <>
        {data?.requests.length ? <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Mandatory-course removal requests table">
          <table className="mandatory-removal-table">
            <thead><tr>{['Student', 'Course / hours', 'Advisor', 'Status', 'Submitted', 'Details'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{data.requests.map(request => <tr key={request._id}>
              <td>{request.student?.studentId}</td><td>{request.course?.courseCode || `${request.totalHours} hours`}</td>
              <td>{request.submittedBy?.fullName}</td><td><span data-request-status={request.status}>{request.status}</span></td>
              <td>{new Date(request.submittedAt).toLocaleDateString()}</td>
              <td><ActionButton className="secondary" onClick={() => { setSelected(request); setNote(''); }}>Open request</ActionButton></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="empty">No requests match these filters.</p>}
        <div className="draft-actions">
          <ActionButton className="secondary" disabled={page === 1} onClick={() => { setPage(value => value - 1); setLoading(true); }}>Previous</ActionButton>
          <span>Page {page}</span>
          <ActionButton className="secondary" disabled={!data?.hasMore} onClick={() => { setPage(value => value + 1); setLoading(true); }}>Next</ActionButton>
        </div>
      </>}
    </>}
  </div>;
}

export default function AdvisingRequests({ role, onBack, onError }) {
  const coordinator = role === 'Coordinator';
  const [type, setType] = useState(role === 'Student' ? 'ExtraHour' : 'SlotChange');
  const [openedTypes, setOpenedTypes] = useState([type]);

  function openType(value) {
    setType(value);
    setOpenedTypes(current => current.includes(value) ? current : [...current, value]);
  }

  const panels = {
    SlotChange: <>
      <div className="advising-request-heading">
        <h2>Slot-change requests</h2>
        <ActionButton type="button" className="secondary" onClick={onBack}>Back to home</ActionButton>
      </div>
      <SlotChangeReviewList role={role} onError={onError} />
    </>,
    MandatoryRemoval: <MandatoryRemovalRequests role={role} visible={type === 'MandatoryRemoval'} onBack={onBack} onError={onError} />,
    ExtraHour: <>
      <h2>Extra-hours requests</h2>
      <ExtraHoursRequests role={role} onBack={onBack} onError={onError} />
    </>,
    ExitExam: coordinator ? <ExitExamRequests role={role} onError={onError} /> : null,
  };

  return <section className={`advising-requests${coordinator ? ' coordinator-advising-requests' : ''}`} aria-label="Advising requests">
    {coordinator ? <>
      <div className="advising-request-switch" role="group" aria-label="Request type">
        {requestTypes.map(request => <button key={request.value} type="button" className="advising-request-choice"
          data-request-type={request.value} aria-pressed={type === request.value}
          onClick={() => openType(request.value)}>
          <span className="advising-request-choice-icon"><Icon name={request.icon} size={18} /></span>
          <span>{request.label}</span>
        </button>)}
      </div>
      {openedTypes.map(value => <div key={value} className="advising-request-panel" hidden={type !== value}>{panels[value]}</div>)}
    </> : <>
      {role !== 'Student' && <label>Request type
        <select value={type} onChange={event => openType(event.target.value)}>
          {requestTypes.filter(request => request.option).map(request => <option key={request.value} value={request.value}>{request.option}</option>)}
        </select>
      </label>}
      {type !== 'MandatoryRemoval' && panels[type]}
      {openedTypes.includes('MandatoryRemoval') && <div hidden={type !== 'MandatoryRemoval'}>{panels.MandatoryRemoval}</div>}
    </>}
  </section>;
}
