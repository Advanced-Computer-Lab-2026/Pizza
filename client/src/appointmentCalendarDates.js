const zone = 'Africa/Cairo';
const cairoDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'
});
const calendarMonth = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const calendarDay = new Intl.DateTimeFormat('en', {
  timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric'
});
const slotClock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeStyle: 'short' });

export function cairoDate(value) {
  const { year, month, day } = Object.fromEntries(
    cairoDay.formatToParts(new Date(value)).map(({ type, value: part }) => [type, part])
  );
  return `${year}-${month}-${day}`;
}
const utcDate = date => new Date(`${date}T00:00:00Z`);
const dateKey = date => date.toISOString().slice(0, 10);
export const monthStart = date => `${date.slice(0, 7)}-01`;
export const monthLabel = date => calendarMonth.format(utcDate(date));
export const dayLabel = date => calendarDay.format(utcDate(date));
export const timeLabel = value => slotClock.format(new Date(value));

export function moveMonth(first, delta) {
  const date = utcDate(first);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return dateKey(date);
}

export function monthDays(first) {
  const month = first.slice(0, 7);
  const date = utcDate(first);
  const days = Array.from({ length: (date.getUTCDay() + 6) % 7 }, () => null);
  while (dateKey(date).startsWith(month)) {
    days.push(dateKey(date));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}
