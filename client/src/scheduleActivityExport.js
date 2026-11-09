function csvField(value) {
  let text = String(value ?? '');
  // Keep spreadsheet applications from evaluating free-text cells as formulas.
  if (/^\s*[=+@-]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function scheduleActivityCsv(entries) {
  const rows = [['Date and time', 'Student ID', 'Action', 'Version', 'Staff member', 'GUC email', 'Role', 'Reopening reason']];
  for (const entry of entries) {
    rows.push([
      new Date(entry.createdAt).toLocaleString(), entry.studentIdSnapshot, entry.action, entry.version,
      entry.actorNameSnapshot, entry.actorEmailSnapshot, entry.actorRoleSnapshot,
      entry.action === 'Reopened' ? entry.reopenReason : ''
    ]);
  }
  return new Blob(['\uFEFF', rows.map(row => row.map(csvField).join(',')).join('\r\n')],
    { type: 'text/csv;charset=utf-8' });
}
