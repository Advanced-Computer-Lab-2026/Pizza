# Requirement 176: certify or return a reassessed schedule

Backend only; no client/UI files changed.

`POST /api/quality-reviews/:id/decision` requires an authenticated active Coordinator, the existing portal CSRF header (`X-Requested-With: GUC-Portal`), and:

```json
{
  "outcome": "Certified",
  "reason": "Reviewed the current reassessment and validation evidence.",
  "expectedVersion": 3,
  "assessmentId": "<latest submitted assessment ID>"
}
```

`expectedVersion` is the review's `__v`, not the schedule version. `assessmentId` must match the latest reassessment. Use `Returned` with a documented reason to send the review back for further action. Reasons are trimmed and limited to 1–4000 characters. Unknown fields are rejected.

Certification requires `Reassessment Submitted`, exact current schedule revision and assessment inputs, the current published policy version, fresh hard-rule validation, and a score at or above that policy's threshold. Validation and deterministic scoring reuse the assessment engine in read-only mode within the decision transaction; no new assessment, schedule edit, seat reservation, capacity change, or processing transition occurs. Processed advising schedules are checked without reopening them.

Success returns HTTP 200 with `{ review, message }`. Certification moves the review to `Certified`. A return moves only the review to `Review Open`, retaining its owner, actions and assessments. After return, the owner must record another corrective action or unavoidable constraint before resubmission. Returns remain possible when the schedule or policy is stale or invalid, allowing staff to resolve the problem through existing workflows.

Every decision appends actor, timestamp, reason, assessment reference and lifecycle history. A certification additionally preserves the verified revision, policy/version, score, threshold and hard-rule result. Existing `GET /api/quality-reviews/:id` includes this evidence under existing read permissions. These are historical decisions; automatic invalidation/current certification exposure belongs to requirement 177.

Malformed requests return 400, unauthorized/inactive actors 403, missing reviews 404, and stale review versions, repeated decisions, mismatched evidence, validation failures or insufficient scores 409. Optimistic review-version checks and a MongoDB transaction prevent two decisions from overwriting one another. MongoDB replica set/Atlas is required.

Run `node --test server/tests/quality-review-decision.test.js`. The tests execute the real decision service and assessment engine with isolated dependencies using Node's VM, so they require no npm packages. Persistence, scoring and validation collaborators are stubbed; they do not replace live MongoDB/API integration tests.
