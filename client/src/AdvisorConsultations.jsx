import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { cairoDate, timeLabel } from './appointmentCalendarDates';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import useConsultationData from './useConsultationData';
import './AdvisingDetailModal.css';
import './AdvisorConsultations.css';

const AdvisorAvailability = lazy(() => import('./AdvisorAvailability'));

const dateFormat = new Intl.DateTimeFormat('en', {
  timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});
const requestDateFormat = new Intl.DateTimeFormat('en', {
  timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short'
});
const dateLabel = value => dateFormat.format(new Date(value));
const statusLabel = status => status === 'NoShow' ? 'No show' : status;

const filters = [
  { value: 'upcoming', label: 'Upcoming', icon: 'calendar', empty: 'No upcoming appointments.' },
  { value: 'past', label: 'Past', icon: 'clock', empty: 'No past appointments.' },
  { value: 'all', label: 'All', icon: 'grid', empty: 'No appointments yet.' }
];

function Status({ status }) {
  return <span className="advisor-consultation-status" data-status={status}>
    {statusLabel(status)}
  </span>;
}

function AppointmentRow({ appointment, onOpen }) {
  const student = appointment.student;
  return <li className="advisor-consultation-row" data-status={appointment.status}>
    <div className="advisor-consultation-time">
      <time dateTime={appointment.startAt}>{timeLabel(appointment.startAt)}</time>
      <span>– {timeLabel(appointment.endAt)}</span>
    </div>
    <div className="advisor-consultation-person">
      <span className="advisor-consultation-avatar"><Icon name="user" size={18} /></span>
      <div>
        <h4>{student?.name || 'Student unavailable'}</h4>
        {student?.studentId && <p>{student.studentId}</p>}
      </div>
    </div>
    <span className="advisor-consultation-purpose">{appointment.purpose}</span>
    <Status status={appointment.status} />
    <ActionButton type="button" className="secondary advisor-consultation-open" icon="book"
      onClick={() => onOpen(appointment)}>View preparation</ActionButton>
  </li>;
}

function PreparationDetails({ appointment, student, preparation }) {
  const requests = preparation.pendingRequests || [];
  const facts = [
    ['Advising status', preparation.advisingStatus, 'check'],
    ['Blocking step', preparation.blockingStep || 'None recorded', 'shield'],
    ['Cumulative GPA', preparation.gpa ?? 'Not available', 'book'],
    ['Total hours completed', preparation.totalHoursCompleted ?? 'Not available', 'clock']
  ];

  return <>
    <section className="advisor-preparation-student" aria-labelledby="advisor-preparation-student-name">
      <span className="advisor-consultation-avatar"><Icon name="user" size={23} /></span>
      <div>
        <h3 id="advisor-preparation-student-name">{student.name}</h3>
        <p>{[student.studentId, student.major || 'Major not available',
          `Semester ${student.currentSemester ?? '—'}`].filter(Boolean).join(' · ')}</p>
      </div>
    </section>

    <dl className="advisor-preparation-facts">
      {facts.map(([label, value, icon]) => <div key={label}>
        <dt><Icon name={icon} size={15} /> {label}</dt>
        <dd>{value}</dd>
      </div>)}
    </dl>

    <section className="advisor-preparation-requests" aria-labelledby="advisor-preparation-requests-title">
      <h3 id="advisor-preparation-requests-title"><Icon name="inbox" size={18} /> Pending requests ({requests.length})</h3>
      {requests.length ? <ul>{requests.map((request, index) => <li key={`${request.type}-${index}`}>
        <strong>{request.type}</strong>
        {request.submittedAt
          ? <time dateTime={request.submittedAt}>{requestDateFormat.format(new Date(request.submittedAt))}</time>
          : <span>Date unavailable</span>}
      </li>)}</ul> : <p>No pending requests.</p>}
    </section>

    {appointment.status !== 'Booked' && <p className="advisor-outcome-readonly">
      <Icon name="check" size={17} /> Status <Status status={appointment.status} />
    </p>}
  </>;
}

function PreparationDialog({ appointment, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const appointmentPath = `/appointments/${encodeURIComponent(appointment.id)}`;
  const detail = useConsultationData(`${appointmentPath}/preparation`);
  const current = detail.data?.appointment || appointment;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
  }, []);

  function close() {
    dialogRef.current.close();
    onClose();
  }

  async function saveOutcome(event) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const body = {
      outcome: fields.get('outcome'),
      privateNotes: fields.get('privateNotes'),
      publishedSummary: fields.get('publishedSummary')
    };
    setSaving(true);
    setSaveError('');
    try {
      await api(`${appointmentPath}/outcome`, { method: 'PATCH', body, notify: false });
      close();
      onSaved();
    } catch (err) {
      setSaveError(err.message);
      setSaving(false);
    }
  }

  return <dialog ref={dialogRef} className="advising-detail-dialog advisor-preparation-dialog"
    aria-labelledby="consultation-title" onCancel={event => {
      event.preventDefault();
      if (!saving) close();
    }}>
    <header className="advising-dialog-header">
      <div className="advising-dialog-title-wrap">
        <h2 id="consultation-title">Consultation preparation</h2>
        <p>{detail.data?.preparation.meetingPurpose || current.purpose} · {dateLabel(current.startAt)}
          {' · '}{timeLabel(current.startAt)} Cairo time</p>
      </div>
      <ActionButton type="button" className="secondary advising-dialog-close" icon="close"
        aria-label="Close" title="Close" disabled={saving} onClick={close} />
    </header>

    <div className="advising-dialog-body">
      {detail.loading ? <LoadingIndicator label="Loading student information" /> : detail.error ?
        <div className="advisor-consultation-error">
          <p role="alert">{detail.error}</p>
          <ActionButton type="button" className="secondary" onClick={detail.reload}>Retry preparation</ActionButton>
        </div> : detail.data && <>
          <PreparationDetails {...detail.data} />
          {current.status === 'Booked' && <form onSubmit={saveOutcome} className="advisor-outcome-form"
            aria-labelledby="advisor-outcome-title">
            <h3 id="advisor-outcome-title"><Icon name="edit" size={18} /> Record consultation outcome</h3>
            <fieldset disabled={saving}>
              <label className="advisor-outcome-choice">Outcome
                <select name="outcome" defaultValue="Completed">
                  <option value="Completed">Completed</option>
                  <option value="NoShow">No show</option>
                </select>
              </label>
              <div className="advisor-outcome-notes">
                <label>
                  <span><Icon name="shield" size={16} /> Private Advisor notes</span>
                  <textarea name="privateNotes" maxLength={10000} rows={4} />
                </label>
                <label>
                  <span><Icon name="user" size={16} /> Published summary for student</span>
                  <textarea name="publishedSummary" maxLength={5000} rows={4} placeholder="Optional" />
                </label>
              </div>
            </fieldset>
            {saveError && <p className="alert error" role="alert">{saveError}</p>}
            <div className="advisor-outcome-actions">
              <ActionButton type="submit" className="primary" loading={saving} disabled={saving}>
                Save consultation outcome
              </ActionButton>
            </div>
          </form>}
        </>}
    </div>
  </dialog>;
}

