import { useRef, useState } from 'react';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import AppointmentMonthCalendar from './AppointmentMonthCalendar';
import GoogleCalendarConnect from './GoogleCalendarConnect';
import useConsultationData from './useConsultationData';
import { cairoDate, dayLabel, monthDays, monthStart, timeLabel } from './appointmentCalendarDates';
import { api } from './api';
import './AdvisorAppointmentBooking.css';

const purposes = ['Schedule Review', 'Extra Hours', 'Graduation Plan', 'Other'];
const calendarLabels = {
  Pending: 'Calendar update pending', Synced: 'Calendar up to date',
  Failed: 'Calendar sync failed — automatic retry pending', NotConnected: 'Google Calendar not connected'
};

function availabilityPath(endpoint, fromDate, throughDate) {
  const query = new URLSearchParams({ fromDate, throughDate });
  return `${endpoint}?${query}`;
}

function appointmentLabel(appointment) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      timeZone: appointment.timeZoneAtBooking, timeZoneName: 'shortOffset'
    }).format(new Date(appointment.startAt));
  } catch {
    return new Date(appointment.startAt).toLocaleString();
  }
}

function AppointmentCard({ appointment, upcoming, busy, onCancel, onReschedule }) {
  return <li className="student-appointment-card">
    <span className="student-appointment-icon"><Icon name="calendar" size={19} /></span>
    <div className="student-appointment-details">
      <div className="student-appointment-title">
        <strong>{appointmentLabel(appointment)}</strong>
        <span className={`appointment-status status-${appointment.status.toLowerCase()}`}>{appointment.status}</span>
      </div>
      <p>{appointment.advisor?.name || 'Advisor unavailable'} · {appointment.purpose} · {appointment.durationMinutes} min</p>
      {appointment.calendarSync && <span className="appointment-calendar-status" role="status">
        {calendarLabels[appointment.calendarSync.status] || calendarLabels.Pending}
      </span>}
    </div>
    {upcoming && <div className="student-appointment-actions">
      <ActionButton type="button" className="secondary" icon="swap" disabled={busy}
        onClick={() => onReschedule(appointment)}>Reschedule</ActionButton>
      <ActionButton type="button" className="danger" disabled={busy}
        onClick={() => onCancel(appointment)}>Cancel appointment</ActionButton>
    </div>}
  </li>;
}

