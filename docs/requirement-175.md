# Requirement 175: submit a quality-review reassessment

Backend-only implementation; no UI changes.

`POST /api/quality-reviews/:id/reassessments` uses the existing authenticated portal session and `X-Requested-With: GUC-Portal` header. For advising schedules send `{ "expectedVersion": 3 }`; for normal templates send `{ "expectedUpdatedAt": "2026-12-01T00:00:00.000Z" }`, using the current saved revision. Client-supplied scores and assessment IDs are rejected.

The active assigned owner must submit: the student's current assigned Advisor for advising schedules, or the assigned Coordinator for normal templates. The review must be `Review Open` and have a recorded corrective action or unavoidable constraint (requirement 174).

The existing assessment engine validates the current saved timetable and generates a fresh assessment using the current published policy. Within one MongoDB transaction, it saves the assessment, appends submission and improvement history, and changes the review to `Reassessment Submitted`. HTTP 201 returns `{ review, assessment, message }`. A failed or conflicting transition rolls back the assessment. Repeated submissions are rejected with 409.

Original assessments and action entries remain intact. Each submission retains previous/new assessment references, submitter, timestamp, the number of recorded actions, score and metric deltas, changed concerns, and warnings about different policies or identical revisions. Unchanged or decreased scores are allowed: this is a submission for review, not certification. Existing `GET /api/quality-reviews/:id` includes this history.

Processed advising schedules can be reassessed within this workflow without reopening them. Existing ordinary assessment endpoints retain their original draft-only rules. No schedules, capacities, reservations, processing rules, or certification decisions are changed. A second active review is prevented while a submitted reassessment awaits a decision; the additional unique partial index is initialized before opening/submitting reviews.

Run `node --test server/tests/quality-review-reassessment.test.js`. Tests use the real assessment/scoring logic for normal templates with mocked persistence; transaction rollback is simulated, not verified against live MongoDB. A replica set or Atlas is required in production.
