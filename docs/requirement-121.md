# Requirement 121: advising deadline reminders

Source: `CSEN704 - 5 - University Scheduling System Requirements (Project).xlsx`,
**Functional Requirements**, row 122, columns A–G. Requirement 121 names
**Advisor / Coordinator** and asks them to receive reminders before the advising
deadline for assigned schedules that remain open. The adjacent notes cell E122 is
blank. The workbook lists dependency 6, the student list with derived workflow
statuses. These reminders appear in the existing **Notifications** page.

## Behavior

- The worker runs at backend startup and once every hour. It checks each term
  whose advising deadline is strictly in the future and at most 24 hours away.
  The requirement does not prescribe a lead time; this retains the existing
  24-hour policy.
- Creating an academic term or saving its advising deadline also checks that
  term immediately. Editing a deadline does not require restarting the server
  or waiting for the next hourly pass.
- Notifications load automatically for restored sessions, refresh every 30
  seconds while the app is visible, and refresh when the user returns to the
  tab. Loaded older pages and read status are preserved during these updates.
- An active Advisor still in the advising system receives reminders only for
  advising students currently assigned to that Advisor. Advisors' permission to
  view other students does not subscribe them to those students' reminders.
- Every active Coordinator receives reminders for open advising work. The data
  model has no Coordinator-to-student assignment or faculty restrictions, so
  Coordinators have the same global responsibility as the existing staff pages.
- Inactive staff, Advisors removed from the advising system, Students,
  Administrators, and normal-student schedules do not receive these reminders.
- Open stages are **Not Started**, **Draft**, **Reopened**, **Ready for Student
  Review**, **Change Request Pending**, **Pending Approval**, **Awaiting Payment
  Choice**, **Deferred to Next Installment**, and **Ready to Process**. Processed
  schedules are excluded. An advising student without a saved draft is treated
  as Not Started, matching the student list. If no active Advisor is assigned,
  Coordinators receive the reminder and its message explains that gap.
- Each message identifies the student name/ID, term, current status and exact
  deadline in `Africa/Cairo`. This is an in-app reminder; SMTP and Google Calendar
  configuration are not required.
- The unique notification key is per recipient, student, term and deadline.
  Repeated or concurrent workers do not duplicate reminders or reset read state.
  Reassignment lets the new Advisor receive their reminder; changing a deadline
  permits a new reminder for that deadline. A failed delivery is retried on the
  next pass, while other recipients continue receiving their reminders.
- Existing historical notifications remain intact. In particular, student
  reminders created by the previous implementation are not deleted, but this
  implementation creates no new deadline reminders for students.

## Test through the website

1. Restart the backend to load the new service and unique notification index.
   Start the frontend if it is not already running, and open
   `http://localhost:5173`.
2. In a development/test term, use the Administrator's **Academic terms** page to
   set the advising deadline to a future time within the next 24 hours. Record
   its original value so it can be restored after testing. The date-only form
   stores midnight UTC; the reminder displays that instant in Cairo time.
3. Use an advising student assigned to an active Advisor, with an unfinished
   schedule. For the existing sample accounts, `sarah.smith@guc.edu.eg` and
   `hassan.ali@guc.edu.eg` are Advisors and `coordinator@guc.edu.eg` is a
   Coordinator. Use the existing passwords in `TEST_CREDENTIALS.md`; this feature
   does not create accounts or change passwords.
4. From a PowerShell terminal in `server`, preview the recipients first:

   ```powershell
   node scripts/run-advising-deadline-reminders.js --dry-run
   ```

   Expect `dueTerms` above zero and `reminders` listing the assigned Advisor and
   active Coordinators, with student IDs, statuses and deadlines. The preview
   does not write notifications or create indexes. `wouldCreate: 0` is correct
   when all listed reminders already have `alreadyReminded: true`. If `dueTerms`
   is zero, the deadline is past or more than 24 hours away.
5. Run one real pass without waiting for the hourly timer:

   ```powershell
   node scripts/run-advising-deadline-reminders.js
   ```

   This sends the previewed **in-app notifications to the actual staff accounts**
   in the configured application database. Expect `created` above zero, or
   `alreadyReminded` if the startup/hourly worker already sent them.
6. Sign in as the assigned Advisor, open **Notifications**, and click **Refresh**.
   Find **Advising deadline approaching** and verify the correct student, term,
   status and Cairo deadline. Mark it as read. Sign in as Coordinator and verify
   their corresponding reminders. An unrelated Advisor must not get that
   student's reminder; Students must not receive a new one.
   Notifications also arrive automatically within 30 seconds while this page is
   open. Saving another approaching deadline from an Administrator session
   creates fresh reminders for that new deadline immediately; return to the
   Coordinator tab to load them without a server restart.
7. Run the command again. Expect `created: 0` for unchanged data. Refresh the
   Advisor's page: the reminder still appears once and remains read.
8. Negative checks: a Processed schedule, a normal student, a past deadline, and
   a deadline more than 24 hours away must not create reminders. Reassign an
   open test student and run again to check that the new Advisor is notified.
   Existing historical notifications are not removed when a schedule is
   processed. Restore the development deadline after testing.

## Automated checks

From `server`, run the deterministic tests without database access:

```powershell
node --test tests/advising-deadline-reminder.test.js tests/notification-service.test.js
node --test tests/advising-deadline-term-save.test.js
```

For real MongoDB validation, use the opt-in isolated integration test:

```powershell
$env:RUN_ISOLATED_DB_TEST = '1'
node --test tests/advising-deadline-reminder.integration.test.js
Remove-Item Env:RUN_ISOLATED_DB_TEST
```

It uses the configured MongoDB server with a new `pizza_req121_test_*` database,
checks that it is empty, and writes an ownership marker before creating synthetic
staff, students, terms and notifications. It verifies concurrent deduplication,
notification API visibility and mark-as-read authorization, reassignment,
processing, revised deadlines and dry runs. Cleanup removes only the database
with its matching ownership marker. The configured application database is never
used for test records. The database user needs permission to create and remove a
temporary database for this optional check.

From `client`, `node --test tests/notification-feed.test.js` verifies automatic
refresh, restored-session loading, pagination preservation, read-state races,
overlap prevention, cleanup and retry behavior.
