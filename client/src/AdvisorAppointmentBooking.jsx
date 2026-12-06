import { useEffect, useState } from 'react';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import { api } from './api';
import './AdvisorAppointmentBooking.css';

const purposes = ['Schedule Review', 'Extra Hours', 'Graduation Plan', 'Other'];

function toUtc(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Choose a valid start and end time.');
  return date.toISOString();
}

function slotLabel(slot) {
  return `${slot.localStart.replace('T', ' ')} (UTC${slot.localOffset}, ${slot.timeZone})`;
}

function appointmentLabel(appointment) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium', timeStyle: 'short', timeZone: appointment.timeZoneAtBooking, timeZoneName: 'shortOffset'
    }).format(new Date(appointment.startAt));
  } catch {
    return new Date(appointment.startAt).toLocaleString();
  }
}

function AppointmentCard({ appointment, busy, onCancel, onReschedule }) {
  return <li className="student-appointment-card">
    <div className="student-appointment-details">
      <strong>{appointmentLabel(appointment)}</strong>
      <span>{appointment.advisor?.name || 'Advisor unavailable'}</span>
      <span>{appointment.purpose} · {appointment.durationMinutes} minutes</span>
      <span className={`appointment-status status-${appointment.status.toLowerCase()}`}>{appointment.status}</span>
    </div>
    {appointment.status === 'Booked' && new Date(appointment.startAt) > new Date() &&
      <div className="student-appointment-actions">
        <ActionButton type="button" className="secondary" disabled={busy} onClick={() => onReschedule(appointment.id)}>Reschedule</ActionButton>
        <ActionButton type="button" className="danger" disabled={busy} loading={busy} onClick={() => onCancel(appointment)}>Cancel appointment</ActionButton>
      </div>}
  </li>;
}

