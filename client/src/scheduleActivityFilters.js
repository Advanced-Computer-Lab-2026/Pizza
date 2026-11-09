export function filterScheduleActivity(entries, { search = '', action, from, through }) {
  const query = search.trim().toLowerCase();
  const start = from ? new Date(from + 'T00:00:00') : null;
  const end = through ? new Date(through + 'T00:00:00') : null;
  // Advance by one local calendar day so daylight-saving changes are included.
  if (end) end.setDate(end.getDate() + 1);
  return entries.filter(entry => {
    if (action && entry.action !== action) return false;
    if (query) {
      const fields = [entry.studentIdSnapshot, entry.actorNameSnapshot, entry.actorEmailSnapshot];
      if (!fields.some(value => value?.toLowerCase().includes(query))) return false;
    }
    const timestamp = Date.parse(entry.createdAt);
    return (!start || timestamp >= start.getTime()) && (!end || timestamp < end.getTime());
  });
}
