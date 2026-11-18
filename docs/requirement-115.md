# Requirement 115: view my exit-exam status and Coordinator response

An Advising Student can now open **My exit-exam requests** from the sidebar to
view requests submitted for them by an Advisor. The page is read-only and shows
the failed course, status, exact Coordinator response, submission date, Advisor's
explanation and decision date/Coordinator where recorded. **View details** opens
the full record; explicit return, pagination and refresh actions are available.

A Pending request with no response says **Awaiting the Coordinator's decision**.
An older decided request without a saved note says that no response was recorded;
the page does not invent a response or describe an Approved/Rejected request as
still pending. Deleted course or staff references do not hide a recorded decision.
An empty history is displayed as an empty state.

## Access and privacy

- The backend derives the StudentProfile from the authenticated user and requires
  `studentType: Advising`. The browser cannot choose a student/user ID.
- Both list and detail queries include that student's profile ID and use the
  existing ExitExam request discriminator. Another student's request and a missing
  request both return 404. Other request types cannot be fetched here.
- Normal students, staff, inactive users and signed-out users are refused.
- Responses contain only the display fields. They exclude private graduation
  plans, internal remarks, version counters and staff account credentials.
- The API has GET routes only. There are no student submit, update, withdraw,
  approve, reject or delete actions. Existing staff exit-exam routes and their
  Advisor/Coordinator permissions remain unchanged.
- Results are newest first, 25 per page, with `Cache-Control: no-store`.
  Unknown query parameters and malformed IDs/pages are rejected.

## Files and endpoints

- `server/services/studentExitExams.js`: session-derived ownership and safe output.
- `server/routes/studentExitExams.js`: the new read-only student router.
- `client/src/StudentExitExamRequests.jsx`: student list/detail view.
- `client/src/studentExitExamView.js`: accurate response/date display helpers.
- `server/app.js`: one added authenticated Student-only API mount.
- `client/src/workspaceNavigation.js` and `client/src/App.jsx`: the advising-only
  **My exit-exam requests** page registration.

| Method | Endpoint | Result |
| --- | --- | --- |
| GET | `/api/my-exit-exams[?page=1]` | The signed-in advising student's requests |
| GET | `/api/my-exit-exams/:requestId` | One request belonging to that student |

Requirements 103–109 services, forms, models and staff routes were not changed.
The student page reuses the existing exit-exam styles without altering them.
No application database data, seed data, terms or offerings were changed during
this work. It does not require future terms to display an existing request.

## Verification

From `server`:

```sh
node --test tests/student-exit-exams.test.js tests/exit-exams.test.js tests/graduation-plan-create.test.js tests/graduation-plan-drafts.test.js
```

From `client`:

```sh
node --test tests/studentExitExamView.test.js tests/exitExamForm.test.js tests/graduationPlanForm.test.js tests/graduationDraftForm.test.js
npx eslint src/StudentExitExamRequests.jsx src/studentExitExamView.js src/workspaceNavigation.js
npm run build
```

The new HTTP suite checks all decision statuses and notes, session-scoped list
and detail reads, role/account restrictions, forged student selection, other
request types, safe output, empty/deleted-reference cases, pagination and write
attempts. It uses model doubles and local HTTP requests rather than the actual
application database. Browser and real-database checks remain for the final
manual-testing stage.

For that final test, have an Advisor submit a qualifying exit request for a
student, sign in as that student and open **My exit-exam requests**. Verify Pending,
then have the Coordinator decide it and use **Refresh status** as the student to
see the final status and exact response. Also test another student's account and
a Normal Student account. Existing requests can be viewed without configuring
new future terms; creating a qualifying test request still needs the proper
academic/term/offering data described in the earlier guides.
