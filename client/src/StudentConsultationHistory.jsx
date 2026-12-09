import { cairoDate, dayLabel, monthLabel, monthStart, timeLabel } from './appointmentCalendarDates';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import useConsultationData from './useConsultationData';
import './StudentConsultationHistory.css';

const weekdayFormat = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Africa/Cairo' });

function ConsultationCard({ appointment }) {
  const day = cairoDate(appointment.startAt);
  const clock = timeLabel(appointment.startAt);
  const status = appointment.status === 'NoShow' ? 'No show' : appointment.status;

  return <li className="student-consultation-card" data-status={appointment.status}>
    <time className="student-consultation-date" dateTime={appointment.startAt}
      aria-label={`${dayLabel(day)}, ${clock} Cairo time`}>
      <span>{weekdayFormat.format(new Date(appointment.startAt))}</span>
      <strong>{Number(day.slice(-2))}</strong>
      <span>{clock}</span>
    </time>
    <div className="student-consultation-heading">
      <div>
        <h4>{appointment.purpose}</h4>
        <p><Icon name="user" size={15} /> {appointment.advisor}</p>
      </div>
      <span className="student-consultation-status">{status}</span>
    </div>
    {appointment.publishedSummary ? <div className="student-consultation-summary">
      <p className="student-consultation-summary-label"><Icon name="book" size={16} /> Published summary</p>
      <p className="student-consultation-summary-text">{appointment.publishedSummary}</p>
    </div> : <p className="student-consultation-summary-empty">No summary published.</p>}
  </li>;
}

export default function StudentConsultationHistory({ onNavigate }) {
  const history = useConsultationData('/appointments/history');
  const appointments = history.data?.appointments || [];
  const months = new Map();
  for (const appointment of appointments) {
    const month = monthStart(cairoDate(appointment.startAt));
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(appointment);
  }

  return <section className="student-consultation-history" aria-labelledby="student-consultation-history-title">
    <header className="student-history-hero">
      <span className="student-history-hero-icon"><Icon name="book" size={25} /></span>
      <div>
        <h1 id="student-consultation-history-title">Consultation history</h1>
        <p>Review your advising consultations and summaries shared by your Advisor.</p>
      </div>
      <span className="student-history-zone"><Icon name="clock" size={16} /> Cairo time</span>
    </header>

    <section className="student-history-panel" aria-labelledby="student-history-list-title">
      <div className="student-history-panel-heading">
        <div>
          <h2 id="student-history-list-title">Your consultations</h2>
          {!history.loading && !history.error && appointments.length > 0 && <p role="status">
            {appointments.length} {appointments.length === 1 ? 'consultation' : 'consultations'}
          </p>}
        </div>
        <ActionButton type="button" className="secondary" disabled={history.loading} onClick={history.reload}>
          Refresh history
        </ActionButton>
      </div>
      {history.loading ? <LoadingIndicator label="Loading consultation history" /> : history.error ?
        <div className="student-history-error">
          <p role="alert">{history.error}</p>
          <ActionButton type="button" className="secondary" icon="refresh" onClick={history.reload}>Retry history</ActionButton>
        </div> : !appointments.length ? <div className="student-history-empty">
          <span className="student-history-empty-icon"><Icon name="calendar" size={24} /></span>
          <div>
            <h3>No consultations yet</h3>
            <p>Your appointment history will appear here.</p>
          </div>
          <ActionButton type="button" className="secondary" icon="calendar" onClick={() => onNavigate('appointmentBooking')}>
            Advisor appointments
          </ActionButton>
        </div> : [...months].map(([month, records]) => <section className="student-history-month" key={month}
          aria-labelledby={`student-history-${month}`}>
          <h3 id={`student-history-${month}`}><Icon name="calendar" size={16} /> {monthLabel(month)}</h3>
          <ul>{records.map(appointment => <ConsultationCard key={appointment.id} appointment={appointment} />)}</ul>
        </section>)}
    </section>
  </section>;
}
