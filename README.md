# Pizza

## Advising deadline reminders (requirement 121)

Assigned active Advisors and active Coordinators receive in-app reminders for
open advising work in the 24 hours before the deadline. The backend checks at
startup and hourly, with duplicate protection across workers. Preview recipients
from `server` with `node scripts/run-advising-deadline-reminders.js --dry-run`.
See the [requirement 121 testing guide](docs/requirement-121.md) for the one-off
runner, website checks and isolated database tests.

## Google Calendar (requirement 116)

**Weekly schedule → Google Calendar** shows the connected email. Use **Change
Google account** to choose another account, then **Sync Google Calendar**. The
saved OAuth account determines the destination even if another Google account is
open in the browser. See the [calendar setup and verification guide](docs/requirement-116.md).

## Extra-hours settlement (requirements 90–94)

Advising students open an approved request under **Advising requests → Payment and
settlement** to pay from a sufficient wallet balance, use Stripe test Checkout,
or confirm next-installment deferral. Successful settlement activates approved
eligibility and provides a downloadable receipt or outstanding-charge confirmation.
See the [requirements 90–94 setup and testing guide](docs/requirements-90-94.md)
for Stripe credentials/webhooks, existing student data and the manual test sequence.

## Extra-hours review (requirements 84–88)

Under **Advising requests → Extra hours**, Coordinators search by student ID,
combine Advisor/decision/settlement filters, inspect costs and eligibility, and
approve or reject with a note. Students view their own approved requests.
Approval does not activate hours or courses before settlement. See the
[requirements 84–88 walkthrough](docs/requirements-84-88.md) for existing accounts
and the complete manual test sequence.

## Extra-hours requests (requirement 83)

Advisors use **Advising students → Edit draft schedule → Request academic approval
→ Request extra hours** to specify per-course hours and review itemized pricing
before submission. The server enforces probation, cumulative increases, graduation
plan dates and the 34-hour maximum. See the [requirement 83 walkthrough](docs/requirement-83.md)
for dependency notes, UI behavior, test accounts and verification commands.

## Advising slot assignments (requirements 75–78)

Advisors and Coordinators open an advising student's **Edit draft schedule** page
to view lecture, tutorial and lab groups with calculated remaining seats, meeting
times and rooms. Full or overlapping groups cannot be newly selected; the student's
own saved group remains selectable when full. **Remove lecture/tutorial/lab
assignment** clears just that component and keeps the course in the draft.
Use **Save draft changes** to apply assignments, changes or removals together.
**Refresh seat availability** preserves unsaved choices, and **Cancel changes**
restores the loaded draft. Incomplete drafts remain supported.

Seat changes use MongoDB transactions and the shared term lock. Offering views
are read-only and cannot overwrite assignment counters. See the
[requirements 75–78 walkthrough](docs/requirements-75-78.md) for the requirement
notes, dependency handling and verification, including an opt-in real concurrency
test in a uniquely named temporary database.

## Local development ports

Run `npm.cmd run dev` from `server` and from `client` in separate terminals, then
open **http://localhost:5173**. The frontend uses port 5173 with `strictPort` so it
cannot silently move to another port when an existing frontend occupies 5173.
Stop the previous frontend process before restarting it if the port is busy.

Restart the backend manually after changing server files. To restart the backend
automatically on file changes, run `npm.cmd run dev:watch` from `server`. API
requests can fail briefly while the watched backend restarts.

The backend's default `CLIENT_ORIGIN` is `http://localhost:5173`. A frontend on
another port can load read-only pages, but form submissions will fail with
**Request origin could not be verified** unless `CLIENT_ORIGIN` is explicitly
configured to match. After changing that environment variable, restart the backend.

If a form shows an empty-response error, check that the backend has finished
starting and that `http://localhost:5173/api/message` returns JSON. The frontend
reports empty, interrupted and invalid server responses with readable messages.
Run its API-response regression tests from `client` with `npm.cmd test`.

## Course offering creation (Sprint 1 requirement 22)

Administrators can open **Course Catalogue → Create course offering** to choose an existing course
and term, assign instructors and eligible major/semester groups, and create
lecture, tutorial and lab groups with one or more weekly meetings. Offerings are
saved as unpublished drafts; counts start at zero and remaining seats are computed.

See [the requirement 22 walkthrough](docs/requirement-22.md) for the code explanation,
curriculum example and verification steps.

## Course offering browsing (Sprint 1 requirement 23)

Administrators can open **Course Catalogue → View course offerings**, select an
academic term and inspect any of its published offerings or unpublished drafts.
The details page shows instructors, eligible major/semester groups, publication
status and every lecture, tutorial and lab group's meetings and capacities.
Returning to the term list preserves the term selection.

See [the requirement 23 walkthrough](docs/requirement-23.md) for the code explanation
and ordered testing steps. Run both isolated HTTP suites from `server`:

