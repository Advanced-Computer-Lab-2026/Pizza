# Examination review and student timetables (requirements 137–145)

The requirements source is `University_Scheduling_System_Requirements_Sprint_3_Feature_1.pdf`, page 7. This guide covers 137–145. Requirements 129–136 are setup prerequisites here, rather than a complete test checklist for those requirements. The existing UI and examination-period controls are retained.

## Coordinator workflow

1. Configure a period as Administrator, including published course offerings, exemptions, dates and allowed daily slots. Friday cannot be selected. Midterm defaults to 120 minutes; Final defaults to 180 minutes. The period duration remains read-only.
2. As Coordinator, open **Exam preparation**, select the period, enter priorities and click **Generate timetables**. With `qwen3:1.7b` running in local Ollama, candidates load automatically after interpretation. If interpretation fails, retry with the same prompt.
3. In **Choose a draft**, select any candidate and click **Edit selected draft**. Replacing a review draft requires confirmation. The saved draft opens in **Edit & publish**.
4. Edit an exam's date, start time and duration. Verify the end time recalculates and saving reruns validation against current registrations and settings.
5. Remove an examination, then use **Place unscheduled course** to restore it. Missing courses and student clashes appear in validation. If necessary, an Administrator can add dates or slots before priorities/candidates are regenerated.
6. Try publication with incomplete coverage, Friday placement, an interval outside a slot or overlapping exams for a shared student. Every case must be blocked. Adjacent intervals are allowed.
7. Resolve every issue, validate, and confirm publication. The backend rechecks everything in a transaction. Courses with no registrations still require an exam. Only a complete, valid timetable with zero student overlaps can be published.
8. Click **Revise publication** and edit an exam time. Confirm students see the current publication until the revised timetable passes validation and is published.
9. Open the same draft in two sessions. An edit, replacement draft or publication from one session must make the other's old mutation fail with a reload message. A registration/configuration change after validation must also reject publication until reviewed again.
10. After publication, change a confirmed Normal or Advising registration. Reload the review tab: changed courses and courses participating in newly detected blocking issues are flagged. A background check also runs at server startup and every minute. It changes review metadata only, never published entries. Invalid registration/offering references block validation while preserving saved previews.

The server uses the existing MongoDB transaction infrastructure and needs a replica set, as the other transactional scheduling workflows already do. Publication snapshots use the `ExamScheduleRevision` model; generated `ExamSchedule` candidates remain unchanged. Selected drafts retain the candidate's strategy/model metadata, generation and any saved selection metadata.

## Access boundaries

- `/api/exam-preparation/:periodId/timetable` and all of its write routes are Coordinator-only. Neither Administrator nor Advisor can publish.
- `/api/my-examinations` is a read-only Student endpoint. Its optional `term` query selects an academic term. `/api/my-examinations/:periodId` provides a single current publication. Both enforce ownership and return only the current published revision's entries for the authenticated student's confirmed registrations. Student and revision selectors are rejected. Drafts, historical publications, validation data and other students' registrations are never returned.
- Published schedules are immutable snapshots. Draft, period and publication version checks reject stale writes. Final validation and pointer replacement share the scheduling term lock and database transaction.

## Automated verification

From `server`, run `node --test tests/notification-service.test.js` to check the shared notification service. Run the publication and concurrency scenarios above against a live test database.

From `client`, run `npm test`, `npm run build`, and targeted ESLint on `src/StudentExaminations.jsx`, `src/studentExamTimeline.js` and `src/workspaceNavigation.js`.

With the built client preview at `http://127.0.0.1:5189`, run `node tests/exam-timetable-review-browser.cjs` with Playwright available. The browser fixtures exercise selection, pagination, editing, automatic end time, manual placement/removal, validation, publication/revision, stale rejection and responsive layout. They contact neither MongoDB nor Ollama. Live database concurrency and local inference remain manual tester checks.

Run `node tests/student-examinations-browser.cjs` against the same preview for student term selection, publication refresh, countdowns, timeline/gaps, empty/elapsed states, notification display, complete print/PDF output, error handling and mobile layout. Its API responses are fixtures; it contacts neither MongoDB nor Ollama.

## Student workflow (142–145)

1. Prepare one Normal and one Advising student with different confirmed course registrations, plus a student whose schedule is still pending. Include a course with no registrations. Normal confirmation statuses are `Processed`, `ScheduleAssigned`, `SwapRequestOpen`, `SwapCompleted`, `SwapWithdrawn` and `SwapExpired`; Advising confirmation requires `Processed`. Pending, draft, reopened and unprocessed schedules do not qualify.
2. Publish a valid timetable as Coordinator. Verify each active student with a relevant confirmed registration receives a notice for each published exam with the course, date, time and duration. Compare with the inboxes of pending and unrelated students. Duplicate registrations should generate one notice for that course and student.
3. Try a stale or invalid publication. It must create no notices. Publication snapshots, the current publication pointer and notices commit in the same MongoDB transaction. A failed notification insert must roll publication back; retry the publication after fixing the failure.
4. As each student type, open **My examinations** in Scheduling. Select an academic term. Only the authenticated student's confirmed courses from the current published Midterm/Final revisions should appear. Other students' exams, draft edits and old publications must never appear. A term with no matching publications shows an empty state.
5. Change an exam time in a draft and check what the student sees. Publish the replacement, then refresh the student page. Verify the new revision and time appear and affected current registrants receive a notice showing the previous and updated times. Removing an exam should notify students with a confirmed registration for that course, including when the course becomes exempt.
6. Republish unchanged exams with unchanged registrations: do not send duplicate notices. Add a newly confirmed student, revalidate and republish the same valid entries: that student should receive availability notices for their newly confirmed examinations. Older publications without audience metadata use course registration fingerprints to identify affected courses conservatively.
7. Verify that current published exams remain visible while an Administrator changes offering publication or exam exemptions and a Coordinator reviews the change. Student ownership comes from the student's confirmed saved schedule. Only publication of a validated replacement changes the published examination entries.
8. Verify chronological order, next examination and the live countdown. At the exact start, an exam becomes **In progress**; at its end, it becomes **Elapsed**. Remaining includes examinations in progress. Elapsed describes time passing and does not indicate attendance. With no upcoming exam, the page shows an in-progress exam or an all-elapsed message as appropriate.
9. Check preparation gaps from each previous examination's actual end to the next start, including zero gaps and overlaps. Timings use `Africa/Cairo` offsets, including daylight-saving changes, rather than the browser's local timezone. Test with the browser in a different timezone and with exams on both sides of an offset change.
10. Navigate to the second timeline page and choose **Print / save PDF**. Verify the print view includes every own published exam in the selected term, with course name and code, type, date, time and duration. Save as PDF through the browser print dialog and verify all pages and long labels.
11. Check a narrow mobile viewport: controls, course labels and countdown should fit without horizontal page scrolling. Change terms rapidly and confirm late responses cannot replace the currently selected term's timetable. On a server error, stale entries must not remain printable; use Refresh to retry.

Student publications are checked every minute while the page is open, and on manual refresh. Countdowns advance every second from the server clock. Notifications reuse the existing notification inbox and its polling. No local model is needed for student reads, timing calculations, printing or publication notices.
