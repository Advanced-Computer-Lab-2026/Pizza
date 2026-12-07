import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { askToConfirm } from './ui/feedback';
import SlotChangeReviewList from './SlotChangeReviewList';
import ExtraHoursRequests from './ExtraHoursRequests';
import ExitExamRequests from './ExitExamRequests';
import SubmittedGraduationPlans from './SubmittedGraduationPlans';
import SlotChangeRequests from './SlotChangeRequests';
import StudentExitExamRequests from './StudentExitExamRequests';
import MyGraduationPlan from './MyGraduationPlan';
import SchedulingPreferences from './SchedulingPreferences';
import { paymentReturnRequest } from './paymentSettlement';
import './AdvisingWorkflow.css';
import './AdvisingRequests.css';
import './AdvisingDetailModal.css';

const requestTypes = [
  { value: 'SlotChange', label: 'Slot changes', icon: 'swap' },
  { value: 'MandatoryRemoval', label: 'Course removals', icon: 'book' },
  { value: 'ExtraHour', label: 'Extra hours', icon: 'clock' },
  { value: 'ExitExam', label: 'Exit exams', icon: 'check' },
  { value: 'GraduationPlan', label: 'Graduation plans', icon: 'calendar' },
];

const studentRequestTypes = [
  { value: 'SlotChange', label: 'Slot changes', icon: 'swap' },
  { value: 'ExtraHour', label: 'Extra hours', icon: 'clock' },
  { value: 'ExitExam', label: 'Exit exams', icon: 'check' },
  { value: 'GraduationPlan', label: 'Graduation plan', icon: 'calendar' },
  { value: 'Preferences', label: 'Preferences', icon: 'filter' },
];
const empty = { search: '', advisor: '', status: '', from: '', to: '' };

