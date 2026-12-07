# Requirement 173: open a schedule quality review

Backend-only implementation; the client UI is unchanged.

`POST /api/quality-reviews` requires an authenticated Coordinator and the existing portal CSRF header (`X-Requested-With: GUC-Portal`). Send:

```json
{
  "assessmentId": "<saved assessment ID>",
  "ownerId": "<active staff user ID>",
  "reason": "Document the quality concern to review."
}
```

A successful request returns HTTP 201 with `review` and `message`. The review retains its source, term, assessment, reason, owner, opener, timestamps, and an `Assessed` to `Review Open` history entry. Advising schedules must be assigned to the student's current active Advisor in the advising system; normal templates must be assigned to an active Coordinator.

Opening requires an assessment matching the current schedule inputs and published policy, using the same current-assessment matching rules as aggregate quality results. Published templates and processed advising schedules can be reviewed without reopening or modifying them. The service does not alter schedules, capacity, assessments, or processing rules. Reviews are not restricted to scores below the threshold.

Only one open review per source is permitted by a unique partial database index, including concurrent submissions. Invalid input or ownership returns 400, unauthorized roles 403, missing records 404, and stale assessments or duplicate open reviews 409. MongoDB transactions require a replica set or Atlas.

`GET /api/quality-reviews/:id` returns the persisted review to a Coordinator or its assigned Advisor. Other Advisors receive 404; students and administrators are denied. Corrective action, reassessment and certification are separate requirements (174–177).

Validation: `node --test server/tests/schedule-quality-review.test.js`. These tests mock database operations; they cover service rules and the duplicate-prevention index definition, not live MongoDB concurrency.
