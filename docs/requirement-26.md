# Requirement 26: delete an offering or a group

Requirement 26 allows an Administrator to delete a course offering or one of its
lecture, tutorial or lab slots. The workbook explicitly blocks deletion while
students are assigned. A slot represents one enrollment group, so deleting it
removes all of that group's weekly meetings together.

## Frontend

Open **Course Catalogue -> View course offerings -> select term -> View details**.
The details page now has **Delete offering**, and each group has **Delete slot**.
Both ask for confirmation. Cancel sends no request. Assigned groups have disabled
delete buttons; an offering cannot be deleted if any of its groups has assignments.

Successful group deletion refreshes the details and term list. Offering deletion
returns to the same term's list. Server errors appear on the details page. If
another user changes the offering first, use **Refresh details** before retrying.

## Backend

`server/routes/courseOfferings.js` exposes:

```text
DELETE /api/course-offerings/:id
DELETE /api/course-offerings/:id/slots/:slotId
```

Both require the Administrator session and a JSON body with `expectedVersion`,
using the latest offering `__v` from GET. They return JSON with status 200 on
success. Group deletion also returns the updated offering and increments its
version. Offering deletion removes only the offering; its catalogue course,
academic term and staff accounts remain available.

`server/services/courseOfferingDeletes.js` performs these checks inside a MongoDB
transaction, using the shared academic-term lock from creation/editing/allocation:

1. Validate the expected version and find the offering/group.
2. Reject assigned students with status 409.
3. Reject references from student schedules or standard schedule templates, even
   if the counter is zero. This is an additional integrity check to prevent
   dangling references; the workbook's explicit restriction is assigned students.
4. Delete the selected group and save with optimistic concurrency, or delete the
   whole offering with a version-guarded database filter.

Group reference checks match the offering and slot within the same course entry.
Assignments on another group do not block deletion of an unused group. The last
unused group may be removed; this leaves the offering with no groups. Deletion
does not change publication status. This implementation does not cancel requests
or rewrite schedules/templates automatically.

Invalid IDs/body return 400; missing records return 404; references, assignments
or stale versions return 409. Writes require MongoDB transaction support. Future
services that assign schedules/templates must take the same term lock within
their transaction to preserve the concurrency guarantee.

## Manual verification

Use a disposable offering. No Postman collection or environment file is needed.
Log in as Administrator and retain the session cookie. For DELETE requests add
`Content-Type: application/json` and `X-Requested-With: GUC-Portal`.

1. GET the offering and note its current `__v`, offering ID and a group's `slotId`.
2. Send a slot DELETE with `{"expectedVersion": <current version>}`. Expect 200,
   that group removed, other groups unchanged, and an incremented version.
3. GET again to confirm persistence. Repeat the old DELETE with the new version:
   expect 404 because that group no longer exists.
4. Use the old version to delete the offering: expect 409. Use the current version
   to delete the unused offering: expect 200. Its subsequent detail GET returns 404
   and the term list no longer includes it. The catalogue course still exists.
5. In the browser, verify Cancel preserves data, confirmation deletes the selected
   record, and the selected term is retained after whole-offering deletion.
6. A test group with actual assigned students must be rejected by the API with 409;
   the frontend buttons are disabled. Without assigned test data, this live case
   remains unverified. Do not invent assignment counts in DELETE bodies.

## Validation performed

33 isolated HTTP tests cover successful deletion, assignment/reference guards,
other groups, last-group deletion, versions, retry revalidation, permissions,
origin protection, missing/invalid data and transaction errors. All 129 offering
tests pass, and the frontend production build succeeds. Lint has no errors and
the existing App.jsx `loadAcademicTerms` dependency warning. Persistence and
transactions in these HTTP tests use doubles; live Postman/browser verification
remains a separate check. No existing database offerings were deleted during
implementation.

Run the offering tests from `server`:

```powershell
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js tests/course-offering-update.test.js tests/course-offering-delete.test.js
```