function MandatoryRemovalRequests({ role, visible, onError }) {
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
  const detailsDialog = useRef(null);

  useEffect(() => {
    const dialog = detailsDialog.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(current => (current.search === filters.search ? current : { ...current, search: filters.search }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  function updateFilter(key, value) {
    const next = { ...filters, [key]: value };
    setFilters(next);
    if (key !== 'search') {
      setPage(1);
      setQuery(next);
      setLoading(true);
    } else {
      setPage(1);
    }
  }

  const hasFilters = Object.values(filters).some(Boolean);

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

  const closeDetails = () => {
    if (busy) return;
    setSelected(null);
    setNote('');
    setError('');
  };

  return <div aria-busy={busy || loading}>
    {error && !selected && <p className="alert error" role="alert">{error}</p>}
    <div className="advising-request-toolbar" role="search" aria-label="Filter mandatory-course removal requests">
      <div className="advising-request-filter-fields">
        <label className="advising-request-search-label">Search
          <Icon name="search" size={16} className="advising-request-search-icon" />
          <input type="search" maxLength={100} placeholder="Student ID, course code, advisor name or email" value={filters.search} onChange={event => updateFilter('search', event.target.value)} />
        </label>
        {role === 'Coordinator' && <label>Advisor<select value={filters.advisor} onChange={event => updateFilter('advisor', event.target.value)}>
          <option value="">All advisors</option>{data?.advisors?.map(advisor => <option key={advisor._id} value={advisor._id}>{advisor.fullName} · {advisor.email}</option>)}
        </select></label>}
        <label>Status<select value={filters.status} onChange={event => updateFilter('status', event.target.value)}>
          <option value="">All statuses</option>{['Pending', 'Approved', 'Rejected'].map(status => <option key={status}>{status}</option>)}
        </select></label>
        <label>Submitted from (UTC)<input type="date" value={filters.from} onChange={event => updateFilter('from', event.target.value)} /></label>
        <label>Submitted through (UTC)<input type="date" min={filters.from} value={filters.to} onChange={event => updateFilter('to', event.target.value)} /></label>
        {hasFilters && <button type="button" className="advising-clear-link" onClick={() => {
          setFilters(empty); setQuery(empty); setPage(1); setRevision(value => value + 1); setLoading(true);
        }}>Clear filters</button>}
      </div>
    </div>
    {loading ? <LoadingIndicator label="Loading requests" /> : <>
      {data?.requests.length ? <div className="advising-students-scroll" tabIndex={0} role="region" aria-label="Mandatory-course removal requests table">
        <table className="mandatory-removal-table">
          <thead><tr>{['Student', 'Course / hours', 'Advisor', 'Status', 'Submitted', 'Details'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.requests.map(request => <tr key={request._id}>
            <td>{request.student?.studentId}</td><td>{request.course?.courseCode || `${request.totalHours} hours`}</td>
            <td>{request.submittedBy?.fullName}</td><td><span data-request-status={request.status}>{request.status}</span></td>
            <td>{new Date(request.submittedAt).toLocaleDateString()}</td>
            <td><ActionButton className="secondary" onClick={() => { setSelected(request); setNote(''); setError(''); }}>Open request</ActionButton></td>
          </tr>)}</tbody>
        </table>
      </div> : <p className="empty">No requests match these filters.</p>}
      <div className="draft-actions">
        <ActionButton className="secondary" disabled={page === 1} onClick={() => { setPage(value => value - 1); setLoading(true); }}>Previous</ActionButton>
        <span>Page {page}</span>
        <ActionButton className="secondary" disabled={!data?.hasMore} onClick={() => { setPage(value => value + 1); setLoading(true); }}>Next</ActionButton>
      </div>
    </>}

    <dialog ref={detailsDialog} className="advising-detail-dialog advising-detail-dialog--compact" aria-label="Course removal request details"
      onCancel={event => { if (busy) { event.preventDefault(); return; } closeDetails(); }}
      onClick={event => { if (event.target === detailsDialog.current) closeDetails(); }}>
      {selected && <>
        <header className="advising-dialog-header">
          <div className="advising-dialog-title-wrap">
            <div className="advising-dialog-pills">
              <span className="advising-dialog-type-pill"><Icon name="book" size={12} />Course removal</span>
              {selected.course?.courseCode && <span className="advising-dialog-code-pill">{selected.course.courseCode}</span>}
              <span className="advising-dialog-status" data-status={selected.status}>{selected.status}</span>
            </div>
            <h2>
              <span>{selected.student?.user?.fullName || 'Course removal request'}</span>
              {selected.student?.studentId && <span className="advising-dialog-student-id">{selected.student.studentId}</span>}
            </h2>
          </div>
          <div className="advising-dialog-header-actions">
            <ActionButton type="button" className="secondary advising-dialog-close" disabled={busy} onClick={closeDetails} aria-label="Close request details">
              <Icon name="close" size={16} />
            </ActionButton>
          </div>
        </header>

        <div className="advising-dialog-body">
          {error && <p className="alert error" role="alert">{error}</p>}
          <dl className="advising-detail-grid">
            <div><dt>Student</dt><dd>{selected.student?.studentId || 'Unavailable'}</dd></div>
            <div><dt>Requesting Advisor</dt><dd>{selected.submittedBy?.fullName || 'Unavailable'}{selected.submittedBy?.email && <small>{selected.submittedBy.email}</small>}</dd></div>
            <div><dt>Submitted</dt><dd>{new Date(selected.submittedAt).toLocaleString()}</dd></div>
            <div className="advising-detail-highlight"><dt>Course / hours</dt><dd>{selected.course?.courseCode || selected.items?.map(item => `${item.course?.courseCode}: ${item.hours} hours (EGP ${item.subtotal})`).join(', ')}</dd></div>
            {selected.totalCost != null && <div className="advising-detail-cost"><dt>Total cost</dt><dd>EGP {selected.totalCost}</dd></div>}
          </dl>

          <section className="advising-detail-section advising-detail-section--gold">
            <div className="advising-detail-section-head">
              <h3><Icon name="info" size={16} />Reason</h3>
            </div>
            <p className="advising-detail-note-box">
              {selected.reasonCode ? `${selected.reasonCode} — ` : ''}
              {selected.reason || (selected.bachelorCompanions ? 'Bachelor-project companion courses' : 'Additional credit hours')}
            </p>
          </section>

          <section className="advising-detail-section advising-detail-section--emerald">
            <div className="advising-detail-section-head">
              <h3><Icon name="check" size={16} />Coordinator response</h3>
            </div>
            <p className="advising-detail-note-box">{selected.responseNote || 'Awaiting decision.'}</p>
          </section>

          {role === 'Coordinator' && selected.status === 'Pending' && <section className="advising-decision-panel">
            <h3><Icon name="edit" size={16} />Record decision</h3>
            <label>Response note
              <textarea maxLength={2000} value={note} onChange={event => setNote(event.target.value)} disabled={busy} placeholder="Explain why this course removal request is approved or rejected..." />
            </label>
            <div className="advising-decision-actions">
              <ActionButton className="primary" disabled={busy || !note.trim()} onClick={() => decide('Approved')}>Approve</ActionButton>
              <ActionButton className="secondary" disabled={busy || !note.trim()} onClick={() => decide('Rejected')}>Reject</ActionButton>
            </div>
          </section>}
        </div>
      </>}
    </dialog>
  </div>;
}

export default function AdvisingRequests({ role, draftOwner, onError, initialRequestType }) {
  const isStudent = role === 'Student';
  // REQ 159: a chat record card can open this page on the matching request type.
  const available = (isStudent ? studentRequestTypes : requestTypes).map(request => request.value);
  const initialType = isStudent && paymentReturnRequest() ? 'ExtraHour'
    : available.includes(initialRequestType) ? initialRequestType : 'SlotChange';
  const [type, setType] = useState(initialType);
  const [openedTypes, setOpenedTypes] = useState([initialType]);

  function openType(value) {
    setType(value);
    setOpenedTypes(current => current.includes(value) ? current : [...current, value]);
  }

  const tabs = isStudent ? studentRequestTypes : requestTypes;
  const panels = isStudent ? {
    SlotChange: <SlotChangeRequests embedded onError={onError} />,
    ExtraHour: <ExtraHoursRequests role={role} onError={onError} />,
    ExitExam: <StudentExitExamRequests onError={onError} />,
    GraduationPlan: <MyGraduationPlan onError={onError} />,
    Preferences: <SchedulingPreferences draftOwner={draftOwner} onError={onError} />,
  } : {
    SlotChange: <SlotChangeReviewList role={role} onError={onError} />,
    MandatoryRemoval: <MandatoryRemovalRequests role={role} visible={type === 'MandatoryRemoval'} onError={onError} />,
    ExtraHour: <ExtraHoursRequests role={role} onError={onError} />,
    ExitExam: <ExitExamRequests role={role} onError={onError} />,
    GraduationPlan: <SubmittedGraduationPlans role={role} onError={onError} />,
  };

  return <section className={`advising-requests staff-advising-requests${isStudent ? ' student-advising-requests' : ''}`} aria-label="Advising requests">
    <div className={`advising-request-switch${isStudent ? ' advising-request-switch--student' : ''}`} role="group" aria-label="Request type">
      {tabs.map(request => <button key={request.value} type="button" className="advising-request-choice"
        data-request-type={request.value} aria-pressed={type === request.value}
        onClick={() => openType(request.value)}>
        <span className="advising-request-choice-icon"><Icon name={request.icon} size={18} /></span>
        <span>{request.label}</span>
      </button>)}
    </div>
    {openedTypes.map(value => <div key={value} className="advising-request-panel" hidden={type !== value}>{panels[value]}</div>)}
  </section>;
}
