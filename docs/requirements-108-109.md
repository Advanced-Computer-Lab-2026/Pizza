# Requirements 108–109: exit-exam requests and decisions

Implemented on `gradPlan/notifications`. Administrator/term/offering setup and
live database/browser testing remain deferred. No application database records
were changed while implementing or running the model-double test suites.

## Advisor: request an exit exam (108)

Open **Advising students**, select a student, and choose **Request an exit exam**.
The page identifies the single remaining failed course and explains whether it
has a valid repeat placement in the next configured Winter, Spring and Summer.
An Advisor can request for an advising student permitted by requirement 53;
the Advisor does not have to be the currently assigned Advisor.

Optionally select one of **your own** saved graduation-plan drafts to establish
that its valid placements leave insufficient hours for the repeat. Save draft
changes before selecting it here. Another Advisor's draft cannot be used or read.
An unfinished draft can support a request, but its other assigned courses must
have valid terms, offerings, prerequisites and credit loads. Unknown courses or
invalid artificial loads cannot establish an exception.

Provide a required explanation, up to 2,000 characters, describing why the
course cannot be repeated. The course, student, Advisor, submission time and
Pending status are set from server-validated data. The explanation cannot override
an available regular repeat.

Pending and Approved requests prevent another request for the same student and
course, including submissions from a different Advisor. A Rejected request can
be followed by a new request if the academic circumstances warrant it. Existing
requests remain visible under the form. The global **Exit-exam requests** sidebar
page shows only requests submitted by the signed-in Advisor.

## Coordinator: approve or reject (109)

Open **Exit-exam requests**, choose **Open request**, review the student, course
and Advisor's explanation, then enter a required response note (up to 2,000
characters). Choose **Approve exit exam** or **Reject exit exam** and confirm.

Only a Pending request may be decided. Approval rechecks the student's current
remaining courses, offerings, prerequisites and applicable limits. A newly valid
repeat or an additional remaining failed course blocks approval. Rejection remains
available even when future-term configuration or eligibility has changed.

The decision records status, response note, Coordinator, decision date and an
automatic RequestHistory entry. Concurrent/repeated decisions are refused.
Coordinators see all exit-exam requests, but no private graduation-plan contents
or plan reference are returned in request lists or detail responses.

## Academic and integration behavior

- Exactly one course in the existing remaining curriculum must have an unpassed
  Failed result. Zero/multiple remaining failed courses and unattended-only cases
  do not qualify. A later pass removes the course from the failed set through the
  existing advising-rule calculation.
- All three upcoming seasons must be configured before lack of a repeat can be
  established. Missing catalogue seasons/credits/references and prerequisite
  cycles require data correction rather than granting an exit exam.
- A repeat must use a published offering in the catalogue's offering season,
  complete prerequisites before the term starts, and stay within the existing
  standard/separately approved credit limit, including probation restrictions.
  The entire unmet prerequisite chain is counted together per term.
- Where a saved draft is supplied, its other valid course placements consume
  the same term's available hours. Only its creating Advisor can supply it.
- Submission and decisions use the existing MongoDB transaction and shared
  academic-term locks, requiring the same replica-set deployment as the other
  transactional features. Request/history writes commit together.
- A supporting draft is linked using the already-existing
  `GraduationPlan.exitExamRequest` field. Its version increments when linking;
  approval checks/touches that version to detect concurrent draft changes or
  deletion. Its contents, ownership, private flag and Draft status are preserved.
  Refresh the planner after requesting an exam or receiving a decision.
- Approval writes the existing `ExitExamRequest` discriminator's Approved status.
  Requirements 103 and 107 already read this approval, so their services and
  validators were not changed. Rejection grants no exception: the course must
  have a valid regular placement before the graduation plan can be submitted.
- Existing notification helpers notify active Coordinators after request commit
  and the student's own account after a decision. The helpers were not modified.

No model fields were added, no existing request types were changed, and no
schedules, course catalogue records, grades, payments or extra-hour approvals
are modified by this feature. The student's own request-status page remains for
requirement 115; it is not enabled in this step.

## New files and minimal integration

- `server/services/exitExamEligibility.js`: repeat feasibility and supporting-load checks.
- `server/services/exitExams.js`: request submission, visibility, decisions, audit and notifications.
- `server/routes/exitExams.js`: routes under `/api/exit-exams`.
- `client/src/ExitExamRequestCreate.jsx`: Advisor's student-specific form.
- `client/src/ExitExamRequests.jsx`: Advisor tracking and Coordinator review.
- `client/src/exitExamForm.js` and `ExitExams.css`: form payloads and scoped styles.

Existing files receive only the required API mount, student-details link and
sidebar/page registration. Existing requirements 103–107 services/forms and all
request/plan models are preserved. Member 3's calendar, probation, notification
and reminder implementations are unchanged.

| Method | Path under `/api/exit-exams` | Access |
| --- | --- | --- |
| GET | `/students/:studentId/options[?planId=...]` | Advisor; only own supporting draft |
| POST | `/students/:studentId/requests` | Advisor; course and reason, optional own plan ID/version |
| GET | `/students/:studentId/requests?page=1` | Advisor's own submissions or Coordinator |
| GET | `/?page=1` | Advisor's own submissions or all for Coordinator; 25 per page |
| GET | `/:requestId` | Same visibility rules |
| POST | `/:requestId/decision` | Coordinator; status, responseNote, expectedVersion |

## Verification

From `server`:

```sh
node --test tests/exit-exams.test.js tests/graduation-plan-create.test.js tests/graduation-plan-drafts.test.js
```

From `client`:

```sh
node --test tests/exitExamForm.test.js tests/graduationPlanForm.test.js tests/graduationDraftForm.test.js
npx eslint src/ExitExamRequestCreate.jsx src/ExitExamRequests.jsx src/exitExamForm.js src/workspaceNavigation.js src/AdvisingStudentsView.jsx
npm run build
```

The tests use real local HTTP requests with model doubles. They verify eligibility,
required input, ownership/privacy, duplication, audit fields, stale decisions,
notifications and compatibility with the unchanged graduation-plan validators.
They do not prove real MongoDB rollback or exercise live browser interactions.

For the final manual test, use a student with exactly one remaining failed course
and three properly configured planning terms. Verify an available repeat blocks
the request; an unavailable repeat permits a request; approval enables the exam
exception; rejection keeps the course requiring a regular placement; another
Advisor cannot read the submitting Advisor's request or supporting private draft;
and a second Coordinator cannot decide an already-decided request. Do not reseed
or alter teammates' records just to force these scenarios.
