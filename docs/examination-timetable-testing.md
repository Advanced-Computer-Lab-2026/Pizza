# Examination review and publication (requirements 137–141)

The requirements source is `University_Scheduling_System_Requirements_Sprint_3_Feature_1.pdf`, page 7. The existing UI and examination-period controls are retained. Student notification and timetable pages (142–145) are separate requirements.

## Coordinator workflow

1. Configure a period as Administrator, including published course offerings, exemptions, dates and allowed daily slots. Friday cannot be selected. Midterm defaults to 120 minutes; Final defaults to 180 minutes. The period duration remains read-only.
2. As Coordinator, open **Exam preparation**, select the period, save scheduling priorities and generate candidates. Manual priorities work without Ollama. For the existing AI features, the tester must supply their own `qwen3:1.7b` installation; this change does not install or run it.
3. Open **Review and publish** and save a candidate as a review draft. Any candidate can be selected for manual repair, including an incomplete candidate. Replacing an existing review draft requires confirmation and preserves the older stored revision.
4. Edit an examination's date, start time, duration and location. The end time is calculated. Individual draft durations can be adjusted, while the period default remains fixed. Saving revalidates against current registrations and settings.
5. Remove an examination, then use **Place unscheduled course** to restore it. Missing courses and student clashes appear in validation. If necessary, an Administrator can add dates or slots before priorities/candidates are regenerated.
6. Try publication with a missing location, incomplete coverage, Friday placement, an interval outside a slot, a shared room overlap or overlapping exams for a shared student. Every case must be blocked. Adjacent intervals are allowed. Location comparisons ignore case and repeated whitespace.
7. Resolve every issue, validate, and confirm publication. The backend rechecks everything in a transaction. Courses with no registrations still require an exam. Only a complete, valid timetable with zero student overlaps can be published.
8. Create a draft from the published timetable and edit its location or time. Confirm that the current publication remains unchanged until the replacement passes validation and is published. Older published snapshots remain stored.
9. Open the same draft in two sessions. An edit, replacement draft or publication from one session must make the other's old mutation fail with a reload message. A registration/configuration change after validation must also reject publication until reviewed again.
10. After publication, change a confirmed Normal or Advising registration. Reload the review tab: changed courses and courses participating in newly detected blocking issues are flagged. A background check also runs at server startup and every minute. It changes review metadata only, never published entries. Invalid registration/offering references block validation while preserving saved previews.

The server uses the existing MongoDB transaction infrastructure and needs a replica set, as the other transactional scheduling workflows already do. Publication snapshots use the `ExamScheduleRevision` model; generated `ExamSchedule` candidates remain unchanged. Selected drafts retain the candidate's strategy/model metadata, generation and any saved selection metadata.

## Access boundaries

- `/api/exam-preparation/:periodId/timetable` and all of its write routes are Coordinator-only. Neither Administrator nor Advisor can publish.
- `/api/my-examinations/:periodId` is a read-only Student endpoint for requirement 140's publication boundary. It returns only the current published revision's entries for the authenticated student's confirmed registrations. It accepts no student or revision selectors and never returns drafts, historical publications, validation data or other students' registrations. A student-facing page is left to requirement 143.
- Published schedules are immutable snapshots. Draft, period and publication version checks reject stale writes. Final validation and pointer replacement share the scheduling term lock and database transaction.

## Automated verification

From `server`, run `node --test tests/exam-timetable-lifecycle.test.js`. This covers the real HTTP authorization/routes, real Mongoose schema validation and pure timetable calculations, with database/auth doubles. Every external model/network call is prohibited by the test harness.

From `client`, run `npm test`, `npm run build`, and targeted ESLint on `src/ExamPreparation.jsx` and `src/ExamTimetableReview.jsx`.

With the built client preview at `http://127.0.0.1:5189`, run `node tests/exam-timetable-review-browser.cjs` with Playwright available. The browser fixtures exercise selection, pagination, editing, automatic end time, manual placement/removal, validation, publication/revision, stale rejection and responsive layout. They contact neither MongoDB nor Ollama. Live database concurrency and local inference remain manual tester checks.
