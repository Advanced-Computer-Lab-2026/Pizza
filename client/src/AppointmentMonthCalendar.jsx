import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import LoadingIndicator from './ui/LoadingIndicator';
import { dayLabel, monthDays, monthLabel, moveMonth } from './appointmentCalendarDates';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function AppointmentMonthCalendar({
  month, currentMonth, today, counts, selectedDay, busy, loading, error, onMonth, onDay, onRetry
}) {
  const label = monthLabel(month);

  return <section className="appointment-month" aria-labelledby="appointment-month-label" aria-busy={loading}>
    <div className="appointment-month-toolbar">
      <h3 id="appointment-month-label" aria-live="polite">{label}</h3>
      <div className="appointment-month-controls">
        <ActionButton type="button" className="secondary appointment-month-reset" disabled={busy || month === currentMonth}
          onClick={() => onMonth(currentMonth)}>This month</ActionButton>
        <ActionButton type="button" className="secondary appointment-month-arrow" aria-label="Previous month"
          disabled={busy || month === currentMonth} onClick={() => onMonth(moveMonth(month, -1))}>
          <Icon name="chevron" className="appointment-month-previous" />
        </ActionButton>
        <ActionButton type="button" className="secondary appointment-month-arrow" aria-label="Next month"
          disabled={busy} onClick={() => onMonth(moveMonth(month, 1))}><Icon name="chevron" /></ActionButton>
      </div>
    </div>

    <div className="appointment-calendar-grid">
      {weekdays.map(day => <span className="appointment-weekday" key={day}>{day}</span>)}
      {monthDays(month).map((date, index) => {
        if (!date) return <span key={`blank-${index}`} aria-hidden="true" />;
        const count = counts.get(date) || 0;
        const available = !loading && !error && count > 0;
        const status = loading || error ? '' : available ? `, ${count} available ${count === 1 ? 'time' : 'times'}` : ', no available times';
        return <button type="button" key={date} className="appointment-calendar-day"
          data-available={available} disabled={busy || !available} aria-current={date === today ? 'date' : undefined}
          aria-pressed={selectedDay === date} aria-label={dayLabel(date) + status} onClick={() => onDay(date)}>
          <time dateTime={date}>{Number(date.slice(-2))}</time>
          {available && <span className="appointment-available-dot" aria-hidden="true" />}
        </button>;
      })}
    </div>

    {loading ? <LoadingIndicator label="Checking available days" /> : error ?
      <div className="appointment-calendar-error">
        <p role="alert">{error}</p>
        <ActionButton type="button" className="secondary" icon="refresh" onClick={onRetry}>Retry calendar</ActionButton>
      </div> : counts.size ?
        <p className="appointment-calendar-legend"><span className="appointment-available-dot" aria-hidden="true" /> Available day</p> :
        <p className="appointment-calendar-legend" role="status">No available times this month.</p>}
  </section>;
}
