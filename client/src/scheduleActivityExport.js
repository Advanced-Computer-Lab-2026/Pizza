import { csvBlob } from './csv.js';

export function scheduleActivityCsv(entries) {
  const rows = [['Date and time', 'Student ID', 'Action', 'Version', 'Staff member', 'GUC email', 'Role', 'Reopening reason']];
  for (const entry of entries) {
    rows.push([
      new Date(entry.createdAt).toLocaleString(), entry.studentIdSnapshot, entry.action, entry.version,
      entry.actorNameSnapshot, entry.actorEmailSnapshot, entry.actorRoleSnapshot,
      entry.action === 'Reopened' ? entry.reopenReason : ''
    ]);
  }
  return csvBlob(rows);
}
