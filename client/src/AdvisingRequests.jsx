import './AdvisingWorkflow.css';
import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import { askToConfirm } from './ui/feedback';
import SlotChangeReviewList from './SlotChangeReviewList';
import ExtraHoursRequests from './ExtraHoursRequests';

const empty = { search: '', advisor: '', status: '', from: '', to: '' };
export default function AdvisingRequests({ role, onBack, onError }) {
  // REQ 43: staff land on slot-change requests, the requests they act on most often.
  const [type, setType] = useState(role === 'Student' ? 'ExtraHour' : 'SlotChange');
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
    if (type !== 'MandatoryRemoval') return undefined;
    let active = true;
    const params = new URLSearchParams({ type, page, ...Object.fromEntries(Object.entries(query).filter(([, v]) => v)) });
    api(`/schedules/advising-requests?${params}`).then(result => { if (active) { setData(result); setError(''); setLoading(false); } }).catch(err => {
      if (active) { setError(err.message); setLoading(false); if (err.status === 401) onError?.(err); }
    });
    return () => { active = false; };
  }, [type, page, query, revision, onError]);
  async function action(status) {
    if (role === 'Coordinator' && !note.trim()) { setError('Provide a response note.'); return; }
    if (!await askToConfirm(role === 'Student' ? `Confirm ${status === 'Wallet' ? 'wallet payment' : 'deferral to the next installment'} of EGP ${selected.totalCost}?` : `${status === 'Approved' ? 'Approve' : 'Reject'} this request?`, { title: 'Confirm request action' })) return;
    setBusy(true); setError('');
    try {
      await api(`/schedules/advising-requests/${selected._id}/${role === 'Student' ? 'settle' : 'decision'}`, { method: 'POST', body: role === 'Student' ? { method: status } : { status, responseNote: note } });
      setSelected(null); setNote(''); setLoading(true); setRevision(r => r + 1);
    } catch (err) { setError(err.message); if (err.status === 401) onError?.(err); } finally { setBusy(false); }
  }
  return <section className="advising-requests" aria-label="Advising requests" aria-busy={busy || (type === 'MandatoryRemoval' && loading)}>
    {type !== 'ExtraHour' && <ActionButton className="secondary" disabled={busy} onClick={() => selected ? setSelected(null) : onBack()}>← {selected ? 'Back to results' : 'Back to home'}</ActionButton>}
    <h2>{type === 'SlotChange' ? 'Slot-change requests' : type === 'MandatoryRemoval' ? 'Mandatory-course removal requests' : 'Extra-hours requests'}</h2>
    {error && <p className="alert error" role="alert">{error}</p>}
    {selected ? <section className="profile-card"><h3>Request details</h3><dl className="details">
      <div><dt>Student</dt><dd>{selected.student?.studentId || 'Unavailable'}</dd></div>
      <div><dt>Advisor</dt><dd>{selected.submittedBy?.fullName}<br/>{selected.submittedBy?.email}</dd></div>
      <div><dt>Status</dt><dd>{selected.status}</dd></div>
      <div><dt>Submitted</dt><dd>{new Date(selected.submittedAt).toLocaleString()}</dd></div>
      <div><dt>Course / hours</dt><dd>{selected.course?.courseCode || selected.items?.map(i => `${i.course?.courseCode}: ${i.hours} hours (EGP ${i.subtotal})`).join(', ')}</dd></div>
      <div><dt>Reason</dt><dd>{selected.reasonCode} {selected.reason || (selected.bachelorCompanions ? 'Bachelor-project companion courses' : 'Additional credit hours')}</dd></div>
      <div><dt>Response</dt><dd>{selected.responseNote || 'Awaiting decision'}</dd></div>
      {selected.totalCost != null && <div><dt>Total cost</dt><dd>EGP {selected.totalCost}</dd></div>}
    </dl>
      {role === 'Coordinator' && selected.status === 'Pending' && <><label>Response note<textarea maxLength={2000} value={note} onChange={e => setNote(e.target.value)} disabled={busy}/></label><div className="draft-actions"><ActionButton className="primary" disabled={busy || !note.trim()} onClick={() => action('Approved')}>Approve</ActionButton><ActionButton className="secondary" disabled={busy || !note.trim()} onClick={() => action('Rejected')}>Reject</ActionButton></div></>}
      {role === 'Student' && ['Approved', 'AwaitingPayment'].includes(selected.status) && <div className="draft-actions"><ActionButton className="primary" disabled={busy} onClick={() => action('Wallet')}>Pay from wallet</ActionButton><ActionButton className="secondary" disabled={busy} onClick={() => action('Deferred')}>Defer to next installment</ActionButton></div>}
    </section> : <>
      {role !== 'Student' && <label>Request type<select value={type} onChange={e => { setType(e.target.value); setPage(1); setLoading(true); }}><option value="SlotChange">Slot-change requests</option><option value="MandatoryRemoval">Mandatory-course removal</option><option value="ExtraHour">Extra hours</option></select></label>}
      {type === 'ExtraHour' ? <ExtraHoursRequests role={role} onBack={onBack} onError={onError}/> : type === 'SlotChange' ? <SlotChangeReviewList role={role} onError={onError} /> : <>
      <form className="profile-card" onSubmit={e => { e.preventDefault(); setPage(1); setQuery({ ...filters }); setLoading(true); }}><div className="advising-filters">
        <label>Search<input type="search" maxLength={100} placeholder="Student ID, course code, advisor name or email" value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })}/></label>
        {role === 'Coordinator' && <label>Advisor<select value={filters.advisor} onChange={e => setFilters({ ...filters, advisor: e.target.value })}><option value="">All advisors</option>{data?.advisors.map(a => <option key={a._id} value={a._id}>{a.fullName} · {a.email}</option>)}</select></label>}
        <label>Status<select value={filters.status} onChange={e => setFilters({ ...filters, status: e.target.value })}><option value="">All statuses</option>{['Pending', 'Approved', 'Rejected', ...(type === 'ExtraHour' ? ['AwaitingPayment', 'Paid', 'Deferred'] : [])].map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Submitted from (UTC)<input type="date" value={filters.from} onChange={e => setFilters({ ...filters, from: e.target.value })}/></label>
        <label>Submitted through (UTC)<input type="date" min={filters.from} value={filters.to} onChange={e => setFilters({ ...filters, to: e.target.value })}/></label>
      </div><div className="draft-actions"><ActionButton className="primary" type="submit" disabled={loading}>Apply filters</ActionButton><ActionButton className="secondary" type="button" onClick={() => { setFilters(empty); setQuery(empty); setPage(1); setRevision(r => r + 1); setLoading(true); }}>Clear filters</ActionButton></div></form>
      {loading ? <LoadingIndicator label="Loading requests" /> : <><div className="advising-students-scroll"><table><thead><tr><th>Student</th><th>Course / hours</th><th>Advisor</th><th>Status</th><th>Submitted</th><th>Details</th></tr></thead><tbody>{data?.requests.map(r => <tr key={r._id}><td>{r.student?.studentId}</td><td>{r.course?.courseCode || `${r.totalHours} hours`}</td><td>{r.submittedBy?.fullName}</td><td>{r.status}</td><td>{new Date(r.submittedAt).toLocaleDateString()}</td><td><ActionButton className="secondary" onClick={() => { setSelected(r); setNote(''); }}>Open request</ActionButton></td></tr>)}</tbody></table></div>{!data?.requests.length && <p className="empty">No requests match these filters.</p>}<div className="draft-actions"><ActionButton className="secondary" disabled={page === 1} onClick={() => { setPage(p => p - 1); setLoading(true); }}>Previous</ActionButton><span>Page {page}</span><ActionButton className="secondary" disabled={!data?.hasMore} onClick={() => { setPage(p => p + 1); setLoading(true); }}>Next</ActionButton></div></>}
      </>}
    </>}
  </section>;
}
