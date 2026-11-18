# Read-only review: requirements 116–121

Reviewed the additions through commit `f90f63c` against the supplied milestone
spreadsheet. No changes were made to member 3's feature logic or tests.
All **22 existing tests** for these additions pass after installing the server
dependencies already committed in its package lockfile.

Those tests verify specific behaviors, rather than full requirement coverage.
The following gaps were observed during source review and are left unchanged:

| Requirement | Existing work | Gap observed |
| --- | --- | --- |
| 116 | Google OAuth, encrypted tokens, connection UI and event reconciliation. | `syncGoogleCalendar` relies on `studentCanView`, which can allow a review-ready advising draft; the requirement asks for a processed schedule. `buildDesiredEvents` creates individual dated events, without a recurring-event rule, and does not include instructors. |
| 117 | A shared notification helper and student notification on a slot-change decision. | The other listed student events are not all connected to the helper: swaps, review/processing/reopening, extra-hours/payment/deferred/refund and graduation/exit decisions need their own event hooks. |
| 118 | Academic-standing history, consecutive-term detection, duplicate prevention and email retries. | The actual warning email does not include the required warning about possible termination if probation continues into the following semester. |
| 119 | Advisor notification on assignment and a student's slot-change submission. | Withdrawal does not currently call the notification helper. |
| 120 | A helper finds active Coordinators; slot-change submission calls it. | The required graduation-plan, exit-exam, mandatory-removal, extra-hours and financial-reversal action events are not yet all connected. Plan-submission and exit-request hooks will also need coordination when those actions are implemented. |
| 121 | An hourly worker checks open advising schedules within 24 hours of the deadline and avoids duplicate notifications. | Its notification recipient is the student's user account. The requirement names Advisors and Coordinators as the recipients. |

Primary files inspected: `server/services/googleCalendarSync.js`,
`server/services/notificationService.js`,
`server/services/probationWarningEmail.js`,
`server/services/academicStandingService.js`,
`server/services/advisingDeadlineReminder.js`,
`server/routes/advisingWorkflow.js`,
`server/services/withdrawSlotChangeRequest.js`,
`server/services/decideSlotChangeRequest.js`, calendar routes in `server/app.js`,
and the four corresponding test files.

These are review findings for coordination with member 3, not fixes included in
requirement 103. Live Google OAuth, external calendar synchronization, email
delivery and scheduled reminder operation were not exercised against real accounts.