export default function AdvisorAppointmentBooking() {
  const calendarHeading = useRef(null);
  const timesHeading = useRef(null);
  const [clock, setClock] = useState(() => new Date());
  const today = cairoDate(clock);
  const currentMonth = monthStart(today);
  const [month, setMonth] = useState(currentMonth);
  const [day, setDay] = useState('');
  const [selected, setSelected] = useState('');
  const [purpose, setPurpose] = useState(purposes[0]);
  const [replacementFor, setReplacementFor] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancellationFeedback, setCancellationFeedback] = useState(null);

  const slotEndpoint = replacementFor
    ? `/appointments/${encodeURIComponent(replacementFor.id)}/reschedule-slots`
    : '/appointments/my-advisor/slots';
  const monthAvailability = useConsultationData(availabilityPath(slotEndpoint, month, monthDays(month).at(-1)));
  const dayAvailability = useConsultationData(day ? availabilityPath(slotEndpoint, day, day) : null);
  const appointmentList = useConsultationData('/appointments/mine');
  const advisor = monthAvailability.data?.advisor || dayAvailability.data?.advisor;
  const slots = dayAvailability.loading ? [] : dayAvailability.data?.slots || [];
  const counts = new Map();
  for (const slot of monthAvailability.data?.slots || []) {
    const date = slot.localStart.slice(0, 10);
    counts.set(date, (counts.get(date) || 0) + 1);
  }
  if (day && dayAvailability.data && !dayAvailability.loading) {
    if (slots.length) counts.set(day, slots.length);
    else counts.delete(day);
  }
  const upcoming = [];
  const history = [];
  for (const appointment of appointmentList.data?.appointments || []) {
    const group = appointment.status === 'Booked' && new Date(appointment.startAt) >= clock ? upcoming : history;
    group.push(appointment);
  }

  function focusHeading(ref, block = 'nearest') {
    window.requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ block });
    });
  }

  function clearSelection() {
    setDay('');
    setSelected('');
    setNotice('');
    setError('');
  }

  function changeMonth(next) {
    clearSelection();
    setMonth(next);
  }

  function selectDay(next) {
    setSelected('');
    setNotice('');
    setError('');
    if (day === next) dayAvailability.reload();
    setDay(next);
    focusHeading(timesHeading);
  }

  function beginReschedule(appointment) {
    const appointmentMonth = monthStart(cairoDate(appointment.startAt));
    setMonth(appointmentMonth < currentMonth ? currentMonth : appointmentMonth);
    clearSelection();
    setCancellationFeedback(null);
    setReplacementFor(appointment);
    focusHeading(calendarHeading, 'start');
  }

  function refreshAppointments() {
    setClock(new Date());
    appointmentList.reload();
  }

  function refreshAvailability() {
    monthAvailability.reload();
    dayAvailability.reload();
  }

  async function submitAppointment(event) {
    event.preventDefault();
    const slot = slots.find(item => item.startAt === selected);
    if (busy || !slot) return;
    const name = advisor?.name || replacementFor?.advisor?.name || 'your Advisor';
    const time = `${dayLabel(day)} at ${timeLabel(slot.startAt)} (Cairo time)`;
    const prompt = replacementFor ? `Move your appointment with ${name} to ${time}?` : `Book ${time} with ${name}?`;
    if (!window.confirm(prompt)) return;

    setBusy('submit');
    setError('');
    setNotice('');
    try {
      const path = replacementFor ? `/appointments/${encodeURIComponent(replacementFor.id)}/reschedule` : '/appointments';
      const body = replacementFor ? { startAt: slot.startAt } : { startAt: slot.startAt, purpose };
      const result = await api(path, { method: 'POST', body, notify: false });
      setSelected('');
      setReplacementFor(null);
      refreshAppointments();
      refreshAvailability();
      setNotice(result.message || (replacementFor ? 'Appointment rescheduled.' : 'Appointment booked.'));
    } catch (err) {
      setError(err.message);
      if (err.status === 409 || err.status === 404) {
        setSelected('');
        refreshAvailability();
        refreshAppointments();
      }
    } finally {
      setBusy('');
    }
  }

  async function cancelAppointment(appointment) {
    const label = appointmentLabel(appointment);
    if (busy || !window.confirm(`Cancel your appointment on ${label}?`)) return;

    setBusy(appointment.id);
    setError('');
    setNotice('');
    setCancellationFeedback(null);
    try {
      const path = `/appointments/${encodeURIComponent(appointment.id)}/cancel`;
      const result = await api(path, { method: 'POST', body: {}, notify: false });
      if (replacementFor?.id === appointment.id) setReplacementFor(null);
      setSelected('');
      refreshAppointments();
      refreshAvailability();
      setCancellationFeedback({ message: result.message || 'Appointment cancelled.' });
    } catch (err) {
      setCancellationFeedback({ message: err.message, failed: true });
      if (err.status === 409 || err.status === 404) refreshAppointments();
    } finally {
      setBusy('');
    }
  }

  return <section className="advisor-appointment-booking" aria-labelledby="appointment-booking-title">
    <header className="appointment-hero">
      <span className="appointment-hero-icon"><Icon name="calendar" size={27} /></span>
      <div className="appointment-hero-copy">
        <h1 id="appointment-booking-title">Advisor appointments</h1>
        <p>Find a time to meet with your assigned Advisor.</p>
      </div>
      <a href="#my-appointments-title" className="appointment-hero-link">My appointments <Icon name="chevron" size={16} /></a>
    </header>

    <section className="appointment-booking-panel" aria-labelledby="appointment-search-title">
      <div className="appointment-section-heading appointment-booking-heading">
        <div>
          <h2 id="appointment-search-title" ref={calendarHeading} tabIndex={-1}>
            {replacementFor ? 'Find a replacement time' : 'Book a consultation'}
          </h2>
          {advisor && <p className="appointment-advisor"><Icon name="user" size={15} />
            {replacementFor ? 'Original Advisor:' : 'Assigned Advisor:'} <strong>{advisor.name}</strong>
          </p>}
        </div>
        <span className="appointment-zone"><Icon name="clock" size={15} /> Cairo time</span>
      </div>
      {replacementFor && <div className="appointment-reschedule-help">
        <p>Current appointment <strong>{appointmentLabel(replacementFor)}</strong>. It stays booked until you confirm a replacement.</p>
        <ActionButton type="button" className="secondary" disabled={Boolean(busy)} onClick={() => {
          clearSelection();
          setReplacementFor(null);
        }}>Stop rescheduling</ActionButton>
      </div>}

      <div className="appointment-picker">
        <AppointmentMonthCalendar month={month} currentMonth={currentMonth} today={today} counts={counts} selectedDay={day}
          busy={Boolean(busy)} loading={monthAvailability.loading} error={monthAvailability.error}
          onMonth={changeMonth} onDay={selectDay} onRetry={monthAvailability.reload} />
        <section className="appointment-times" aria-labelledby="appointment-times-title">
          <div className="appointment-times-heading">
            <span className="appointment-times-icon"><Icon name="clock" size={21} /></span>
            <div>
              <h3 id="appointment-times-title" ref={timesHeading} tabIndex={-1}>Available times</h3>
              {day && <p>{dayLabel(day)}</p>}
            </div>
          </div>
          {!day ? <p className="appointment-times-empty">Select an available day on the calendar to see its times.</p> :
            dayAvailability.loading ? <LoadingIndicator label="Loading times for this day" /> :
            dayAvailability.error ? <div className="appointment-calendar-error">
              <p role="alert">{dayAvailability.error}</p>
              <ActionButton type="button" className="secondary" icon="refresh" onClick={dayAvailability.reload}>Retry times</ActionButton>
            </div> :
            !slots.length ? <p className="appointment-times-empty" role="status">No times remain for this day. Choose another available date.</p> :
            <form className="appointment-booking-form" onSubmit={submitAppointment}>
              <fieldset className="appointment-time-options" disabled={Boolean(busy)} aria-labelledby="appointment-times-title">
                {slots.map(slot => <label className="appointment-time-option" key={slot.startAt}>
                  <input type="radio" name="appointment-time" value={slot.startAt} checked={selected === slot.startAt}
                    onChange={() => setSelected(slot.startAt)} />
                  <span><strong>{timeLabel(slot.startAt)}</strong> <small>– {timeLabel(slot.endAt)}</small></span>
                </label>)}
              </fieldset>
              {!replacementFor && <label className="appointment-purpose">Purpose
                <select value={purpose} disabled={Boolean(busy)} onChange={event => setPurpose(event.target.value)}>
                  {purposes.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>}
              <ActionButton className="primary appointment-confirm" icon="check" disabled={Boolean(busy) || !selected}
                loading={busy === 'submit'}>{replacementFor ? 'Confirm reschedule' : 'Confirm appointment'}</ActionButton>
            </form>}
        </section>
      </div>
      {error && <p className="alert error" role="alert">{error}</p>}
      {notice && <p className="alert success" role="status">{notice}</p>}
    </section>

    <section className="my-appointments" aria-labelledby="my-appointments-title">
      <div className="appointment-section-heading">
        <h2 id="my-appointments-title">My appointments</h2>
        <ActionButton type="button" className="secondary" disabled={appointmentList.loading || Boolean(busy)}
          loading={appointmentList.loading && Boolean(appointmentList.data)} onClick={refreshAppointments}>Refresh appointments</ActionButton>
      </div>
      {cancellationFeedback && <p className={`alert ${cancellationFeedback.failed ? 'error' : 'success'}`}
        role={cancellationFeedback.failed ? 'alert' : 'status'}>{cancellationFeedback.message}</p>}
      {appointmentList.error ? <div className="appointment-calendar-error">
        <p role="alert">{appointmentList.error}</p>
        <ActionButton type="button" className="secondary" icon="refresh" onClick={refreshAppointments}>Retry appointments</ActionButton>
      </div> : !appointmentList.data ? <LoadingIndicator label="Loading your appointments" /> : <>
        <h3>Upcoming</h3>
        {upcoming.length ? <ul className="student-appointment-list">{upcoming.map(appointment => (
          <AppointmentCard key={appointment.id} appointment={appointment} upcoming busy={Boolean(busy)}
            onCancel={cancelAppointment} onReschedule={beginReschedule} />
        ))}</ul> : <p className="appointment-empty">You have no upcoming booked appointments.</p>}
        <h3>Past and history</h3>
        {history.length ? <ul className="student-appointment-list">{history.map(appointment => (
          <AppointmentCard key={appointment.id} appointment={appointment} />
        ))}</ul> : <p className="appointment-empty">No past appointments yet.</p>}
      </>}
      <p className="appointment-delivery-help">Check Notifications for confirmations, changes and reminders. Email updates go to your GUC email.</p>
    </section>

    <div className="appointment-google"><GoogleCalendarConnect appointments /></div>
  </section>;
}