```sh
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js
```

## Course offering duplication (requirement 24)

Administrators open **Course Catalogue → View course offerings → Duplicate course
offerings**, choose an existing target term and a previous source academic year
and Winter, Spring or Summer season, then preview the batch. The preview shows
copies, existing courses that will be skipped, and room/instructor conflicts.
Copies preserve teaching structures but start unpublished with zero assignments
and newly calculated remaining seats. Review and publish them through the existing
offering details screen. Source/target changes require a fresh preview.

See [the requirement 24 walkthrough](docs/requirement-24.md) for coverage of the
requirement's notes, UI behavior and verification commands.

## Course offering updates (Sprint 1 requirement 25)

Under **Course Catalogue → View course offerings → View details**, Administrators
can choose **Edit offering** or **Edit slot**. Updates preserve assigned counts and
slot IDs, reject capacity reductions below assigned counts, prevent room,
instructor and affected student/template timetable clashes, and reject stale edits.
Creation, offering edits and seat allocation use a shared term lock in MongoDB
transactions, requiring a replica set or sharded deployment.

See [the requirement 25 walkthrough](docs/requirement-25.md) for the code explanation
and ordered tests. Run all offering suites from `server`:

```sh
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js tests/course-offering-update.test.js
```

## Course offering deletion (Sprint 1 requirement 26)

Administrators can use **Delete offering** or **Delete slot** on the offering
details page. Deletion requires confirmation and blocks assigned students,
schedule/template references and stale versions. Group deletion preserves all
other groups; offering deletion preserves the catalogue course. Transactions
use the shared academic-term lock with seat allocation.

See [the requirement 26 walkthrough](docs/requirement-26.md) for the implementation
and manual verification steps. Run its isolated HTTP tests from `server`:

```sh
node --test tests/course-offering-delete.test.js
```

## Advisor assignment (Sprint 1 requirements 14 and 15)

Coordinators can open **Students → View**, select an active advisor and save the
assignment. Only advising students are eligible. Reassignment retains schedules,
requests and graduation plans, closes the prior advisor history entry and records
the new advisor, time and coordinator. Legacy assignments without history are
retained with an unknown original start date.

Advising students see their assigned advisor's name and GUC email under
**My profile**, or **Not assigned** when no advisor has been assigned.

Assignment and history writes use MongoDB transactions, requiring a replica set
(including a single-node replica set) or sharded deployment.

Run the isolated HTTP regression tests from `server`:

```sh
node --test tests/advisor-assignment.test.js
```

These tests use model doubles; they do not replace integration testing against
a MongoDB replica set.

## Student list and workflow status (Sprint 1 requirement 6)

Coordinators and Administrators open **Students** to see every Normal and Advising student
with full name, GUC email, student ID, student type, major, current semester, assigned Advisor
(advising students only), workflow status, blocking step and last update time, 20 per page.
The workflow status is calculated for the current term by `GET /api/students`
(`server/services/studentDirectory.js`), not read from a stored profile field:

- No current-term schedule: **Not Started**.
- Advising students: their schedule's status (Draft, Ready for Student Review, … Processed, Reopened).
- Normal students: **Schedule Assigned** once a schedule is assigned (REQ 30), then the latest
  current-term whole-schedule swap request: Pending → **Swap Request Open**, Approved/Completed →
  **Swap Completed**, Withdrawn → **Swap Withdrawn**, Expired → **Swap Expired**.

The last update is the latest change to the profile, current-term schedule or swap request.
Tests: `node --test tests/student-directory-list.test.js` from `server`.

## Advising student list (Sprint 1 requirement 50)

Advisors can open **Advising students** to see every advising student, including
students assigned to other advisors. Each row shows the student ID, full name,
GUC email, assigned advisor (marked "(you)" for the logged-in advisor), workflow
status, blocking step and last update time. The workflow status is calculated
from the student's current-term schedule (`Not Started` when none exists) rather
than edited manually. The list is served by `GET /api/advising-students`
(Advisor only), 25 students per page ordered by student ID.

Run `node scripts/add-req50-advising-students.js` from `server` to add two sample
advising students without reseeding, then run its isolated HTTP tests:

```sh
node --test tests/advising-students-list.test.js
```

### REQ 51: Search advising students

On **Advising students**, an Advisor can search all advising students (including
those assigned to other advisors) by student ID, full name or GUC email. The
search is case-insensitive, matches part of any of those fields, ignores
surrounding spaces and treats special characters literally; an empty search shows
the full list again. It uses the same endpoint with `?search=` (at most 100
characters) and keeps the student-ID pagination. The tests live in the same file
as REQ 50: `node --test tests/advising-students-list.test.js`.

### REQ 52: Filter advising students

