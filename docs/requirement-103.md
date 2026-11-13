# Requirement 103: create a graduation plan

This step implements **103 only** on `gradPlan/notifications`.
Requirements 104–109 and 115 are left for later, separate steps.

## How to try it

1. Sign in as an active Advisor.
2. Open **Advising students**, select a student and choose **Create graduation plan**.
3. Assign every remaining course to an upcoming term. The table shows course
   hours, offering season and prerequisites; per-term totals show the applicable limit.
4. Choose **Create graduation plan**. Invalid plans show specific errors and
   preserve the choices in the form. Successful creation displays the plan reference.
5. **Back to advising details** returns to the student; the original list/search
   stays mounted. Leaving an uncreated plan through this control asks before
   discarding changes.

Creation saves a complete, validated plan with the existing model's `Draft`
status, its creating Advisor and `isPrivateDraft: true`. It does not submit it.
There is no unfinished-save, edit, delete or submission endpoint in this step.

For a realistic demonstration, choose an advising student near graduation.
Administrators must already have configured the next three seasons and published
the required course offerings. A student whose remaining curriculum cannot fit
in these terms should receive validation errors. No seed data is changed.

## Empty planned-term dropdowns: confirmed setup issue

A read-only check of the configured database on **13 November 2026** found
seven academic terms but **zero terms eligible for requirement 103**:

| Existing records | Why they are excluded |
| --- | --- |
| W2024, S2024, SU2024, W2025, S2025 | Their start dates are in the past. |
| W2026 | It started on 1 September 2026, so it is already underway. |
| TEST2028EDITED | It starts on 1 January 2028, beyond the coming-year planning window. |

The same check found **no CourseOffering records at all** for `AS102` or for
the course stored as lowercase `bat101`. Both have catalogue offering season
`Winter`. Their presence in the catalogue does not make them available in a term.
The case difference is not the offering problem: course relationships use IDs.

The options service therefore correctly returns `terms: []`, and the frontend
has no terms to render. An empty planning period also means that no course can
have an eligible published offering. This is a data/configuration blocker,
not an API-response mapping or dropdown-rendering bug. Marking an old term
`isCurrent: true` does not change this feature's date-based selection.

### Configure the missing records through the existing screens

1. Sign in as an **Administrator**, open **Academic terms → Create academic term**,
   and configure the next actual Spring, Summer and Winter occurrences using
   the university's approved dates. Each term needs its year, season, unique code,
   term dates, teaching dates, advising deadline and swap deadline. The start must
   be in the future and before one year from the time the planner is opened.
   Preserve old terms and their historical references.
2. Open **Course catalogue → Create course offering**. For each remaining course,
   choose the intended academic term in its catalogue offering season, and enter
   the real instructors, eligible groups, slots, meetings, rooms and capacities.
   In particular, AS102 and bat101 need an offering in the selected upcoming
   **Winter** term; putting them in Spring/Summer would still fail validation.
3. Where a previous term has an appropriate real offering, **View course offerings
   → Duplicate course offerings** can copy its structure into the target term.
   This cannot copy AS102/bat101 from a term where they have no offering.
4. Review every new/copied offering, resolve conflicts, then open its details and
   select **Publish offering**. Both creation and duplication produce unpublished
   drafts; a draft cannot be used in a graduation plan.
5. Return as an Advisor, reopen the student's graduation planner and choose
   **Refresh academic data**. All three terms should now be listed. A course's
   regular option is enabled only in its matching season with a published offering.

This uses the existing term-management and offering-creation/duplication/publication
features. No change to prerequisite, offering-season or credit-limit logic is
needed. Plan creation still rechecks all those rules, and some students' remaining
curricula may not fit into three terms even after configuration is complete.

### Check the local configuration without modifying data

From a terminal:

```sh
cd /Users/jana/projects/Pizza/server
node scripts/check-graduation-plan-setup.js AS102 BAT101
```

