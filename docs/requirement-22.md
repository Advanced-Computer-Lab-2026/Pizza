# Requirement 22: create a course offering

This requirement lets an **Administrator** create the delivery of a catalogue
course in an existing academic term, together with its lecture, tutorial and lab
groups. It depends on requirement 16 (academic terms) and 18 (catalogue courses).

For example, **CSEN 501 — Data Base I** is a catalogue course. Offering that course
in **Winter 2026** adds the instructors, eligible majors and semesters, meeting
times, rooms and group capacities for that particular term. The curriculum gives
this course two lecture hours, two tutorial hours and two lab hours per week.

## Use the form

1. Start your existing backend and frontend as usual, and log in as Administrator.
2. Open **Course Catalogue** in the sidebar, then click **Create course offering**.
3. Choose a catalogue course and an academic year/term.
4. Select its instructors. The existing User model has no separate Instructor
   role, so the choices are active GUC staff accounts.
5. Add each eligible major, such as CS and DMET. The semester is not entered again: every
   eligible group uses the selected course's **recommended semester** from the course
   catalogue (requirement 18), shown read-only in the form. CSEN 501 (recommended semester
   5) therefore creates CS / 5 and DMET / 5.
6. Add the lecture, tutorial and lab groups required by the curriculum. Each group
   needs its component type, group number, capacity, and at least one weekly
   meeting with a day, start time, end time and room. You may select a particular
   instructor for a group from the offering's instructors.
7. Use **Add weekly meeting** when the same enrollment group meets more than once
   per week. For example, MATH 103 has four lecture hours and four tutorial hours:
   a lecture group can have two lecture meetings, and a tutorial group can have
   two tutorial meetings. Meetings in a group share one seat count.
8. Click **Create unpublished offering**. The confirmation shows the saved
   groups, assigned-student counts and calculated remaining capacities. Use
   **Back to Course Catalogue** to return to catalogue management.

An initial group of capacity 30 has **0 assigned** and **30 remaining** seats.
Remaining capacity is always `maxCapacity - assignedCount`; it is not a stored
or administrator-editable field.

New offerings are saved as unpublished drafts. Publishing belongs to requirement
27. The existing seat-allocation service already rejects unpublished offerings.
The form's confirmation displays the offering just created. To browse saved
offerings, use **Course Catalogue → View course offerings** through requirement
23; select the same academic term and open the offering's details.

## How the code works

- `client/src/CourseOfferingCreate.jsx` loads form choices, manages eligible groups
  and groups with multiple meetings, and submits the creation request. Its CSS is
  in `CourseOfferingCreate.css`. `App.jsx` adds the Administrator-only creation
  action within Course Catalogue, keeps the catalogue navigation selected during
  creation, and provides a button to return to the catalogue.
- `GET /api/course-offerings/options` returns catalogue courses (with their recommended
  semester), academic terms
  and instructor names/emails for the creation form.
- `POST /api/course-offerings` is protected by the app's existing authentication
  and Administrator authorization. `server/routes/courseOfferings.js` translates
  expected validation failures into clear HTTP responses.
- `server/services/courseOfferings.js` accepts only the relevant input fields,
  validates the data and referenced records, generates slot IDs and saves the
  offering. It sets `assignedCount` to zero and `isPublished` to false even when
  a caller supplies different values. It loads the selected course and fills every eligible
  group's semester with the course's `recommendedSemester`; a different semester, or a course
  without a recommended semester, is rejected with 400. Offering edits (requirement 25) keep
  their existing semester handling.
- The existing `CourseOffering` Mongoose model validates group meetings and
  calculates remaining capacity. Its unique course/term index prevents two
  offerings of the same course in the same term. `server/index.js` waits for that
  index to initialize before serving requests.

Creation now also shares the per-term transaction lock introduced for requirement
25, preventing a concurrent offering edit from validating against an incomplete
creation. MongoDB must support transactions (a replica set or sharded deployment).

Validation rejects missing fields, missing referenced courses/terms, ineligible
instructors, duplicate major/semester pairs, duplicate component/group numbers,
invalid days/times, end times before start times, overlapping meetings within one
group, and negative or fractional capacities. Adjacent meetings are allowed.
Curriculum meeting counts are entered by the Administrator; the workbook is not
automatically imported by this feature. Room/instructor conflicts across distinct
groups or offerings are not checked by this creation feature.

## Verification

From `server`:

```powershell
node --test tests/course-offering-create.test.js
```

The HTTP regression tests cover permissions, validation, multi-meeting groups,
duplicate rejection and system-owned fields. They use real Mongoose document
validation and model doubles for database calls, so they do not write to your
database or replace a live MongoDB integration test.

From `client`:

```powershell
npm.cmd run build
node node_modules/eslint/bin/eslint.js src/CourseOfferingCreate.jsx src/App.jsx
```

The existing `App.jsx` initial-loading effect has a dependency warning. The new
creation component has no lint warnings or errors.

For a manual MongoDB check, create a complete offering in the form, then try
creating the same course in the same term again. The second attempt should show
an error and leave the original offering unchanged. In the saved document, verify
`isPublished: false`, each slot's `assignedCount: 0`, and that `remainingCapacity`
is computed in API JSON rather than stored in MongoDB.
