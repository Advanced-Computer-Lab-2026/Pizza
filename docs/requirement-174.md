# Requirement 174: address an assigned quality review

Backend only; no UI changes.

`POST /api/quality-reviews/:id/actions` accepts the existing authenticated portal session and `X-Requested-With: GUC-Portal` header:

```json
{
  "kind": "CorrectiveAction",
  "note": "Moved the tutorial using the existing authorized schedule editor."
}
```

Use `UnavoidableConstraint` to explain why a concern cannot be resolved. Notes are trimmed, required, and limited to 4000 characters. Additional fields are rejected, including schedule changes, owner overrides, and status transitions.

Only the review's active assigned owner can append entries while it is `Review Open`. Advising reviews additionally require the student's current assigned Advisor with advising access. Normal-template reviews require a Coordinator. Other Coordinators cannot write on behalf of the owner.

HTTP 201 returns the updated `review` and a message. Each append preserves previous entries and records its kind, note, actor, time, and the source schedule's status, version (where available), and update timestamp. A matching history entry is written atomically. `GET /api/quality-reviews/:id` includes the actions and history using existing read permissions. Old reviews without an actions array are supported.

These are staff-reported actions and constraints, not proof of improvement or a new assessment. Actual timetable changes must use existing authorized editing workflows and retain their validation and capacity rules. Recording either kind of entry never edits schedules, reserves seats, changes capacity, or reopens processed schedules. The review remains open; submitting a reassessment belongs to requirement 175.

Invalid input returns 400, unauthorized roles or revoked assignment/access 403, missing or unowned reviews/sources 404, and closed or concurrently changed reviews 409. Transactions require MongoDB replica set/Atlas, as for requirement 173.

Run `node --test server/tests/quality-review-actions.test.js`. Tests mock database operations and do not verify live MongoDB transaction behavior.