export default function AdvisorConsultations({ section, onSectionChange }) {
  const agendaHeading = useRef(null);
  const showAvailability = section === 'availability';
  const [availabilityOpened, setAvailabilityOpened] = useState(showAvailability);
  const [filter, setFilter] = useState(filters[0]);
  const [selected, setSelected] = useState(null);
  const [notice, setNotice] = useState('');
  const list = useConsultationData(showAvailability ? null : `/appointments/advisor?filter=${filter.value}`);
  const appointments = list.data?.appointments || [];
  const days = new Map();
  for (const appointment of appointments) {
    const day = cairoDate(appointment.startAt);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(appointment);
  }

  return <section className="advisor-consultations" aria-labelledby="advisor-consultations-title">
    <header className="advisor-consultations-hero">
      <span className="advisor-consultations-hero-icon"><Icon name="calendar" size={26} /></span>
      <div>
        <h1 id="advisor-consultations-title">Appointments</h1>
        <p>Review student consultations and manage your availability.</p>
      </div>
      <span className="advisor-consultations-zone"><Icon name="clock" size={16} /> Cairo time</span>
    </header>

    <div className="advisor-appointment-views" role="group" aria-label="Appointment sections">
      <ActionButton type="button" className="secondary" icon="calendar" aria-pressed={!showAvailability}
        aria-controls="advisor-agenda" onClick={() => onSectionChange('agenda')}>Agenda</ActionButton>
      <ActionButton type="button" className="secondary" icon="clock" aria-pressed={showAvailability}
        aria-controls="advisor-availability" onClick={() => {
          setAvailabilityOpened(true);
          onSectionChange('availability');
        }}>My availability</ActionButton>
    </div>

    <section id="advisor-agenda" className="advisor-consultation-agenda" aria-labelledby="advisor-agenda-title" hidden={showAvailability}>
      <div className="advisor-agenda-heading">
        <h2 id="advisor-agenda-title" ref={agendaHeading} tabIndex={-1}>Consultation agenda</h2>
        <ActionButton type="button" className="secondary" disabled={list.loading} onClick={list.reload}>
          Refresh appointments
        </ActionButton>
      </div>
      <div className="advisor-agenda-toolbar">
        <div className="advisor-agenda-filters" role="group" aria-label="Appointment filter">
          {filters.map(option => <ActionButton key={option.value} type="button"
            className="secondary advisor-agenda-filter" icon={option.icon} aria-pressed={filter === option}
            onClick={() => { setFilter(option); setNotice(''); }}>
            {option.label}
          </ActionButton>)}
        </div>
        {!list.loading && !list.error && <p className="advisor-agenda-count" role="status">
          {appointments.length} {appointments.length === 1 ? 'appointment' : 'appointments'}
        </p>}
      </div>
      {notice && <p className="alert success" role="status">{notice}</p>}
      {list.loading ? <LoadingIndicator label="Loading appointments" /> : list.error ?
        <div className="advisor-consultation-error">
          <p role="alert">{list.error}</p>
          <ActionButton type="button" className="secondary" icon="refresh" onClick={list.reload}>Retry appointments</ActionButton>
        </div> : !appointments.length ? <p className="advisor-agenda-empty">
          <Icon name={filter.icon} size={22} /> {filter.empty}
        </p> : [...days].map(([day, items]) => <section key={day} className="advisor-agenda-day"
          aria-labelledby={`agenda-${day}`}>
          <h3 id={`agenda-${day}`}><Icon name="calendar" size={16} /> {dateLabel(items[0].startAt)}</h3>
          <ul>{items.map(appointment => <AppointmentRow key={appointment.id} appointment={appointment}
            onOpen={setSelected} />)}</ul>
        </section>)}
    </section>

    <div id="advisor-availability" hidden={!showAvailability}>
      {availabilityOpened && <Suspense fallback={<LoadingIndicator label="Loading your availability" />}>
        <AdvisorAvailability />
      </Suspense>}
    </div>

    {selected && <PreparationDialog key={selected.id} appointment={selected} onClose={() => setSelected(null)}
      onSaved={() => {
        setNotice('Consultation outcome saved.');
        agendaHeading.current?.focus({ preventScroll: true });
        list.reload();
      }} />}
  </section>;
}
