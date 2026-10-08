import { useEffect, useState } from 'react';
import { api } from './api';
import './AdvisingStudentsView.css';

const statusNames = { 'Not Started': 'Not started', ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending', PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice', Deferred: 'Deferred to next installment',
  ReadyToProcess: 'Ready to process' };
// REQ 52 option labels; values come from the server. Unknown values fall back to spaced words.
const optionNames = { MultipleFailures: 'Multiple failures', UnattendedCourses: 'Unattended courses',
  UndeclaredMajor: 'Undeclared major', SlotChange: 'Slot change', ExtraHour: 'Extra hours',
  MandatoryRemoval: 'Mandatory course removal', ExitExam: 'Exit exam' };
const label = value => statusNames[value] || optionNames[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2');
const noFilters = { advisor: '', major: '', advisingReason: '', scheduleStatus: '', pendingRequestType: '' };

function dateLabel(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB') : 'Not recorded';
}

export default function AdvisingStudentsView({ advisorId, onError }) {
  const [request, setRequest] = useState({ cursor: null, search: '', filters: noFilters, revision: 0 });
  const [searchInput, setSearchInput] = useState('');
  const [result, setResult] = useState(null);
  const [options, setOptions] = useState({ data: null, error: '' });
  const key = `${request.revision}:${request.cursor || ''}`;

  useEffect(() => {
    let active = true;
    api('/advising-students/filters').then(data => active && setOptions({ data, error: '' })).catch(err => {
      if (!active) return;
      setOptions({ data: null, error: 'Filters could not be loaded: ' + err.message });
      if (err.status === 401) onError(err);
    });
    return () => { active = false; };
  }, [onError]);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (request.search) query.set('search', request.search);
    for (const [name, value] of Object.entries(request.filters)) if (value) query.set(name, value);
    if (request.cursor) query.set('cursor', request.cursor);
    api('/advising-students' + (query.size ? '?' + query : ''))
      .then(data => {
        if (!active) return;
        setResult(current => ({ key, data: { ...data, students: request.cursor
          ? [...(current?.data?.students || []), ...data.students] : data.students }, error: '' }));
      }).catch(err => {
        if (!active) return;
        setResult(current => ({ key, data: request.cursor ? current?.data : null, error: err.message }));
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [key, request.cursor, request.search, request.filters, onError]);

  const loading = result?.key !== key;
  const data = request.cursor || !loading ? result?.data : null;
  // REQ 51: searching restarts the list from the first page with the trimmed term.
  const search = value => setRequest(current => ({ ...current, cursor: null, search: value.trim(), revision: current.revision + 1 }));
  // REQ 52: changing or clearing filters also restarts from the first page; the search is kept.
  const filter = filters => setRequest(current => ({ ...current, cursor: null, filters, revision: current.revision + 1 }));
  const filtered = Object.values(request.filters).some(Boolean);
  const select = (name, text, values, optionLabel = label) => <label key={name}>{text}
    <select value={request.filters[name]} disabled={loading || !options.data}
      onChange={event => filter({ ...request.filters, [name]: event.target.value })}>
      <option value="">All</option>
      {values.map(value => <option key={value} value={value}>{optionLabel(value)}</option>)}
    </select></label>;
  return <section className="advising-students" aria-label="Advising students" aria-busy={loading}>
    <div className="list-heading"><h2>All advising students</h2>
      <button type="button" className="secondary" disabled={loading} onClick={() =>
        setRequest(current => ({ ...current, cursor: null, revision: current.revision + 1 }))}>Refresh</button>
    </div>
    <form className="advising-search" role="search" onSubmit={event => { event.preventDefault(); search(searchInput); }}>
      <label htmlFor="advising-search-input">Search advising students</label>
      <div className="advising-search-row">
        <input id="advising-search-input" className="search-input" type="search" maxLength={100} value={searchInput}
          placeholder="Student ID (e.g. 64-12345), full name or GUC email" onChange={event => {
            setSearchInput(event.target.value);
            // Emptying the box (typing or the browser's clear button) brings back the full list.
            if (!event.target.value.trim() && request.search) search('');
          }} />
        <button type="submit" className="primary" disabled={loading}>Search</button>
        {(request.search || searchInput.trim()) && <button type="button" className="secondary" disabled={loading}
          onClick={() => { setSearchInput(''); search(''); }}>Clear search</button>}
      </div>
    </form>
    <div className="advising-filters" role="group" aria-label="Filter advising students">
      <label>Advisor
        <select value={request.filters.advisor} disabled={loading || !options.data}
          onChange={event => filter({ ...request.filters, advisor: event.target.value })}>
          <option value="">All advisors</option>
          {options.data?.advisors.filter(advisor => advisor.id === advisorId).map(advisor =>
            <option key={advisor.id} value={advisor.id}>My assigned students</option>)}
          {options.data?.advisors.filter(advisor => advisor.id !== advisorId).map(advisor =>
            <option key={advisor.id} value={advisor.id}>{advisor.fullName}</option>)}
        </select></label>
      {select('major', 'Major', options.data?.majors || [], value => value)}
      {select('advisingReason', 'Advising reason', options.data?.advisingReasons || [])}
      {select('scheduleStatus', 'Schedule status', options.data?.scheduleStatuses || [])}
      {select('pendingRequestType', 'Pending request', options.data?.pendingRequestTypes || [])}
      {filtered && <button type="button" className="secondary" disabled={loading} onClick={() => filter(noFilters)}>Clear filters</button>}
    </div>
    {options.error && <p className="alert error" role="alert">{options.error}</p>}
    <p className="muted">Includes students assigned to other advisors. Workflow status is calculated from
      {data?.term ? ` the ${data.term.termCode} schedule` : ' the current term schedule'}; dates use your device’s local time.</p>
    {data && !data.term && <p className="alert error" role="status">No current academic term has been configured, so every workflow is shown as not started.</p>}
    {loading && <p role="status">Loading advising students…</p>}
    {!loading && result?.error && <p className="alert error" role="alert">{result.error}</p>}
    {data && request.search && <p className="muted" role="status">Showing advising students matching “{request.search}”.</p>}
    {data && filtered && <p className="muted" role="status">Filters applied; showing only advising students that match every selected filter.</p>}
    {data && (!data.students.length ? request.search || filtered ? <div className="empty"><h2>No matching advising students</h2>
      <p>{request.search ? `No advising student has a student ID, full name or GUC email matching “${request.search}”` : 'No advising student matches'}
        {filtered ? `${request.search ? ' with' : ''} the selected filters.` : '.'}</p></div> :
      <div className="empty"><h2>No advising students found</h2>
      <p>Advising students will appear here once they are registered.</p></div> :
      <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Advising student list">
        <table className="student-table">
          <thead><tr><th scope="col">Student ID</th><th scope="col">Full name</th><th scope="col">GUC email</th>
            <th scope="col">Assigned advisor</th><th scope="col">Workflow status</th><th scope="col">Blocking step</th>
            <th scope="col">Last update</th></tr></thead>
          <tbody>{data.students.map(student => <tr key={student.id}>
            <td>{student.studentId}</td>
            <td>{student.fullName}</td>
            <td>{student.email}</td>
            <td>{student.assignedAdvisor ? <>{student.assignedAdvisor.fullName}
              {student.assignedAdvisor.id === advisorId && <span className="you-tag"> (you)</span>}</> : 'Not assigned'}</td>
            <td>{statusNames[student.workflowStatus] || student.workflowStatus}</td>
            <td>{student.blockingStep || 'None'}</td>
            <td><time dateTime={student.lastUpdatedAt || undefined}>{dateLabel(student.lastUpdatedAt)}</time></td>
          </tr>)}</tbody>
        </table>
      </div>)}
    {data?.nextCursor && <button type="button" className="secondary" disabled={loading} onClick={() =>
      setRequest(current => ({ ...current, cursor: data.nextCursor, revision: current.revision + 1 }))}>Load more students</button>}
  </section>;
}
