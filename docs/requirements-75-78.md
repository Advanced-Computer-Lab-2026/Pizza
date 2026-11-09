# Requirements 75–78: advising slot assignments

Advisors and Coordinators use **Edit draft schedule** from an advising student's
details. Select a published course offering, choose its groups, and save the
draft. Draft and Reopened schedules are editable until the advising deadline.
Other roles cannot write this workflow.

## Requirement and notes coverage

| Requirement | Implementation |
| --- | --- |
| 75: view available lecture/tutorial/lab slots and remaining capacities | Each component has a selector with group number, calculated remaining/maximum seats, all weekly meeting times, and full/conflict/saved-group labels. Expand group details to compare rooms and maximum/assigned/remaining counts. The API explicitly calculates remaining capacity for lean records. |
| 76: assign slots | Choose component groups and save. All selected weekly meetings are checked for overlaps, including components of the same course. New selections must have a seat. |
| 77: change slots | Choose a different group and save. The old seat is released and the new one acquired in the same transaction. Keeping an already assigned full group does not acquire another seat. |
| 78: remove slots | Use the explicit component removal button or the unassigned selector option, then save. Only that component is cleared and its seat released. The course, its credit hours and the other components are retained. |
| Shared notes for 76–78: prevent overlaps and update capacity atomically | The server validates before saving, holds the shared academic-term lock, applies net seat deltas once per affected offering, checks counter bounds, and commits offerings and schedule together. Failures roll back the entire operation. Real MongoDB tests verify simultaneous final-seat competition and rollback. |

No new assignment is committed by a dropdown change. Pending changes, pending
removals and saved assignments have separate text badges. Counts describe the
last fetched server availability; **Save draft changes** rechecks availability
and is the final authority. A multi-meeting group reserves one seat across all
of its weekly meetings.

## Dependencies and preserved workflows

- **70 → 75 → 76/77:** only eligible published current-term offerings are shown.
  Completed courses, unmet prerequisites, future curriculum semesters and wrong
  seasons are excluded. Students may join the original offering cohort of an
  earlier uncompleted course as they progress, for the same major. A different
  arbitrary semester group is not accepted as a substitute for that cohort.
- **61 → 78:** removing a component does not remove its mandatory course.
  Failed/unattended courses remain mandatory unless an approved removal applies.
- **74:** incomplete Draft schedules can still be saved; this feature does not
  require every component to be assigned merely to save a draft.
- The existing deadline, schedule-status, stale-version, credit-hour,
  prerequisite, mandatory-course and bachelor-companion checks remain in force.
- Administrator offering edits recognize the same progression rule for assigned
  advising students. Normal-student/template cohort matching is unchanged.

## Capacity consistency

`draftSeats.js` aggregates net deltas by offering and saves each offering once in
the caller's transaction. Assignment changes, slot capacities and offering edits
share the academic-term lock. The previous asynchronous seat-count rewrite in
the offering GET routes has been removed: browsing is read-only and returns the
authoritative stored counts with calculated remaining seats. No background read
can overwrite a newer seat allocation.

The implementation does not automatically rewrite existing academic records or
repair historical counter discrepancies. Inconsistent counts block a seat change
with a reload/refresh error rather than allowing negative or excess enrollment.

## UI and nonfunctional criteria

Academic eligibility and permission to add a course are displayed separately.
Eligible non-mandatory offerings stay visible in the course selector with a
disabled “select mandatory courses first” explanation while mandatory courses are
missing. The mandatory section names each blocker and identifies catalogue-season
mismatches or missing eligible offerings. For example, Karim's published ELCT301
is academically eligible, but his unselected CSEN202 is a Spring course during
W2026; selecting MATH103 alone does not satisfy that mandatory requirement.
An eligible removal must be approved through the existing request workflow before
the blocked course can be omitted. The interface does not approve removals or
silently bypass the mandatory-first rule.

The slot controls use the portal's existing type, crimson/gold palette, cards,
buttons and text status badges. The layout groups choices by course and component;
expanded detail cards expose all meetings and capacities without a wide page.
Responsive cards and wrapping controls keep narrow screens within the viewport.
Labels, fieldsets/legends, descriptions and native selects support keyboard use.
Full and conflicting options explain their disabled state in text.

**Refresh seat availability** updates capacities without replacing unsaved choices.
A seat/stale-version rejection refreshes availability and retains the failed
selection for correction. **Cancel changes** restores the loaded draft; **Refresh**
or **Return to student list** asks before discarding unsaved changes. Removed
components explain that their course is kept and the seat is released only on save.
Expired advising terms show a specific closed-deadline message.

## Verification

From `server`:

```powershell
node --test tests/advising-draft-schedule.test.js tests/course-offering-*.test.js tests/scheduling-preferences.test.js tests/schedule-group-assignment.test.js tests/schedule-template-*.test.js
```

All 268 related isolated HTTP tests pass. Coverage includes all three component
types, moves, removals, mandatory-course retention, unchanged full saved groups,
capacity failures, overlap failures, explicit capacity serialization, read-only
offering views and progression-compatible offering edits.

The real MongoDB test is opt-in:

```powershell
$env:RUN_ISOLATED_DB_TEST='1'
node --test tests/advising-slot-integration.test.js
```

It uses `MONGO_URI` solely as the connection address and overrides the database
with a new `pizza_slot_test_<random>` name. It verifies that the database is empty,
places a unique ownership marker, seeds temporary records, runs real transactions,
and drops only that uniquely owned test database in cleanup. Application records
are untouched. The parent test and eight scenarios pass: concurrent last seat,
group moves, failed full-group moves, overlaps, all components, individual removal,
incomplete drafts and rollback after a later offering fails. Transactions require
a MongoDB replica set or sharded deployment, as the existing workflow already does.

From `client`, lint, build, the six capacity/conflict helper tests and the isolated
desktop/mobile browser flow pass:

```powershell
npm.cmd run lint
npm.cmd run build
node --test tests/slotAvailability.test.js
# With bundled Playwright on NODE_PATH and Vite on port 5174, or TEST_BASE_URL set:
node tests/advising-slots-browser.cjs
```

Browser API calls use fixtures. The flow covers capacities, full/conflicting
options, saved full groups, assignment/change/removal, rollback feedback,
cancellation, refresh, both staff roles, mobile overflow and expired terms.
The broader frontend suite retains three pre-existing navigation expectation
failures whose expected menus omit the existing Advising requests item.
