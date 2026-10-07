# Requirement 25: update an offering or a slot

Administrators can edit an offering and its existing lecture, tutorial and lab
groups under **Course Catalogue → View course offerings → View details**.
The offering details page provides **Edit offering**, plus **Edit slot** for each
group. Both reuse the creation form's controls and validation feedback.

## Test the feature in order

1. Start the backend and frontend, open `http://localhost:5173`, and log in as
   Administrator. Use an offering you created through requirement 22.
2. Open **Course Catalogue → View course offerings**, select its term and click
   **View details**.
3. Click **Edit slot** beside a lecture group. Increase its capacity from 30 to
   40, then click **Save changes**. Confirm the saved maximum is 40, the assigned
   count is unchanged, and remaining seats equal maximum minus assigned.
4. Edit a group's day, times and room to an unused combination. Save and verify
   the changes in the details page and after refreshing it. Multiple meetings in
   one group retain a single shared seat count.
5. Click **Edit offering** to update instructors and eligible major/semester
   groups. Existing group and meeting instructor overrides must belong to the
   offering's instructors. Removing an instructor in the form clears that
   instructor's overrides so you can choose a replacement.
6. Test a conflicting edit by selecting the same day/time and room as another
   group in this term. The backend should reject it and leave the saved offering
   unchanged. A shared instructor also causes a conflict even when rooms differ.
7. If your database already has assigned students, try lowering capacity below
   the displayed assigned count. The form's minimum blocks it; the backend also
   checks the latest count and rejects an invalid direct API request. A capacity
   equal to the assigned count is allowed and gives zero remaining seats.
8. Open the same offering's editor in two browser tabs. Save a change in the first
   tab, then save the older form in the second. The second should report that the
   offering changed. **Reload latest offering** discards that outdated editor and
   loads current details for another edit.
9. **Cancel editing** returns to the details page. **Reset changes** restores the
   values loaded when the editor opened. **Back to term offerings** preserves the
   selected term; **Back to Course Catalogue** returns to the catalogue.

Do not manually reset assigned counts to test this feature on real student data.
The isolated automated tests already cover assigned-count and schedule conflicts.

## What can change

- Offering instructors and eligible major/semester groups.
- Course/term for an offering that has no assigned students and is not referenced
  by a student schedule or standard schedule template. Referenced offerings must
  retain their course and term, and the target course/term cannot already have an
  offering.
- Existing group numbers, capacities, instructors and weekly meetings, including
  a meeting-specific instructor override.
- Component type only when the group has no assigned students or schedule/template
  references, and the resulting component/group number remains unique.

Assigned-student counts, remaining capacity and slot IDs are system-controlled.
Deleting a group/offering is requirement 26; publishing/unpublishing is requirement
27. This editor preserves the current publication state and rejects attempts to
change it through the update API.

## How the implementation works

- `client/src/CourseOfferingCreate.jsx` now supports creation, full-offering edits
  and single-slot edits. It loads saved values, shows assigned counts, uses those
  counts as capacity minimums and submits the offering's loaded version.
- `client/src/CourseOfferingsView.jsx` opens the editors, displays the updated
  details after a successful save and refreshes the selected term's list.
- `PATCH /api/course-offerings/:id` updates offering metadata and optionally its
  complete set of existing groups. `PATCH /api/course-offerings/:id/slots/:slotId`
  updates one group. Both are restricted to Administrators and require
  `expectedVersion`, using the offering's `__v` value from the GET response.
- `server/services/courseOfferingUpdates.js` validates input and references,
  preserves group IDs/counts, checks capacity and conflicts, then saves once.
  Resource conflicts cover rooms and effective instructors in the same term,
  including unpublished drafts. A meeting instructor overrides the group
  instructor; otherwise the offering instructors apply.
- For timetable edits, affected student schedules and standard schedule templates
  are checked against the proposed meetings. Eligibility edits cannot exclude
  students or templates already using the offering.
- Capacity-only edits do not change meeting times/resources, so unrelated
  pre-existing timetable conflicts do not block those edits. Timetable/resource
  edits validate the resulting offering against current records.
- Mongoose optimistic concurrency prevents stale saves. MongoDB transactions and
  `server/services/schedulingLock.js` serialize edits, creation and seat allocation
  per term. A failed validation rolls back the transaction. The term's internal
  `schedulingRevision` field is not an academic value or user-editable field.

These writes require a MongoDB replica set (including a single-node replica set)
or a sharded deployment. The current configured database was checked read-only
and reported replica-set transaction support. Future services that modify
schedule/template assignments should use the same term lock inside a transaction.

## Automated checks

From `server`:

```powershell
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js tests/course-offering-update.test.js
```

The 96 tests cover creation, viewing and updating. The 43 update tests include
capacity bounds, unchanged assignment IDs/counts, multiple meetings, room and
instructor conflicts, student/template conflicts, permissions, invalid input,
stale versions, transaction retry behavior, eligibility and relinking rules.
They use model/transaction doubles and real Mongoose validation; they do not
replace live browser tests or simultaneous transactions against MongoDB.

From `client`:

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run lint
```

The 15 API-response tests pass, the production build succeeds, and lint has no
errors with the existing `App.jsx` effect-dependency warning.
