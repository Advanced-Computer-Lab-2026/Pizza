import { useEffect, useState } from 'react';
import { api } from './api';
import { egp } from './extraHoursRequest';
import ActionButton from './ui/ActionButton';

const formatDate = value => new Date(value).toLocaleString();
function localDay(value) {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
export default function FinancialRecords({ onBack }) {
  const [records, setRecords] = useState(null);
  const [error, setError] = useState('');
  const [selected, select] = useState(null);
  const [filters, setFilters] = useState({ search: '', from: '', to: '', option: '', status: '' });
  useEffect(() => {
    let active = true;
    api('/schedules/extra-hours-financial-records').then(rows => active && setRecords(rows)).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, []);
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
  return <section><ActionButton className="secondary" onClick={() => selected ? select(null) : onBack()}>
    {selected ? 'Back to results' : 'Back to home'}</ActionButton>
    {selected ? <article className="profile-card"><h3>Financial record details</h3><dl className="details">
      {Object.entries({ ...fields(selected), 'Gateway reference': selected.gatewayReference, Installment: selected.installmentLabel,
        'Installment reference': selected.installmentReference, 'Installment due': selected.installmentDueDate && formatDate(selected.installmentDueDate),
        'Failure reason': selected.failureReason, Created: formatDate(selected.createdAt) }).filter(([,v]) => v).map(([k,v]) =>
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></article> : <>
      <div className="advising-filters profile-card">
        <label>Student ID, request ID or reference<input type="search" {...bind('search')}/></label>
        <label>From<input type="date" max={filters.to} {...bind('from')}/></label>
        <label>Through<input type="date" min={filters.from} {...bind('to')}/></label>
        <label>Settlement option<select {...bind('option')}><option value="">All options</option>{['Wallet','Gateway','Deferred'].map(o => <option key={o}>{o}</option>)}</select></label>
        <label>Status<select {...bind('status')}><option value="">All statuses</option>{[...new Set(records?.map(r => r.status))].sort().map(s => <option key={s}>{s}</option>)}</select></label>
      </div>
      {error ? <p role="alert">{error}</p> : !records ? <p role="status">Loading financial records…</p> : !visible.length ? <p>No matching financial records.</p> :
        <div className="extra-hours-table"><table><thead><tr>{Object.keys(fields(visible[0])).map(k => <th key={k}>{k}</th>)}<th>Details</th></tr></thead>
          <tbody>{visible.map(r => <tr key={r._id}>{Object.entries(fields(r)).map(([k,v]) => <td key={k}>{v}</td>)}
            <td><ActionButton className="secondary" onClick={() => select(r)}>View details</ActionButton></td></tr>)}</tbody></table></div>}
    </>}</section>;
}
