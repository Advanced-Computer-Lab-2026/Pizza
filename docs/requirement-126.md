# Requirement 126 — Export displayed schedule activity history

Coordinators and Administrators can select **Export displayed history (CSV)** above either history table when it contains rows. The UTF-8 CSV includes the displayed local date and time, student ID, action, version, staff name, GUC email, role, and applicable reopening reason. Staff names and emails have separate columns. The student-specific filename includes the student's recorded ID.

| Requirement | Role in the export |
| --- | --- |
| 122 — Pending-work dashboard | The sprint lists this as the prerequisite. A Coordinator investigating a workflow status or blocking step can use the history to retrieve the relevant processing and reopening records. |
| 123 — Schedule activity history | Supplies the authorized global or student-specific rows and their newest-first order. The download uses the same rows currently rendered by the table. |
| 124 and 125 — Filters and search | Action, date range, and student ID or staff search determine which rows reach the table and the CSV. Clearing these controls restores the full export for the current view. |
| 81 and 82 — Process and reopen | The transitions record the version, timestamp, staff identity and, for reopening, the reason used in the export. |
| 1 — GUC login | The authenticated history endpoints enforce the Coordinator and Administrator roles before the browser receives the records. Exporting reuses those records locally. |
