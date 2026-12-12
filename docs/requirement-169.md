# Requirement 169: Schedule quality assessment

The existing advising-draft and template editors now contain a collapsed
**Schedule quality assessment** section. Save edits before generating an
assessment. Existing buttons, details, feedback and scrollable table styles are
reused; no stylesheets or navigation changes are required.

Assigned active Advisors may assess their advising students. Coordinators may
assess all advising drafts and normal-student templates. A saved, complete,
non-overlapping timetable is required. The shared Requirement 168 policy is
applied automatically across terms. Advising drafts additionally pass the existing
academic validator.
Processed schedules are outside this generation endpoint's scope.

## Deterministic formulas

All formulas clamp to 0-100. Positive-weight metrics require configured targets.

| Metric | Score |
| --- | --- |
| Preference satisfaction | `100 * (100 * satisfied / applicable preferences) / target satisfaction percent` |
| Idle gaps | `100 * max(0, 1 - total idle minutes / tolerance minutes)` |
| Daily workload balance | `100 * max(0, 1 - population standard deviation of occupied-day teaching minutes / tolerance minutes)` |
| Campus days | `100 * min(1, target days / occupied days)` |
| Compactness | `100 * (100 * teaching minutes / sum of occupied-day first-to-last spans) / target compactness percent` |

Preferred days require a meeting on the specified day. Avoided days and desired
days off require no meetings that day. Preferred time ranges require all relevant
meetings to fit, with at least one relevant meeting; avoided time ranges require
no overlapping meeting. A supplied day scopes a time preference to that day.
Preferred group requires all selected meeting groups to match. Each applicable
structured preference counts once; free-text notes and malformed preferences are
not scored. Priority controls the existing preference order, not quality weights.

Unavailable preference metrics are excluded with a null score. Zero-weight metrics
with no configured target are also explicitly excluded instead of inventing a
target. Remaining applicable weights are normalized to sum to one. The weighted
mean uses unrounded metric scores; persisted metric scores and the final mean are
rounded to two decimal places. At least one applicable positive weight is required.
Issues include unmet weighted targets and the day/time of each idle gap.

## Persistence and endpoints

- `POST /api/quality-assessments/advising/:scheduleId`, body `{ expectedVersion }`.
- `POST /api/quality-assessments/templates/:templateId`, body `{ expectedUpdatedAt }`.

Only revision tokens are accepted. Scores, policy selection and all scheduling
inputs come from the database. Stale revisions are rejected. New
`ScheduleAssessment` records store source, term, actor, schedule version or template
timestamp, a SHA-256 fingerprint including actual selected meetings, published
policy version, per-metric values/scores/weights, overall score, issues, and input
evidence. Repeated generations append separate records.

The existing transaction utility provides consistent input reads and atomic
assessment persistence, requiring a MongoDB replica set or Atlas. Only assessment
records are written. No course capacities, seat counts, schedules, term revisions,
assignments or policy records change. Assessment history comparison, student views,
reviews and certification are outside Requirement 169.

## Verification

- `node --test tests/quality-scoring.test.js tests/quality-assessment.test.js` in server.
- `node --test tests/*.test.js` in server; `npm test`, `npm run build`, `npm run lint` in client.
- Start Vite on port 5178 and run `node tests/quality-assessment-browser.cjs` in client
  with `NODE_PATH` pointing to Playwright. Endpoint and browser tests isolate their
  database/API boundaries without writing live records. Test score responses are
  calculated by the real deterministic scoring service.
