export function examTimeline(publications, now) {
  if (!Number.isFinite(now)) throw new Error('The examination clock is unavailable. Refresh your timetable.');
  const entries = publications.flatMap(publication => publication.entries.map(entry => {
    const start = Date.parse(entry.startsAt), end = Date.parse(entry.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('A published examination has invalid timing. Refresh your timetable or contact a Coordinator.');
    return { ...entry, key: `${publication.periodId}:${entry.courseId}`, type: publication.type, revision: publication.revision,
      start, end, status: end <= now ? 'Elapsed' : start <= now ? 'In progress' : 'Upcoming' };
  })).sort((a, b) => a.start - b.start || a.end - b.end || a.key.localeCompare(b.key));
  const timeline = entries.map((entry, index) => ({ ...entry, preparationGapMs: index ? entry.start - entries[index - 1].end : null }));
  const elapsed = timeline.filter(entry => entry.status === 'Elapsed').length;
  return { entries: timeline, elapsed, remaining: timeline.length - elapsed,
    next: timeline.find(entry => entry.status === 'Upcoming') || null, active: timeline.filter(entry => entry.status === 'In progress') };
}

export function countdown(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000)), days = Math.floor(seconds / 86400);
  const clock = [Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  return `${days ? `${days}d ` : ''}${clock}`;
}

export function preparationGap(milliseconds) {
  if (milliseconds === null) return 'First examination in this term';
  const minutes = Math.round(Math.abs(milliseconds) / 60000), days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60);
  const duration = `${days ? `${days}d ` : ''}${hours ? `${hours}h ` : ''}${minutes % 60}m`;
  return milliseconds < 0 ? `Overlaps the previous examination by ${duration}` : `${duration} after the previous examination ends`;
}