export default function AdvisorAppointmentBooking() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [purpose, setPurpose] = useState(purposes[0]);
  const [advisor, setAdvisor] = useState(null);
  const [slots, setSlots] = useState([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(false);
  const [booking, setBooking] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [appointments, setAppointments] = useState([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(true);
  const [now, setNow] = useState(null);
  const [appointmentsError, setAppointmentsError] = useState('');
  const [workingId, setWorkingId] = useState('');
  const [reschedulingId, setReschedulingId] = useState('');

  async function refreshAppointments() {
    setAppointmentsLoading(true);
    setAppointmentsError('');
    try {
      const result = await api('/appointments/mine', { readOnly: true });
      setAppointments(result.appointments || []);
      setNow(Date.now());
    } catch (err) {
      setAppointmentsError(err.message);
    } finally {
      setAppointmentsLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    api('/appointments/mine', { readOnly: true })
      .then(result => {
        if (!active) return;
        setAppointments(result.appointments || []);
        setNow(Date.now());
      })
      .catch(err => { if (active) setAppointmentsError(err.message); })
      .finally(() => { if (active) setAppointmentsLoading(false); });
    return () => { active = false; };
  }, []);

  async function search(event, rescheduleId = reschedulingId) {
    event?.preventDefault();
    setLoading(true); setError(''); setNotice(''); setSelected('');
    setSlots([]); setAdvisor(null); setSearched(false);
    try {
      const fromAt = toUtc(from);
      const toAt = toUtc(to);
      if (new Date(toAt) <= new Date(fromAt)) throw new Error('End of search range must be later than its start.');
      const query = new URLSearchParams({ fromAt, toAt });
      const endpoint = rescheduleId
        ? `/appointments/${encodeURIComponent(rescheduleId)}/reschedule-slots?${query}`
        : `/appointments/my-advisor/slots?${query}`;
      const result = await api(endpoint);
      setAdvisor(rescheduleId ? { ...result.advisor, durationMinutes: result.durationMinutes } : result.advisor);
      setSlots(result.slots || []);
      setSearched(true);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function book(event) {
    event.preventDefault();
    const slot = slots.find(item => item.startAt === selected);
    if (!slot || !window.confirm(`Book ${slotLabel(slot)} with ${advisor?.name || 'your Advisor'}?`)) return;
    setBooking(true); setError(''); setNotice('');
    try {
      const result = await api('/appointments', { method: 'POST', body: { startAt: slot.startAt, purpose } });
      await Promise.all([refreshAppointments(), search()]);
      setNotice(result.message || 'Appointment booked.');
    } catch (err) {
      setError(err.message);
      if (err.status === 409) {
        await search();
        setError(err.message);
      }
    } finally { setBooking(false); }
  }

  async function cancel(appointment) {
    if (!window.confirm(`Cancel your appointment with ${appointment.advisor?.name || 'your Advisor'} on ${appointmentLabel(appointment)}?`)) return;
    setWorkingId(appointment.id); setError(''); setNotice(''); setReschedulingId('');
    try {
      const result = await api(`/appointments/${encodeURIComponent(appointment.id)}/cancel`, { method: 'POST', body: {} });
      await Promise.all([refreshAppointments(), searched ? search(undefined, '') : Promise.resolve()]);
      setNotice(result.message || 'Appointment cancelled.');
    } catch (err) {
      setError(err.message);
      if (err.status === 409) {
        await Promise.all([refreshAppointments(), searched ? search(undefined, '') : Promise.resolve()]);
        setError(err.message);
      }
    } finally { setWorkingId(''); }
  }

  function beginReschedule(appointmentId) {
    setReschedulingId(appointmentId);
    setSelected('');
    setSlots([]);
    setAdvisor(null);
    setSearched(false);
    setError('');
    setNotice('Choose a search range, find a time, then confirm the reschedule.');
  }

  async function reschedule(event) {
    event.preventDefault();
    const slot = slots.find(item => item.startAt === selected);
    if (!reschedulingId || !slot || !window.confirm(`Reschedule this appointment with ${advisor?.name || 'the original Advisor'} to ${slotLabel(slot)}?`)) return;
    const appointmentId = reschedulingId;
    setWorkingId(appointmentId); setError(''); setNotice('');
    try {
      const result = await api(`/appointments/${encodeURIComponent(appointmentId)}/reschedule`, {
        method: 'POST', body: { startAt: slot.startAt }
      });
      setReschedulingId('');
      await Promise.all([refreshAppointments(), search(undefined, '')]);
      setNotice(result.message || 'Appointment rescheduled.');
    } catch (err) {
      setError(err.message);
      if (err.status === 409) {
        await Promise.all([refreshAppointments(), search(undefined, appointmentId)]);
        setError(err.message);
      }
    } finally { setWorkingId(''); }
  }

  const upcoming = appointments.filter(item => item.status === 'Booked' && (!now || new Date(item.startAt).getTime() >= now));
  const history = appointments.filter(item => !upcoming.includes(item));
  const operationBusy = Boolean(workingId);

  return <section className="advisor-appointment-booking" aria-labelledby="appointment-booking-title">
    <header><p className="eyebrow">Advising</p><h1 id="appointment-booking-title">Advisor appointments</h1>
      <p>Browse and book an available time with your assigned Advisor. Times are shown in the Advisor’s timezone.</p></header>

    <section className="my-appointments" aria-labelledby="my-appointments-title">
      <div className="appointment-section-heading"><h2 id="my-appointments-title">My appointments</h2>
        <ActionButton type="button" className="secondary" disabled={appointmentsLoading || operationBusy} loading={appointmentsLoading} onClick={refreshAppointments}>Refresh appointments</ActionButton>
      </div>
      {appointmentsError && <div className="alert error" role="alert">{appointmentsError} <button type="button" onClick={refreshAppointments}>Retry</button></div>}
      {appointmentsLoading ? <LoadingIndicator label="Loading your appointments" /> : !appointmentsError && <>
        <h3>Upcoming</h3>
        {!upcoming.length ? <p className="appointment-empty" role="status">You have no upcoming booked appointments.</p> :
          <ul className="student-appointment-list">{upcoming.map(item => <AppointmentCard key={item.id} appointment={item} busy={operationBusy || loading || booking} onCancel={cancel} onReschedule={beginReschedule} />)}</ul>}
        <h3>Past and history</h3>
        {!history.length ? <p className="appointment-empty" role="status">No past appointments yet.</p> :
          <ul className="student-appointment-list">{history.map(item => <AppointmentCard key={item.id} appointment={item} busy={operationBusy || loading || booking} onCancel={cancel} onReschedule={beginReschedule} />)}</ul>}
      </>}
    </section>

    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    {reschedulingId && <p className="alert info" role="status">Choose a replacement slot for your selected appointment. The original appointment remains booked unless the replacement succeeds.</p>}
    <form className="appointment-search" onSubmit={search}>
      <label>From (your local time)<input type="datetime-local" required value={from} disabled={loading || booking || operationBusy} onChange={event => setFrom(event.target.value)} /></label>
      <label>Through (your local time)<input type="datetime-local" required value={to} disabled={loading || booking || operationBusy} onChange={event => setTo(event.target.value)} /></label>
      <ActionButton className="primary" disabled={loading || booking || operationBusy} loading={loading}>Find available times</ActionButton>
      {reschedulingId && <ActionButton type="button" className="secondary" disabled={operationBusy || loading} onClick={() => {
        setReschedulingId(''); setSelected(''); setSlots([]); setAdvisor(null); setSearched(false); setNotice('');
      }}>Stop rescheduling</ActionButton>}
    </form>
    {loading && <LoadingIndicator label="Finding available appointment times" />}
    {!loading && searched && <>
      {advisor && <p className="appointment-advisor">{reschedulingId ? 'Original Advisor for this appointment:' : 'Assigned Advisor:'} <strong>{advisor.name}</strong>{advisor.timeZone && <> · {advisor.timeZone}</>}{reschedulingId && advisor.durationMinutes && <> · {advisor.durationMinutes}-minute appointment</>}</p>}
      {!slots.length ? <p className="alert info">No available appointments were found in this range.</p> :
        <form onSubmit={reschedulingId ? reschedule : book} className="appointment-booking-form">
          <label>Available times<select required value={selected} disabled={booking || operationBusy} onChange={event => setSelected(event.target.value)}>
            <option value="">Choose a time</option>{slots.map(slot => <option key={slot.startAt} value={slot.startAt}>{slotLabel(slot)}</option>)}
          </select></label>
          {!reschedulingId && <label>Purpose<select value={purpose} disabled={booking || operationBusy} onChange={event => setPurpose(event.target.value)}>
            {purposes.map(item => <option key={item} value={item}>{item}</option>)}
          </select></label>}
          <ActionButton className="primary" disabled={booking || operationBusy || !selected} loading={booking || operationBusy}>
            {reschedulingId ? 'Confirm reschedule' : 'Confirm appointment'}
          </ActionButton>
        </form>}
    </>}
  </section>;
}
