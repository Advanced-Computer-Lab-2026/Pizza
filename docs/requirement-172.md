# Requirement 172: Aggregate schedule quality results

Coordinators can open **Aggregate schedule quality** on their existing home
dashboard, select an academic term, group results by major, Advisor or both, and
inspect a paginated list of low-scoring schedules. Existing dashboard cards, select
controls, tables, pagination, retries and Requirement 170 assessment inspection are
reused. No CSS or navigation design is changed.

## Counting and currentness

The units match Requirement 169: each saved advising schedule and normal-student
template is counted once. Normal assigned student copies are not counted again.
Major comes from the advising student's current profile or the template. Advisor
comes from the student's current assignment, not the assessment's generator.
Templates use **Not applicable**; advising students without an Advisor use
**Unassigned**. Distinct Advisor IDs remain separate even when names match. The
existing CS/Computer Science/CSEN equivalence is used for major grouping.

Only the selected term's current published Requirement 168 policy is used.
The newest verified assessment per source is selected. Its stored courses,
offerings, selected slots, meetings, bachelor season, preferences and recorded
revision must match the current source. Open sources require the exact revision.
Processed schedules and published templates can retain their pre-publication
assessment only when the original revision hash verifies against unchanged current
teaching inputs and metadata. Current and recorded version/timestamp labels remain
separate. The existing Req169 hash function is exposed for reuse without changing
its algorithm or any existing hash.

Stale-policy, mismatched, incomplete or unassessed sources do not contribute zero
scores to averages. They appear in coverage counts. Orphaned advising schedules
without a valid advising student profile are reported separately as excluded.
Average score is the unweighted mean of the verified per-source overall scores,
rounded to two decimals; no assessments means a null average. Individual overall
scores retain the policy's metric weighting from Requirement 169.

**Low scoring** means stored overall score strictly below the published policy's
certification threshold. Equality is not low. This is a quality classification,
not a certification decision. No review, notification, assignment, capacity or
certification workflow is introduced.

## Read-only endpoint

`GET /api/quality-results?term=:termId&page=1`

Existing authenticated active-account Coordinator authorization applies on the
server and the dashboard. Other roles, including Administrators, cannot access the
endpoint. The response includes the published policy version and threshold,
whole-term summary and group aggregates, and 20 low-scoring sources per page.
Low results sort by score, source type and source ID. Pagination never changes
the whole-term averages/counts. Selecting another term or refreshing discards
stale displayed results and inspection selections.

Sources, preferences, policy and assessment evidence are read in one transaction
using existing replica-set/Atlas support. No schedule, assessment, policy, schema
or record is written. Inspection reuses the existing Requirement 170 read API.

## Verification

- Server: `node --test tests/aggregate-schedule-quality.test.js`, plus the existing
  full backend regression suite.
- Client: `npm test`, `npm run build`, `npm run lint`.
- Browser: start Vite on port 5181 and run
  `node tests/aggregate-schedule-quality-browser.cjs` with `NODE_PATH` pointing to
  Playwright. Test boundaries use isolated responses/persistence stubs; production
  uses actual stored assessments and has no fixture-data or score fallback.
