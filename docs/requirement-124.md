# Requirement 124 — Filter schedule activity history

Coordinators and Administrators can filter the global history and an advising student's history by action (Processed or Reopened), start date, end date, or any combination. Dates include the entire selected day in the viewer's local time, matching the displayed timestamp. Clearing the filters restores the original history for the current view.

| Requirement | Relationship to filtering |
| --- | --- |
| 122 — Pending-work dashboard | The sprint lists this as the prerequisite. The dashboard provides workflow context for a Coordinator investigating a student's current status or blocking step. Historical actions can span several workflow states and terms. |
| 123 — Schedule activity history | Supplies the global and student-scoped views, recorded timestamps, and newest-first ordering. Each endpoint returns the complete authorized history for that scope, so the shared view can filter the returned rows locally. |
| 81 and 82 — Process and reopen | Successful schedule transitions supply the Processed and Reopened action values. A reopened schedule retains its earlier processing entries. |
| 1 — GUC login | The authenticated staff role controls access to the underlying history. Selecting or clearing a filter operates within the scope already authorized by the server. |
