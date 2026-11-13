# Requirements 104–107: private drafts and graduation-plan submission

Database/Administrator setup is deferred until the final manual-testing stage.
No term, offering, seed, student, grade, payment or application database record
was changed during this implementation. Automated tests use model doubles.

## Open the new workspace

Sign in as an Advisor, open **Advising students**, select a student and choose
**Manage my private drafts**. The original **Create graduation plan** action
still runs requirement 103's complete-plan creation flow unchanged. Plans created
there appear in their creating Advisor's new private-draft list.

| Requirement | Behavior |
| --- | --- |
| 104 | Open a draft created by you, change placements and choose **Save private draft**. Another Advisor cannot open or update it. Submitted plans are read-only. |
| 105 | Open your Draft and choose **Delete draft**. A confirmation names the destructive action. Only that draft is removed; schedules, courses and exit requests remain. Submitted plans cannot be deleted. |
| 106 | Choose **Save new unfinished draft**, then assign as many courses as you can and save. Incomplete plans and academic validation issues do not prevent saving. Private drafts are visible only to their creating Advisor, including after Advisor reassignment. |
| 107 | Save edits, resolve the saved-plan issues, then choose **Submit graduation plan** and confirm. The server rechecks live academic data and changes the plan to Submitted, records submission time and makes it read-only. |

## What can be tested before Administrator setup

An empty or incomplete private draft can be created, reopened, updated and
deleted even with no upcoming terms or published offerings. The saved validation
issues explain why it cannot yet be submitted. Neither saving work in progress
nor deleting a private draft needs a valid graduation course placement.

The **Save private draft** action accepts missing courses and academic issues;
it still rejects malformed IDs, invalid input types, protected fields and more
than three term groups. The editor preserves saved course/term references that
later disappear from the upcoming options, marks them for correction and lets
the Advisor unassign them explicitly. It does not silently drop old placements.

A full submission demonstration still needs the real future terms and published
offerings described in [the requirement 103 setup guide](requirement-103.md).
No demonstration data has been inserted to bypass that prerequisite.

## Privacy and submission rules

- Every plan read and mutation checks both the selected student and `createdBy`.
  The new draft list includes only the logged-in Advisor's Draft records.
  Students, other Advisors, Coordinators and Administrators cannot use these
  private-draft APIs to read someone else's draft.
- Expected versions and conditional database writes protect updates, deletion
  and submission against stale tabs and concurrent changes. Status must still
  be Draft when the mutation commits. Editing/deleting a Submitted, Accepted
  or legacy Rejected record is refused. Requirement 113's rejection flow should
  return a rejected plan to Draft when that later feature is implemented.
- Submission reuses the existing requirement 103 validator for remaining
  courses, publication, offering season, prerequisite sequence, limits and
  approved exam placements. Validation failure leaves the plan as a private Draft.
- Requirement 107 permits the sole unassigned remaining failed course to be
  covered by its Approved exit-exam request. The submission adapter removes only
  that specific missing-course issue and links the approval. It does not hide
  other missing courses, missing terms, credit problems or prerequisite issues.
  Requirement 103's original complete-plan validator is unchanged.
- A successful submission sets `status: Submitted`, `isPrivateDraft: false`,
  `submittedAt` and the next version inside the existing MongoDB transaction
  and academic-term locks. The project still needs a replica set for these
  transactional operations. There is no non-transactional submission fallback.
- After commit, the new submission action calls member 3's existing
  `notifyActiveCoordinators` helper. Private draft creation/saves/deletion generate
  no Coordinator notification. The helper itself is unchanged.

The creating Advisor may continue to read their submitted plan by its detail
URL. The global submitted-plan list, Coordinator acceptance/rejection screens
and student accepted-plan view remain outside this step (requirements 110–114).
Creating or deciding exit-exam requests remains for requirements 108–109.

## Code and endpoints

- `server/services/graduationPlanDrafts.js`: ownership, draft persistence,
  guarded updates/deletion, submission adapter and post-commit notification.
- `server/routes/graduationPlanDrafts.js`: new routes mounted through one added
  `router.use` in the existing graduation-plan router. Existing creation handlers
  and their authentication/role restrictions are unchanged.
- `client/src/GraduationPlanDrafts.jsx`: private list and unfinished-draft creation.
- `client/src/GraduationPlanDraftEditor.jsx`: editing, validation, confirmation,
  submission and read-only state.
- `client/src/graduationDraftForm.js`: placement preservation for resumed drafts.
- `client/src/AdvisingStudentsView.jsx`: additive link to the new workspace.

Under `/api/graduation-plans`, authenticated Advisors can call:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/students/:studentId/drafts` | List own private drafts |
| POST | `/students/:studentId/drafts` | Save an unfinished private draft with `terms` |
| GET | `/students/:studentId/plans/:planId` | Read an owned plan and its validation/options |
| PUT | `/students/:studentId/plans/:planId` | Update an owned Draft using `terms` and `expectedVersion` |
| DELETE | `/students/:studentId/plans/:planId` | Delete an owned Draft using `expectedVersion` |
| POST | `/students/:studentId/plans/:planId/submit` | Submit an owned valid Draft using `expectedVersion` |

## Verification

From `server`:

```sh
node --test tests/graduation-plan-create.test.js tests/graduation-plan-drafts.test.js
```

From `client`:

```sh
node --test tests/graduationPlanForm.test.js tests/graduationDraftForm.test.js
npx eslint src/GraduationPlanDrafts.jsx src/GraduationPlanDraftEditor.jsx src/graduationDraftForm.js src/AdvisingStudentsView.jsx
npm run build
```

Manual checks after starting the existing backend/frontend: create an unfinished
draft, save partial work, go back and reopen it, confirm deletion of another draft,
and verify that a different Advisor cannot see the first Advisor's drafts. Once
term/offering setup is complete, finish a plan, submit it, and verify its read-only
state. With two browser tabs, save in one and verify that the stale tab is refused.

The automated suites exercise real local HTTP routes with model doubles; they
do not establish real MongoDB transaction rollback or browser behavior. Those
checks remain for the end-to-end testing stage requested for later.
