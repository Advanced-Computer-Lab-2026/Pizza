import { useEffect, useRef, useState } from 'react';
import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import RecordsFilters from './RecordsFilters';
import { csvBlob } from './csv';
import { api, saveFile } from './api';
import { egp } from './extraHoursRequest';
import { askToConfirm } from './ui/feedback';

const emptyFilters = { search: '', from: '', to: '', option: '', status: '' };
const columnStyles = { Student: 'records-student-id', Request: 'records-reference', Amount: 'records-amount', Reference: 'records-reference', Date: 'records-date' };
const formatDate = value => new Date(value).toLocaleString();

function localDay(value) {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function recordFields(record) {
  return {
    Student: record.studentId, Request: record.request, Amount: egp(record.amount), 'Settlement option': record.option,
    Reference: record.reference || 'Unavailable', Date: formatDate(record.date), Status: record.status
  };
}

export default function FinancialRecords({ role, onBack }) {
  const staff = role === 'Coordinator' || role === 'Administrator';
  const themed = staff;
  const [records, setRecords] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(null);
  const [filters, setFilters] = useState(emptyFilters);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [reversalNotice, setReversalNotice] = useState('');
  const detailsDialog = useRef(null);

  useEffect(() => {
    let active = true;
    api('/schedules/extra-hours-financial-records').then(rows => active && setRecords(rows)).catch(err => active && setError(err.message));
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  const deferred = selected?.option === 'Deferred';
  const canReverse = staff && selected?.status === (deferred ? 'Pending' : 'Successful');
  const pendingReversal = selected?.pendingReversal;
  const { search, ...otherFilters } = filters;
  const invalidRange = themed && filters.from && filters.to && filters.from > filters.to;
  const searchTerm = search.trim().toLowerCase();
  const visible = (records || []).filter(record => {
    const day = localDay(record.date);
    return (!filters.from || day >= filters.from) && (!filters.to || day <= filters.to)
      && (!filters.option || filters.option === record.option) && (!filters.status || filters.status === record.status)
      && [record.studentId, record.request, record.reference, record.gatewayReference].some(value => String(value || '').toLowerCase().includes(searchTerm));
  });

  async function saveReversal(action, successMessage) {
    setBusy(true);
    setActionError('');
    setReversalNotice('');
    try {
      const change = await api('/schedules/extra-hours-financial-records/' + selected._id + '/' + action, {
        method: 'POST', body: { requestId: selected.request, reason: reason.trim() }
      });
      const updated = { ...selected, ...change };
      setSelected(updated);
      setRecords(rows => rows.map(row => row._id === updated._id ? updated : row)
        .sort((a, b) => new Date(b.date) - new Date(a.date)));
      setReason(updated.pendingReversal?.reason || '');
      setReversalNotice(successMessage);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function reverse() {
    const message = deferred ? 'Cancel this request and remove the charge from the next installment?' :
      'Cancel this request and refund ' + egp(selected.amount) + " to the student's wallet?";
    if (!await askToConfirm(message, { title: 'Confirm financial reversal' })) return;
    await saveReversal('reverse', deferred ? 'Deferred charge cancelled.' : 'Wallet refund recorded.');
  }

  function openDetails(record) {
    setSelected(record);
    setReason(record.pendingReversal?.reason || '');
    setActionError('');
    setReversalNotice('');
  }

  const updateFilter = (field, value) => setFilters(current => ({ ...current, [field]: value }));
  const bind = field => ({ value: filters[field], onChange: event => updateFilter(field, event.target.value) });
  const filterFields = <>
    <label>From date<input type="date" max={filters.to || undefined} {...bind('from')} /></label>
    <label>Through date<input type="date" min={filters.from || undefined} {...bind('to')} /></label>
    <label>Settlement option<select {...bind('option')}>
      <option value="">All options</option>{['Wallet', 'Gateway', 'Deferred'].map(option => <option key={option}>{option}</option>)}
    </select></label>
    <label>Status<select {...bind('status')}>
      <option value="">All statuses</option>{[...new Set(records?.map(record => record.status))].sort().map(status => <option key={status}>{status}</option>)}
    </select></label>
  </>;
  const exportAction = staff && !invalidRange && visible.length > 0 &&
    <ActionButton type="button" className="secondary" icon={themed ? 'download' : undefined} onClick={() => saveFile({
      filename: 'extra-hours-financial-records.csv',
      blob: csvBlob([
        ['Student ID', 'Request ID', 'Amount (EGP)', 'Settlement option', 'Reference', 'Gateway reference', 'Date', 'Status'],
        ...visible.map(record => [record.studentId, record.request, record.amount, record.option, record.reference, record.gatewayReference, formatDate(record.date), record.status])
      ])
    })}>Export displayed records (CSV)</ActionButton>;

  const details = selected && <>
    <dl className="details">
      {Object.entries({
        ...recordFields(selected), 'Gateway reference': selected.gatewayReference, Installment: selected.installmentLabel,
        'Installment reference': selected.installmentReference, 'Installment due': selected.installmentDueDate && formatDate(selected.installmentDueDate),
        'Failure reason': selected.failureReason, Created: formatDate(selected.createdAt)
      }).filter(([, value]) => value).map(([key, value]) =>
        <div key={key}><dt>{key}</dt><dd>{themed && key === 'Status'
          ? <span className="records-status" data-status={value}>{value}</span> : value}</dd></div>)}
    </dl>
    {canReverse && <div className="record-reversal">
      {pendingReversal && <p role="status">A reversal was requested on {formatDate(pendingReversal.requestedAt)}. Reason: {pendingReversal.reason}</p>}
      <label>Cancellation reason<textarea value={reason} maxLength={2000} disabled={busy}
        onChange={event => setReason(event.target.value)} /></label>
      <div className="record-reversal-actions">
        {!pendingReversal && <ActionButton type="button" className="secondary" disabled={busy || !reason.trim()}
          onClick={() => saveReversal('reversal-request', 'Reversal requested. Coordinators have been notified.')}>Request financial reversal</ActionButton>}
        <ActionButton type="button" className={themed ? 'danger' : 'secondary'} icon={themed ? 'swap' : undefined}
          disabled={busy || !reason.trim()} onClick={reverse}>
          {deferred ? 'Cancel unpaid deferred charge' : 'Refund paid charge to wallet'}</ActionButton>
      </div>
    </div>}
    {actionError && <p className={themed ? 'alert error record-reversal-result' : undefined} role="alert">{actionError}</p>}
    {reversalNotice && <p className="alert success record-reversal-result" role="status">{reversalNotice}</p>}
  </>;

  const results = error ? (
    themed ? <div className="alert error records-error" role="alert">{error}
      <ActionButton type="button" className="secondary" onClick={() => {
        setError('');
        setAttempt(value => value + 1);
      }}>Try again</ActionButton></div> : <p role="alert">{error}</p>
  ) : !records ? <LoadingIndicator label="Loading financial records" />
    : invalidRange ? <p className="alert error" role="alert">Choose a through date on or after the from date.</p>
    : !visible.length ? <p className={themed ? 'empty' : undefined} role="status">
      {themed && !records.length ? 'No extra-hours financial records yet.' : 'No matching financial records.'}
    </p> : <>
      {themed && <p className="records-scroll-hint">Scroll for more columns</p>}
      <div className={themed ? 'records-table-scroll' : 'extra-hours-table'} tabIndex={0} role="region" aria-label="Extra-hours financial records table">
        <table>
          <thead><tr>{Object.keys(recordFields(visible[0])).map(key =>
            <th key={key} scope="col" className={columnStyles[key]}>{key}</th>)}<th scope="col">Details</th></tr></thead>
          <tbody>{visible.map(record => <tr key={record._id}>
            {Object.entries(recordFields(record)).map(([key, value]) => <td key={key} className={columnStyles[key]}>
              {themed && key === 'Status' ? <span className="records-status" data-status={value}>{value}</span> : value}
            </td>)}
            <td><ActionButton type="button" className="secondary" onClick={() => openDetails(record)}>View details</ActionButton></td>
          </tr>)}</tbody>
        </table>
      </div>
    </>;

  if (!themed) return <section>
    <ActionButton className="secondary" disabled={busy} onClick={() => selected ? setSelected(null) : onBack()}>
      {selected ? 'Back to results' : 'Back to home'}</ActionButton>
    {selected ? <article className="profile-card"><h3>Financial record details</h3>{details}</article> : <>
      <div className="advising-filters profile-card">
        <label>Student ID, request ID or reference<input type="search" {...bind('search')} /></label>
        {filterFields}
      </div>
      {exportAction}
      {results}
    </>}
  </section>;

  return <section className="records-page" aria-label="Extra-hours financial records">
    <RecordsFilters compact searchLabel="Search financial records" placeholder="Student ID, request, reference"
      search={search} onSearchChange={value => updateFilter('search', value)}
      filterCount={Object.values(otherFilters).filter(Boolean).length} onClear={() => setFilters(emptyFilters)}>
      {filterFields}
    </RecordsFilters>
    <section className="records-results" aria-label="Financial record results" aria-busy={!records && !error}>
      <div className="records-results-heading">
        <h2>Results</h2>
        {records && !invalidRange && <span className="results-count-badge" role="status">{visible.length} of {records.length} records</span>}
        {exportAction}
      </div>
      {results}
    </section>
    <dialog ref={detailsDialog} className="record-dialog" aria-labelledby="financial-record-title" onCancel={event => {
      event.preventDefault();
      if (!busy) setSelected(null);
    }}>
      <header className="record-dialog-header">
        <h2 id="financial-record-title">Financial record details</h2>
        <ActionButton type="button" className="secondary record-dialog-close" icon="close" aria-label="Close" title="Close" disabled={busy} autoFocus
          onClick={() => setSelected(null)} />
      </header>
      {selected && <div className="record-details" aria-busy={busy}>{details}</div>}
    </dialog>
  </section>;
}
