# Requirement 23: view course offerings and their slots

An **Administrator** can list the offerings belonging to an academic term and
select an offering to view its details and all lecture, tutorial and lab groups.
Both unpublished drafts and published offerings are visible to the Administrator.

## Test it in order

1. Start the backend from `server` with `npm.cmd run dev`, and start the frontend
   from `client` with `npm.cmd run dev`. Open the frontend's URL and log in as
   Administrator.
2. If you have not created an offering yet, use **Course Catalogue → Create course
   offering** to create one through requirement 22. Record the academic term you
   selected. Include multiple weekly meetings in a group if the curriculum
   requires them.
3. Open **Course Catalogue → View course offerings**.
4. Select the offering's academic year and term. The list should show its course
   code, name, publication status, instructors, eligible groups and number of
   slots. A newly created offering should be marked **Unpublished draft**.
5. Click **View details**. Check the academic year/term, instructor names/emails,
   eligible major/semester pairs and publication status.
6. Inspect the Lecture, Tutorial and Lab sections. Every group shows its number,
   meeting days, start/end times, rooms, instructors, maximum capacity, assigned
   count and remaining capacity. A new group with capacity 30 has 0 assigned and
   30 remaining. Multiple meetings in one group share one capacity count.
7. Click **Back to term offerings**. The selected term and list remain in place.
8. Select a different academic term. Only that term's offerings should appear.
   A term with no offerings should show **No offerings for this term**.
9. Use **Refresh offerings** or **Refresh details** to reload current saved data.
   Use **Back to Course Catalogue** to return to catalogue management.
10. Log in as a Student, Advisor or Coordinator. These roles should not have the
    **View course offerings** action. The backend also rejects their direct
    requests to these endpoints.

## How the code works

- `client/src/CourseOfferingsView.jsx` loads available academic terms, requests
  offerings for the selected term, and loads a selected offering's details.
  Request effects ignore stale responses when the user changes selection or
  leaves a view. `CourseOfferingsView.css` styles the list and detail sections.
- `client/src/App.jsx` adds **View course offerings** within Course Catalogue.
  The catalogue sidebar item remains selected while browsing offerings.
- `GET /api/course-offerings?term=<termId>` validates the term, confirms it exists,
  and queries only offerings in that term. A valid term with no offerings returns
  an empty list.
- `GET /api/course-offerings/<offeringId>?term=<termId>` loads one offering and
  checks that it belongs to the selected term. Its optional term parameter also
  lets other authorized callers retrieve an offering by ID alone.
- `server/routes/courseOfferings.js` populates the course, academic term, offering
  instructors, group instructors and meeting instructors. Instructor projections
  contain only names/emails, excluding account credentials.
- The existing authentication and Administrator authorization protect both
  endpoints. Invalid IDs return 400, missing records return 404, and unauthorized
  access returns 401 or 403.
- Queries return Mongoose documents rather than lean objects, preserving the
  existing `remainingCapacity` virtual: `maxCapacity - assignedCount`. The UI
  supports both the existing single-meeting slot format and multi-meeting groups.

Viewing a draft does not make it usable for scheduling. The page explains that
unpublished offerings cannot be scheduled; the existing seat-allocation service
checks publication before assigning slots. Publishing remains requirement 27.

## Automated verification

From `server`:

```powershell
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js
```

The combined suites contain 53 tests: 36 for creation and 17 for viewing. The
viewing tests cover term filtering, draft/published visibility, complete slot
details, populated references, calculated seats, legacy slots, empty terms,
permissions, invalid IDs, missing records and selecting an offering in the wrong
term. Database queries use isolated doubles; Mongoose serialization is real.
Browser and live MongoDB checks remain the manual steps above.

From `client`:

```powershell
npm.cmd run build
npm.cmd run lint
```

The build passes and lint reports no errors. `App.jsx` retains its existing
initial-loading-effect dependency warning.
