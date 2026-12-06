# Requirement 168: Schedule quality policy configuration

Coordinators can open **Scheduling > Schedule quality policy**, select an existing
academic term, configure metric weights, scoring targets and a 0-100 certification
threshold, then publish. Existing form, feedback, confirmation and table styles are
reused; no stylesheet changes are required.

Each publication appends a numbered snapshot containing its settings, publishing
Coordinator and timestamp. Earlier versions are readable and cannot be edited
through this API. Changing settings prepares the next version. Concurrent or stale
publications receive HTTP 409 and must reload before publishing again. A unique
term index and an atomic, version-conditional append protect first and subsequent
publications without modifying academic-term or schedule records.

The supported metrics are preference satisfaction, idle gaps, daily workload
balance, campus days and compactness. Zero weights exclude metrics. Positive
weights require scoring targets. At least one timetable metric must have a positive
weight because structured preferences may be unavailable, particularly for normal
student templates. Percent targets are 1-100, minute tolerances are at least 1 and
campus days are whole numbers from 1 to 7. The threshold may be 0-100 inclusive.

## APIs and storage

- `GET /api/schedule-templates/terms`: existing Coordinator term selector.
- `GET /api/quality-policies/:termId`: metric definitions and published history.
- `POST /api/quality-policies/:termId/publish`: numeric `weights`, `targets`,
  `threshold` and `expectedVersion` (0 for the first publication).
- `QualityCriteria`: new collection with one document per term and append-only
  published snapshots. Its unique term index is awaited before publication.

Both policy endpoints use the existing authenticated, active-account Coordinator
authorization middleware. No assessment, scoring, review or certification workflow
is added; those belong to other requirements. No sample policies are seeded.

## Checks

- Client: `npm test`, `npm run build`, `npm run lint`.
- Server: `node --test tests/quality-policy.test.js` and `node --test tests/*.test.js`.
- UI: start Vite on port 5176, then run `node tests/quality-policy-browser.cjs`
  with `NODE_PATH` pointing to a Playwright installation. This isolated test uses
  intercepted responses; the application itself has no fixture data or fallback
  policies. Endpoint tests isolate database access using the existing test pattern.
- Live MongoDB persistence requires a configured database and is not exercised by
  the isolated tests.
