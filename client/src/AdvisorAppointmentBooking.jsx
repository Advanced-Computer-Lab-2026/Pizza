import { useState } from 'react';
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

  async function search(event) {
    event?.preventDefault();
    setLoading(true); setError(''); setNotice(''); setSelected('');
    setSlots([]); setAdvisor(null); setSearched(false);
    try {
      const fromAt = toUtc(from);
      const toAt = toUtc(to);
      if (new Date(toAt) <= new Date(fromAt)) throw new Error('End of search range must be later than its start.');
      const query = new URLSearchParams({ fromAt, toAt });
      const result = await api(`/appointments/my-advisor/slots?${query}`);
      setAdvisor(result.advisor);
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
      await search();
      setNotice(result.message || 'Appointment booked.');
    } catch (err) {
      setError(err.message);
      if (err.status === 409) {
        await search();
        setError(err.message);
      }
    } finally { setBooking(false); }
  }

  return <section className="advisor-appointment-booking" aria-labelledby="appointment-booking-title">
    <header><p className="eyebrow">Advising</p><h1 id="appointment-booking-title">Advisor appointments</h1>
      <p>Browse and book an available time with your assigned Advisor. Times are shown in the Advisor’s timezone.</p></header>
    {error && <p className="alert error" role="alert">{error}</p>}
    {notice && <p className="alert success" role="status">{notice}</p>}
    <form className="appointment-search" onSubmit={search}>
      <label>From (your local time)<input type="datetime-local" required value={from} disabled={loading || booking} onChange={event => setFrom(event.target.value)} /></label>
      <label>Through (your local time)<input type="datetime-local" required value={to} disabled={loading || booking} onChange={event => setTo(event.target.value)} /></label>
      <ActionButton className="primary" disabled={loading || booking} loading={loading}>Find available times</ActionButton>
    </form>
    {loading && <LoadingIndicator label="Finding available appointment times" />}
    {!loading && searched && <>
      {advisor && <p className="appointment-advisor">Assigned Advisor: <strong>{advisor.name}</strong>{advisor.timeZone && <> · {advisor.timeZone}</>}</p>}
      {!slots.length ? <p className="alert info">No available appointments were found in this range.</p> :
        <form onSubmit={book} className="appointment-booking-form">
          <label>Available times<select required value={selected} disabled={booking} onChange={event => setSelected(event.target.value)}>
            <option value="">Choose a time</option>{slots.map(slot => <option key={slot.startAt} value={slot.startAt}>{slotLabel(slot)}</option>)}
          </select></label>
          <label>Purpose<select value={purpose} disabled={booking} onChange={event => setPurpose(event.target.value)}>
            {purposes.map(item => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <ActionButton className="primary" disabled={booking || !selected} loading={booking}>Confirm appointment</ActionButton>
        </form>}
    </>}
  </section>;
}
