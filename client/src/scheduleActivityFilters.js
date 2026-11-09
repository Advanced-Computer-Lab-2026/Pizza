export function filterScheduleActivity(entries, { action, from, through }) {
  const start = from ? new Date(from + 'T00:00:00') : null;
  const end = through ? new Date(through + 'T00:00:00') : null;
  // Advance by one local calendar day so daylight-saving changes are included.
  if (end) end.setDate(end.getDate() + 1);
  return entries.filter(entry => {
    if (action && entry.action !== action) return false;
    const timestamp = Date.parse(entry.createdAt);
    return (!start || timestamp >= start.getTime()) && (!end || timestamp < end.getTime());
  });
}
