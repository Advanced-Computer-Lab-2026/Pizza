# Requirement 168: Schedule quality policy configuration

The server initializes a shared policy on startup. It applies automatically across
academic terms. Coordinators can open **Scheduling > Schedule quality policy** and
save changes to weights, targets, or the certification threshold at any time.

| Metric | Default weight | Default target |
| --- | ---: | --- |
| Preference satisfaction | 30 | 90% |
| Idle gaps | 25 | 300 minutes per week |
| Daily workload balance | 15 | 120 minutes |
| Campus days | 15 | 4 days |
| Compactness | 15 | 85% |

The default certification threshold is 80. Each save appends a numbered snapshot
with the Coordinator and timestamp. Concurrent or stale saves receive HTTP 409.
Earlier shared versions and legacy term-specific policies remain available for
historical assessments. Current certifications require the active shared version.

The supported metrics are preference satisfaction, idle gaps, daily workload
balance, campus days and compactness. Zero weights exclude metrics. Positive
weights require scoring targets. At least one timetable metric must have a positive
weight because structured preferences may be unavailable, particularly for normal
student templates. Percent targets are 1-100, minute tolerances are at least 1 and
campus days are whole numbers from 1 to 7. The threshold may be 0-100 inclusive.

## APIs and storage

- `GET /api/quality-policies` returns metric definitions and shared policy history.
- `POST /api/quality-policies` accepts numeric `weights`, `targets`, `threshold`
  and the current `expectedVersion`.
- `QualityCriteria` stores the shared document at `term: null` using the existing
  unique term index. Startup inserts version 1 only when the shared document is
  absent, so subsequent restarts preserve Coordinator edits.

Both endpoints use the existing authenticated, active-account Coordinator
authorization middleware.

## Checks

- Client: `npm test`, `npm run build`, `npm run lint`.
- Server: `node --test tests/quality-policy.test.js` and `node --test tests/*.test.js`.
- UI: start Vite on port 5176, then run `node tests/quality-policy-browser.cjs`
  with `NODE_PATH` pointing to a Playwright installation. The UI test intercepts
  API responses. The server policy test isolates MongoDB operations while running
  the real policy, assessment and certification services.
- Live MongoDB persistence requires a configured database and is not exercised by
  the isolated tests.
