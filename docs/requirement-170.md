# Requirement 170: Schedule quality assessment inspection and comparison

Open the existing **Schedule quality assessment** section in an advising draft or
saved template, then **Assessment history and comparison**. The history lists
recorded scores, schedule revisions, dates and policy versions. **Inspect** opens
the stored individual scores, weights, explanations and identified concerns.

Choose **Use as before** and **Use as after**, then **Compare assessments**. Choices
can come from different history pages. The comparison shows signed score changes
and whether each metric improved, decreased or stayed unchanged. Excluded metrics
retain null scores and have no numeric delta. Separate recorded explanations and
concerns remain available for each side. Concern lists identify texts recorded
only before, only after or in both, without claiming that a changed concern was
resolved solely by a schedule edit.

Both records must belong to the same source and academic term, and the before
record must not be newer than the after record. Different policy versions and
same-revision comparisons carry explicit qualifications; scores are never
recomputed against the current policy. Changes to targets or weights are marked.

The existing Requirement 169 authorization applies: an active assigned Advisor may
inspect their advising student's assessments, and a Coordinator may inspect advising
schedule and normal-template assessments. Assignment is checked on every read.
Historical results remain inspectable after processing, further edits or while
current edits are unsaved. Generation remains subject to Requirement 169 rules.

## Read-only APIs

For `source` equal to `advising` or `templates`:

- `GET /api/quality-assessments/:source/:sourceId?page=1`: newest-first history,
  20 records per page, with a stable ID tie-break and `hasMore`.
- `GET /api/quality-assessments/:source/:sourceId/assessments/:assessmentId`:
  recorded details for the authorized source, student and term.
- `GET /api/quality-assessments/:source/:sourceId/compare?before=:id&after=:id`:
  both recorded assessments, overall and individual metric deltas, qualifications
  and concern differences.

No history record is inserted, updated or deleted by these endpoints. Existing
Requirement 168 policy data, Requirement 169 generation/scoring, schemas,
capacities, assignments and schedule-editing rules remain unchanged. UI uses the
existing details, buttons, feedback, pagination and scrollable tables; no CSS is
changed.

## Verification

- Server: `node --test tests/quality-assessment-history.test.js`, then the existing
  full suite with `node --test tests/*.test.js`.
- Client: `npm test`, `npm run build`, `npm run lint`.
- Browser: run Vite on port 5179 and
  `node tests/quality-assessment-history-browser.cjs` with `NODE_PATH` pointing to
  Playwright. Also run the existing `quality-assessment-browser.cjs` to verify
  generation still works. Isolated tests intercept database/API boundaries; the
  application uses real persisted records, and has no fixture-data fallback.
