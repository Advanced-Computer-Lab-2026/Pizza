# Requirement 24: duplicate course offerings

Administrators can copy all offerings from a previous Winter, Spring or Summer
term into an existing later academic term. Both published and unpublished source
offerings are included. The source term can be an earlier season of the same
academic year; term start dates establish ordering.

## Use the feature

1. Log in as Administrator and open **Course Catalogue → View course offerings**.
2. Choose **Duplicate course offerings**. If a term is already selected in the
   browser, it is used as the initial target.
3. Select the target academic term, source academic year and source season.
4. Choose **Preview duplication**. Review the counts, per-course copy/skip status,
   instructor/eligible-group summaries, expandable meetings/capacities and conflicts.
5. Choose **Create N unpublished drafts**. This creates the batch in one database
   transaction. A changed source/target requires a fresh preview.
6. Choose **Review target offerings**. Open each copied offering to review/edit
   its meetings, rooms and instructors, then publish through the existing controls.

**Cancel** and **Back to course offerings** preserve the original list term and
filters. Empty sources and all-skipped batches explain why creation is disabled.
Failed or interrupted requests keep the source/target selection and require a new
preview; the client never automatically replays a write.

If an offering refers to a deleted catalogue course, the preview identifies that
source offering as **Unavailable · excluded**, displays its offering ID and
explains why it cannot be copied. The valid offerings remain available. A separate
unavailable count is shown before creation and in the result; no invalid offering
is created and no source records are deleted or repaired automatically. The selected
source label includes the term code (for example, **2026 Winter (W2026)**).

## Requirement and notes coverage

| Workbook instruction | Result |
| --- | --- |
| Select source academic year and season, and an existing target | Explicit selectors; server validates both IDs, supported seasons and chronology |
| Copy courses, instructors and eligible major/semester groups | Preserve their existing references and values; no reinterpretation of curriculum groups |
| Copy lecture/tutorial/lab structure, days, times, rooms and maxima | Preserve component/group numbers and every weekly meeting, including legacy single-meeting groups |
| Every copy is an unpublished draft | Publication is forced to false; source publication is ignored |
| Exclude students, counts, assignments, requests and history | Explicit allowlist; no schedule, request or activity-history copies; assigned counts reset to zero |
| Recalculate remaining seats | Existing slot virtual computes maximum capacity minus zero; no remaining-capacity value is copied |
| Skip courses already in target | Skip regardless of target publication; preserve existing records and assignments; unique course/term index remains authoritative |
| Flag room or instructor conflicts | Flag overlapping rooms and effective instructors within copied groups, between copies and against existing target offerings; adjacent times and different days do not clash |
| Review and publish before scheduling | Preview/result warnings and target-review navigation; existing scheduling rules exclude unpublished offerings |

New offering, subdocument and slot IDs are generated. The source remains unchanged.
The operation uses the shared source/target term locks and a preview fingerprint
that is revalidated inside the transaction. Failure rolls back the entire batch.
MongoDB must support transactions, as the existing offering edit workflow requires.

## Frontend and nonfunctional criteria

The screen uses the existing typography, colors, cards, buttons and badges. Its
three visible stages organize selection, preview and draft review. Required fields,
disabled actions with explanations, busy/status/error feedback and per-course
conflict descriptions guide error recovery. Explicit Back/Cancel/Review actions
make navigation reversible without the browser Back button. Labels, semantic
tables, expandable details, focusable report headings and horizontally scrollable
table regions support keyboard use. Fields and summaries stack on narrow screens;
the tables scroll inside their cards. Existing offering creation, browsing,
editing, deletion and publication screens are retained.

## Verification

From `server`:

```powershell
node --test tests/course-offering-*.test.js
```

All 183 offering HTTP tests pass, including 27 duplication tests. Tests cover
all source seasons, copied fields, fresh IDs, reset counts, skipped records,
conflicts, stale previews, rollback, access control, origin checks and invalid
input, unavailable catalogue records and valid-only copying. Persistence doubles use real Mongoose document validation; these are not a
live MongoDB transaction/load test.

From `client`:

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd test
# With the bundled Playwright package available on NODE_PATH and an isolated
# Vite server on port 5174 (or TEST_BASE_URL pointing to a development server):
node tests/offering-duplicate-browser.cjs
```

Lint, build and the isolated desktop/mobile browser flow pass. Browser API calls
are intercepted with fixtures, including the create action; live records are
never duplicated during visual QA. The general frontend suite has 30 passing
tests and three pre-existing navigation expectation failures: its fixtures omit
the existing `advisingRequests` menu item. This feature does not change navigation
permissions or those expectations.
