import LoadingIndicator from './ui/LoadingIndicator';
import { useEffect, useState } from 'react';
import { csvBlob } from './csv';
import { api, saveFile } from './api';
import { egp } from './extraHoursRequest';
import { askToConfirm } from './ui/feedback';
import ActionButton from './ui/ActionButton';

const formatDate = value => new Date(value).toLocaleString();
function localDay(value) {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export default function FinancialRecords({ role, onBack }) {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState('');
  const [selected, select] = useState(null);
  const [filters, setFilters] = useState({ search: '', from: '', to: '', option: '', status: '' });
  useEffect(() => {
    let active = true;
    api('/schedules/extra-hours-financial-records').then(rows => active && setRecords(rows)).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, []);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const deferred = selected?.option === 'Deferred';
  const canReverse = ['Administrator', 'Coordinator'].includes(role) && selected?.status === (deferred ? 'Pending' : 'Successful');
  async function reverse() {
    const message = deferred ? 'Cancel this request and remove the charge from the next installment?' :
      'Cancel this request and refund ' + egp(selected.amount) + " to the student's wallet?";
    if (!await askToConfirm(message, { title: 'Confirm financial reversal' })) return;
    setBusy(true); setActionError('');
    try {
      const change = await api('/schedules/extra-hours-financial-records/' + selected._id + '/reverse', {
        method: 'POST', body: { requestId: selected.request, reason: reason.trim() }
      });
      const updated = { ...selected, ...change };
      select(updated);
      setRecords(rows => rows.map(row => row._id === updated._id ? updated : row)
        .sort((a, b) => new Date(b.date) - new Date(a.date)));
      setReason('');
    } catch (e) { setActionError(e.message); }
    finally { setBusy(false); }
  }
  const bind = field => ({ value: filters[field], onChange: e => setFilters({ ...filters, [field]: e.target.value }) });
  const visible = (records || []).filter(r => {
    const day = localDay(r.date);
    return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
      && (!filters.option || filters.option === r.option) && (!filters.status || filters.status === r.status)
      && [r.studentId, r.request, r.reference, r.gatewayReference].some(v => String(v || '').toLowerCase().includes(filters.search.trim().toLowerCase()));
  });
  const fields = r => ({
    Student: r.studentId, Request: r.request, Amount: egp(r.amount), 'Settlement option': r.option,
    Reference: r.reference || 'Unavailable', Date: formatDate(r.date), Status: r.status
  });
  return <section><ActionButton className="secondary" disabled={busy} onClick={() => selected ? select(null) : onBack()}>
    {selected ? 'Back to results' : 'Back to home'}</ActionButton>
    {selected ? <article className="profile-card"><h3>Financial record details</h3><dl className="details">
      {Object.entries({ ...fields(selected), 'Gateway reference': selected.gatewayReference, Installment: selected.installmentLabel,
        'Installment reference': selected.installmentReference, 'Installment due': selected.installmentDueDate && formatDate(selected.installmentDueDate),
        'Failure reason': selected.failureReason, Created: formatDate(selected.createdAt) }).filter(([,v]) => v).map(([k,v]) =>
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {canReverse && <div><label>Cancellation reason<textarea value={reason} maxLength={2000} disabled={busy}
        onChange={event => setReason(event.target.value)}/></label>
        <ActionButton className="secondary" disabled={busy || !reason.trim()} onClick={reverse}>
          {deferred ? 'Cancel request and deferred charge' : 'Cancel request and refund wallet'}</ActionButton></div>}
      {actionError && <p role="alert">{actionError}</p>}
      </article> : <>
      <div className="advising-filters profile-card">
        <label>Student ID, request ID or reference<input type="search" {...bind('search')}/></label>
        <label>From<input type="date" max={filters.to} {...bind('from')}/></label>
        <label>Through<input type="date" min={filters.from} {...bind('to')}/></label>
        <label>Settlement option<select {...bind('option')}><option value="">All options</option>{['Wallet','Gateway','Deferred'].map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Status<select {...bind('status')}><option value="">All statuses</option>{[...new Set(records?.map(r => r.status))].sort().map(s => <option key={s}>{s}</option>)}</select></label>
      </div>
      {['Administrator', 'Coordinator'].includes(role) && visible.length > 0 &&
        <ActionButton type="button" className="secondary" onClick={() => saveFile({
          filename: 'extra-hours-financial-records.csv',
          blob: csvBlob([
            ['Student ID', 'Request ID', 'Amount (EGP)', 'Settlement option', 'Reference', 'Gateway reference', 'Date', 'Status'],
            ...visible.map(r => [r.studentId, r.request, r.amount, r.option, r.reference, r.gatewayReference, formatDate(r.date), r.status])
          ])
        })}>Export displayed records (CSV)</ActionButton>}
      {error ? <p role="alert">{error}</p> : !records ? <LoadingIndicator label="Loading financial records" /> : !visible.length ? <p>No matching financial records.</p> :
        <div className="extra-hours-table"><table><thead><tr>{Object.keys(fields(visible[0])).map(k => <th key={k}>{k}</th>)}<th>Details</th></tr></thead>
          <tbody>{visible.map(r => <tr key={r._id}>{Object.entries(fields(r)).map(([k,v]) => <td key={k}>{v}</td>)}
            <td><ActionButton className="secondary" onClick={() => { select(r); setReason(''); setActionError(''); }}>View details</ActionButton></td></tr>)}</tbody></table></div>}
    </>}</section>;
}
