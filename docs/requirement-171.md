# Requirement 171: Student schedule quality assessment

Both Normal and Advising Students can open **Schedule quality and certification**
on their existing home dashboard once their schedule is final. Advising Students
also have the same read-only section in Weekly schedule. Existing student card
styles, loading/retry controls and Requirement 170 assessment details are reused.
No stylesheet, policy, assessment-generation or schedule-assignment rules change.

## Ownership and revision binding

`GET /api/my-schedule-quality` derives the student exclusively from the authenticated
user and resolves the same current term used by the schedule viewer. It accepts no
student, schedule, assessment, template, term or policy identifier. Optional
`expectedVersion` and `expectedUpdatedAt` tokens reject stale dashboard requests.

Normal Students must have a final assigned/published schedule under the existing
visibility rules. Advising Students must have a Processed schedule. Private drafts
and review-only advising schedules expose no assessment. The endpoint is GET-only;
students remain blocked from all existing staff policy/assessment endpoints.

Normal assessments are scoped to the student's actual assigned template and term.
Advising assessments are scoped to the student's own schedule, student and term.
Stored course/offering/slot selections, selected meetings, bachelor season and
structured preferences must match the final timetable. Missing evidence and
mismatches are excluded, without exposing another template revision's scores.
Raw preferences, input snapshots, staff identities and internal facts are omitted
from student responses.

Requirement 169 assesses drafts/templates before processing/publication, so its
recorded source revision can precede the final student's version. Processing may
increment a version while leaving teaching inputs unchanged. This view verifies
those actual inputs, shows the student's final version separately, and preserves
the assessment's original source revision, timestamp and policy version. It never
rewrites history or claims the assessment was generated for a later version.

The newest matching assessment under the current published term policy is preferred.
If only an earlier published policy matches, its stored scores are explicitly
labelled historical. A record whose policy/version cannot be verified is withheld.
Applicable metrics and explanations are shown; excluded metrics are explained
separately. Scores are read from persisted assessments, never recalculated here.
The existing transaction utility keeps timetable, preferences, policy and assessment
reads consistent and requires the same MongoDB replica set/Atlas support as Req169.

## Certification support limitation

Requirements 168-170 provide a certification threshold but no certification decision
model, records or read API. Requirement 171 therefore returns `certification.status:
null` and `supported: false`; the UI reports **Unavailable** and directs the student
to their Coordinator. A score meeting the threshold is never presented as a
certification decision. Showing an actual recorded certification status remains
blocked until that separate certification persistence/workflow exists. No decision
data, schema, automatic certification or certification write endpoint is invented.

## Verification

- Server: `node --test tests/student-schedule-quality.test.js`, then the existing
  full suite with `node --test tests/*.test.js`.
- Client: `npm test`, `npm run build`, `npm run lint`.
- Browser: Vite on port 5180 and `node tests/student-schedule-quality-browser.cjs`
  with `NODE_PATH` pointing to Playwright. Both roles, dashboard retries, version
  mismatches, policy history, mobile tables and the Advising weekly view are covered.
- Tests isolate persistence/API boundaries without writing live records. Production
  has no sample assessment data or hardcoded score/certification fallback.
