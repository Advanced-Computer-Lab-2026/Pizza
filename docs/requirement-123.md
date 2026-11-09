# Requirement 123 — Schedule activity history

Coordinators and Administrators can open **Schedule activity history** in the sidebar to see all recorded advising schedule processing and reopening actions across terms. In **Students**, opening an advising student's details shows the same history scoped to that student. Both views put the newest entry first and display timestamps in the viewer's local time.

| Dependency | How it contributes |
| --- | --- |
| Requirement 1 — GUC login (declared prerequisite) | The authenticated session supplies the reader's role. Both history endpoints enforce Coordinator or Administrator access. |
| Requirement 81 — Process a valid advising schedule | Successful processing writes a Processed activity with the resulting schedule version. |
| Requirement 82 — Reopen a processed advising schedule | Successful reopening writes a Reopened activity with the resulting version and the staff member's reason. |
| Student directory | The detail view passes the selected profile ID to the student-scoped endpoint, which checks that the profile belongs to an advising student. |

The two transitions in `server/services/advisingDraftSchedule.js` save the schedule and its activity in the same transaction. The history reads `ScheduleActivity` snapshots so later profile edits preserve the student ID, staff name, GUC email and role as recorded at the time of the action. Records predating automatic logging appear only if an activity entry exists.

The global endpoint is `GET /api/schedules/activity-history`. The detail view uses `GET /api/schedules/students/:id/activity-history`, where `:id` is the student profile's database ID.
