# Requirement 177: invalidate stale schedule certifications

Backend-only implementation. No UI files or schedule processing/approval rules are changed.

Certification validity is computed automatically on every read, in the same MongoDB transaction snapshot as the source data. The stored `Certified` decision is historical evidence, not proof of current validity. No background job, manual invalidation request, or changes to individual schedule-editing routes are required.

A certification remains current only when its exact schedule revision, meeting/preference inputs, source identity, applicable published policy/version, score, and threshold still match the certified assessment and decision. The existing assessment engine rechecks hard rules and scoring without saving anything. Changed or deleted sources, changed policies, and failed validation yield `Invalidated` with `current: null`. Database/infrastructure errors propagate instead of being mistaken for successful validation.

`GET /api/quality-reviews/:id` keeps existing Coordinator/assigned-Advisor authorization. It returns `review.certification` with `supported`, `status`, `current`, and `message`. A stale review's effective `status` becomes `Certification Invalidated`; `recordedStatus` retains `Certified`. The original reports, decisions, actions and history remain untouched in storage and available under existing permissions.

`GET /api/my-schedule-quality` now returns verified certification information in its existing certification field. Only the student's own visible final schedule is eligible. Normal students must still have the same assigned timetable inputs as the certified template; retaining a template reference after an individual swap does not grant certification. Staff identities, private reasons and raw review evidence are excluded from the student certification response. The existing UI consumes the same response fields without code changes.

`certification.current` is non-null only for a valid certification and contains the assessment ID, certification time, schedule revision, policy version, score and threshold. Historical certification is never relabeled as current. No historical decision is deleted or rewritten. A new review/certification is needed after invalidation.

Run `node --test server/tests/current-certification.test.js`. The dependency-isolated tests execute the actual read services with mocked storage and assessment-engine collaborators. They cover stale revisions/policies/inputs, repeated reads, immutable history, source scoping, cursor cleanup, infrastructure errors, staff authorization, student privacy and template mismatches. Live MongoDB integration remains a separate check requiring installed server dependencies and a replica set/Atlas.
