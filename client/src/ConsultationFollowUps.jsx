import { useState } from 'react';
import { api } from './api';
import useConsultationData from './useConsultationData';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import './ConsultationFollowUps.css';

const statuses = { Pending: 'Not started', InProgress: 'In progress', Completed: 'Completed', Closed: 'Closed by Advisor' };
const meetingDate = value => new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo'
}).format(new Date(value));
const dueDate = value => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
  .format(new Date(`${value}T12:00:00Z`));

function ActionItem({ item, appointmentId, onSaved }) {
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState(item.progressNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event, closing = false) {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await api(`/consultations/${appointmentId}/actions/${item.id}`, {
        method: 'PATCH', body: { expectedVersion: item.version, status: closing ? 'Closed' : status, progressNote: closing ? '' : note }
      });
      onSaved(closing ? 'Action item closed.' : 'Progress saved.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }

  return <article className="consultation-action-card" aria-labelledby={`action-title-${item.id}`}>
    <div className="consultation-action-heading">
      <h3 id={`action-title-${item.id}`}>{item.title}</h3>
      <span className={`consultation-action-status consultation-action-status--${item.status.toLowerCase()}`}>{statuses[item.status]}</span>
    </div>
    {item.description && <p className="consultation-action-text">{item.description}</p>}
    <p className="consultation-action-meta"><span>Owner: <strong>{item.ownerRole}</strong></span>
      <span>Due <time dateTime={item.dueDate}>{dueDate(item.dueDate)}</time></span>
      {item.overdue && <strong className="consultation-action-overdue">Overdue</strong>}
    </p>
    {error && <p className="alert error" role="alert">{error}</p>}
    {item.canUpdate ? <form className="consultation-progress-form" onSubmit={save}>
      <label>Status<select aria-label={`Status for ${item.title}`} value={status} disabled={saving} onChange={event => setStatus(event.target.value)}>
        {['Pending', 'InProgress', 'Completed'].map(value => <option key={value} value={value}>{statuses[value]}</option>)}
      </select></label>
      <label>Progress note<textarea aria-label={`Progress note for ${item.title}`} maxLength={2000} rows={3} value={note}
        disabled={saving} onChange={event => setNote(event.target.value)} placeholder="Record what you have done or what is still needed." /></label>
      <div className="consultation-form-actions"><ActionButton className="primary" loading={saving} disabled={saving}>Save progress</ActionButton></div>
    </form> : item.progressNote && <p className="consultation-action-text"><strong>Latest progress:</strong> {item.progressNote}</p>}
    {item.canClose && <div className="consultation-close-action">
      <p>The owner marked this item complete. Review its progress before closing it.</p>
      <ActionButton type="button" className="primary" loading={saving} disabled={saving} onClick={event => save(event, true)}>Close completed item</ActionButton>
    </div>}
    <details className="consultation-action-history"><summary>Progress history ({item.history.length})</summary>
      <ol>{item.history.map((entry, index) => <li key={`${entry.at}-${index}`}>
        <strong>{entry.actorRole}</strong> · {entry.event === 'Created' ? 'Created' : statuses[entry.status]}
        <time dateTime={entry.at}>{meetingDate(entry.at)} Cairo time</time>
        {entry.note && <p>{entry.note}</p>}
      </li>)}</ol>
    </details>
  </article>;
}

function CreateAction({ appointmentId, onSaved }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [ownerRole, setOwnerRole] = useState('Student');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function create(event) {
    event.preventDefault();
    setSaving(true); setError('');
    try {
      await api(`/consultations/${appointmentId}/actions`, { method: 'POST', body: {
        title: title.trim(), description: description.trim(), ownerRole, dueDate: due
      } });
      setTitle(''); setDescription(''); setDue('');
      onSaved('Agreed action item created.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  return <form className="consultation-create-form" onSubmit={create} aria-labelledby="create-action-title">
    <div className="consultation-form-heading"><h3 id="create-action-title">Add an agreed action item</h3>
      <p>Choose who is responsible and when it is due. Both consultation participants can see this item.</p></div>
    {error && <p className="alert error consultation-full-row" role="alert">{error}</p>}
    <label className="consultation-full-row">Action title<input required maxLength={200} value={title} disabled={saving} onChange={event => setTitle(event.target.value)} placeholder="For example, confirm preferred lab slots" /></label>
    <label>Owner<select aria-label="Owner" value={ownerRole} disabled={saving} onChange={event => setOwnerRole(event.target.value)}>
      <option value="Student">Student</option><option value="Advisor">Advisor</option>
    </select></label>
    <label>Due date<input type="date" required value={due} disabled={saving} onChange={event => setDue(event.target.value)} /></label>
    <label className="consultation-full-row">Details (optional)<textarea rows={3} maxLength={2000} value={description} disabled={saving} onChange={event => setDescription(event.target.value)} /></label>
    <div className="consultation-form-actions"><ActionButton className="primary" loading={saving} disabled={saving || !title.trim() || !due}>Create action item</ActionButton></div>
  </form>;
}

export default function ConsultationFollowUps({ role }) {
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [notice, setNotice] = useState('');
  const list = useConsultationData(`/consultations?page=${page}`);
  const consultations = list.data?.consultations || [];
  const selected = consultations.find(item => item.id === selectedId) || consultations[0];
  const details = useConsultationData(selected ? `/consultations/${selected.id}/actions` : null);
  function saved(message) { setNotice(message); details.reload(); list.reload(); }
  return <section className="consultation-follow-ups" aria-labelledby="consultation-follow-up-title">
    <header className="consultation-page-heading"><div>
      <h1 id="consultation-follow-up-title">Consultation follow-up</h1>
      <p>{role === 'Advisor' ? 'Agree on next steps, review progress and close completed action items.' : 'Track your agreed next steps and update the items assigned to you.'}</p>
    </div><ActionButton type="button" className="secondary" disabled={list.loading || details.loading} onClick={() => { list.reload(); details.reload(); }}>Refresh follow-up</ActionButton></header>
    {notice && <p className="alert success" role="status">{notice}</p>}
    {list.error && <div className="alert error" role="alert">{list.error} <button type="button" onClick={list.reload}>Retry</button></div>}
    {list.loading && !list.data ? <LoadingIndicator label="Loading consultations" /> : !list.error && !consultations.length ?
      <div className="consultation-empty"><h2>No completed consultations yet</h2><p>Action items become available after your Advisor records a consultation as Completed.</p></div> : consultations.length > 0 &&
      <div className="consultation-follow-up-layout">
        <aside className="consultation-selector" aria-label="Completed consultations">
          <h2>Completed consultations</h2>
          <ul>{consultations.map(item => <li key={item.id}><button type="button" aria-pressed={selected?.id === item.id}
            onClick={() => { setSelectedId(item.id); setNotice(''); }}>
            <strong>{role === 'Advisor' ? item.student.name : item.advisor}</strong>
            {role === 'Advisor' && <span>{item.student.studentId}</span>}
            <span>{meetingDate(item.startAt)} Cairo time</span><span>{item.purpose}</span>
            <span>{item.completedActionCount} of {item.actionCount} action items complete</span>
          </button></li>)}</ul>
          <div className="consultation-pagination">
            <button type="button" className="secondary" disabled={page === 1 || list.loading} onClick={() => { setPage(value => value - 1); setNotice(''); }}>Previous</button>
            <span>Page {page} of {Math.max(1, list.data?.totalPages || 1)}</span>
            <button type="button" className="secondary" disabled={page >= (list.data?.totalPages || 1) || list.loading} onClick={() => { setPage(value => value + 1); setNotice(''); }}>Next</button>
          </div>
        </aside>
        <section className="consultation-action-panel" aria-label="Consultation action items">
          <div className="consultation-panel-heading"><h2>{selected?.purpose}</h2><p>{selected && meetingDate(selected.startAt)} · Cairo time</p></div>
          {details.error && <div className="alert error" role="alert">{details.error} <button type="button" onClick={details.reload}>Retry</button></div>}
          {details.loading && <LoadingIndicator label="Loading action items" />}
          {!details.loading && !details.error && details.data && <>
            {!details.data.actions.length && <p className="consultation-empty">No action items have been agreed for this consultation yet.</p>}
            <div className="consultation-action-list">{details.data.actions.map(item => <ActionItem key={`${item.id}:${item.version}`}
              item={item} appointmentId={selected.id} onSaved={saved} />)}</div>
            {details.data.canCreate && <CreateAction key={selected.id} appointmentId={selected.id} onSaved={saved} />}
          </>}
        </section>
      </div>}
  </section>;
}