Below the search, Advisors can filter advising students by Advisor, major,
advising reason, schedule status and pending-request type. Filters combine with
each other and with the search, and **Clear filters** removes them all (the search
is kept). Choosing **My assigned students** in the Advisor filter shows only the
logged-in Advisor's students; any other Advisor can still be chosen. Schedule
status is the same current-term workflow status the list shows (`Not Started` when
no schedule exists), and the pending-request filter matches current-term requests
whose status is `Pending`. Options are served by `GET /api/advising-students/filters`
from the models and existing advising-student data; the list accepts `advisor`,
`major`, `advisingReason`, `scheduleStatus` and `pendingRequestType`.

Run `node scripts/add-req52-advising-filters.js` from `server` to add a DMET
advising student with a pending extra-hour request and a pending mandatory-course
removal for Karim Hassan. Tests: `node --test tests/advising-students-list.test.js`.

### REQ 53: Open an advising student's details

In the advising-student list (including search and filter results), selecting a
student's name opens their advising details: student ID, GUC email, major, current
semester, academic standing, advising reasons, assigned advisor, workflow status,
blocking step, last update, current-term pending requests and a link to the weekly
schedule (REQ 31). Any Advisor may open any advising student. **← Back to results**
returns to the same search, filters and loaded rows. Served by
`GET /api/advising-students/:id` (Advisor only; 404 for students that are not
advising students). Tests: `node --test tests/advising-students-list.test.js`.

### REQ 54: View a student's academic history

Advising students open **My academic history**; Advisors open it from an advising student's
details (**View academic history**), and Coordinators from **Students → View** for an advising
student. The page shows the student's advisor, major, GPA, completed hours and current semester,
then three sections:

- **Completed courses**: passed `AcademicHistory` records with grade, credit hours and term (a
  makeup pass replaces an earlier failed attempt). GPA and completed hours are the recorded totals.
- **Current courses**: the courses of the student's *processed* current-term schedule (drafts are
  not registrations, as in REQ 32), with their total credit hours.
- **Remaining courses**: catalogue courses of the student's program (faculty-wide `MET` courses
  plus the student's major) that are neither passed nor currently registered, with credit hours,
  prerequisites, offering season and recommended semester. Failed and unattended courses remain.

Served by `GET /api/academic-history/me` (advising students only) and
`GET /api/academic-history/students/:id` (Advisors and Coordinators; 404 for students that are not
advising students). Administrators and normal students are refused.

Run `node scripts/add-req54-academic-history.js` from `server` to add a sample advising student
with a processed current-term schedule and recorded GPA/hours. Tests:
`node --test tests/academic-history.test.js`.

### REQ 55: Select an attended academic year and view its transcript

The **Transcript** section at the bottom of the academic history (REQ 54, for advising students,
Advisors and Coordinators) offers an **Academic year** selector with only the years the student
attended, newest first. An academic year is the `AcademicTerm` year (one Winter, Spring and Summer
term each), and a year is attended when the student has a graded `AcademicHistory` record in it.
The transcript lists each term of the year in teaching order, with its regular, first-makeup and
second-makeup results where applicable (course code, name, credit hours, grade, result) and the
credit hours earned in that term.

Served by `GET /api/academic-history/me/transcripts[/:year]` (advising students, own only) and
`GET /api/academic-history/students/:id/transcripts[/:year]` (Advisors and Coordinators). A
malformed year is 400; a year the student did not attend is 404.

Run `node scripts/add-req55-transcripts.js` from `server` (after the REQ 54 script) to add past
academic years 2024 and 2025 with graded results for Hana Mostafa, and
`node scripts/add-req55-transcripts.js --remove` to delete exactly that data. While these past
terms exist, the latest of them (`S2025`) is resolved as the current term. Tests:
`node --test tests/academic-transcript.test.js`.

### REQ 56: Download the displayed transcript as a PDF

Below the **Academic year** selector of the transcript (REQ 55), **Download <year> transcript (PDF)**
downloads the transcript currently displayed: the same student, academic year, terms, sittings,
grades, results and earned credit hours, as `transcript-<student ID>-<year>.pdf`. The PDF is
generated on the server from the same transcript data the page shows, using
[`pdfkit`](https://pdfkit.org/) (added to `server`; run `npm install` in `server` after pulling).

Served by `GET /api/academic-history/me/transcripts/:year/pdf` (advising students, own transcript
only) and `GET /api/academic-history/students/:id/transcripts/:year/pdf` (Advisors and
Coordinators), with the same checks as the REQ 55 transcript: 400 for a malformed year, 404 for a
year the student did not attend, and 500 with a readable message if the PDF cannot be generated.
Use the REQ 55 sample data (`node scripts/add-req55-transcripts.js`). Tests:
`node --test tests/academic-transcript-pdf.test.js` from `server`, and `npm.cmd test` from `client`.