The checker uses the same `server/.env`, current time and term-selection function
as the application. It prints selected/missing seasons, why other terms are
excluded, draft/published offering counts and valid placements for the requested
course codes. Course-code lookup here is case-insensitive; the actual stored code
is printed. No credentials or student details are printed. Automatic collection
and index creation are disabled, and all operations are reads.

After configuration, expect three `selectedTerms`, an empty `missingSeasons`
array, and an upcoming Winter code in each course's `availablePlanningTerms`.
If terms appear but those course arrays remain empty, check their offering term,
publication state and catalogue season.

The repository already has `server/seed.js`, but **do not run it to repair this**:
it deletes existing users, student profiles, courses and terms, then creates only
one old Spring 2024 term. It creates no course offerings. The transcript sample
script adds historical terms; it also does not configure future planning offerings.
Neither is an appropriate replacement for the Administrator setup above.

## Rules checked on the server

- Remaining courses follow the existing academic-history behavior: faculty-wide
  MET and the student's major, excluding recorded passes and processed current
  registrations. A draft registration does not remove a course from the list.
- The planning choices are the next future occurrence of each season, ordered
  by actual start date, with starts within the coming year. A term already underway
  is not a future planning choice. Missing seasons block creation.
- Every remaining course appears exactly once, in a valid planning term.
- Regular placements require a published offering for that exact course and term,
  matching the course's catalogue offering season.
- Prerequisites need a recorded pass or completion in an earlier term. A current
  processed registration can precede a planned course only when its term ends
  before the planned course starts. This does not record that registration as passed.
- Standard/probation credit allowances come from the existing `advisingRules`
  calculation, using the recorded current semester and GPA. Term-specific,
  separately approved extra hours apply only with their approved course set.
  Limits remain capped at 34, with no increase for probation students.
- Planning can use Approved/AwaitingPayment/Paid/Deferred extra-hours approvals.
  It does not activate real schedule hours or bypass the existing settlement flow.
- An existing Approved exit-exam request can replace the single remaining failed
  course it covers. Rejected/Pending requests, another student's approval and
  arbitrary exam flags cannot authorize this exception. Exams do not consume
  taught course hours. Requesting/deciding an exam is outside this step.

The create operation reloads academic data and checks the plan inside the
existing transaction/term-lock mechanism, so stale form data is revalidated.
This uses the same MongoDB replica-set requirement as the other transactional
features. No seats, registrations, payments or notifications are written.

## Files and integration

- `server/services/graduationPlanCreation.js`: planning options, validation and creation.
- `server/routes/graduationPlans.js`: GET `/students/:studentId/options` and POST
  `/students/:studentId`, mounted under `/api/graduation-plans` with existing
  authenticated-Advisor middleware.
- `client/src/GraduationPlanCreate.jsx`: creation form and result.
- `client/src/graduationPlanForm.js`: request construction and displayed credit totals.
- `client/src/GraduationPlanCreate.css`: styles scoped to the new form.

Only two existing source files receive additive integration changes:
`server/app.js` gains the route registration, and
`client/src/AdvisingStudentsView.jsx` gains the creation-screen link.
Member 3's calendar, email, notification and reminder logic is preserved.
The existing untracked root `package-lock.json` is left untouched.

## Verification

From `server`:

```sh
node --test tests/graduation-plan-create.test.js
node --test tests/google-calendar-sync.test.js tests/notification-service.test.js tests/probation-warning.test.js tests/advising-deadline-reminder.test.js
```

From `client`:

```sh
node --test tests/graduationPlanForm.test.js
npx eslint src/GraduationPlanCreate.jsx src/graduationPlanForm.js src/AdvisingStudentsView.jsx
npm run build
```

The tests cover curriculum selection, offering publication and season,
prerequisite ordering, limits, approved-exam exceptions, malformed/forged inputs,
role checks and actual HTTP requests with model doubles. They also verify that
later-requirement endpoints have not been added. Real MongoDB rollback and browser
interaction still need manual verification in the development environment.
