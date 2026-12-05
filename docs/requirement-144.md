# REQ 144 — Global appointment policy configuration

This feature stores one global policy document that Coordinators and Administrators can view and edit. It contains booking and cancellation minimum lead times and zero or more reminder lead times, all expressed as minutes before an appointment. The initial form has no prefilled values; a staff member must enter values before the first save.

The API is mounted behind the existing authenticated-session middleware and Coordinator/Administrator role authorization:

- `GET /api/appointment-policies/current`
- `PUT /api/appointment-policies/current`

The first save uses `expectedVersion: 0`; later saves must include the version returned by the API. This prevents a stale editor from overwriting a newer policy.

REQ 144 owns configuration only. Appointment booking, cancellation, rescheduling, the shared Appointment model and statuses, and reminder scheduling/delivery are not implemented here. The Feature 3 team must agree how booking and cancellation services consume the values, and who owns reminder scheduling, delivery channels, deduplication, and the Appointment query contract. No policy values are seeded by this feature.

Reminder configuration currently stores timing only. Delivery channels are intentionally omitted pending confirmation from the formal requirement and the Feature 3 team; no reminder delivery is performed by this feature.

The source repository did not contain the Sprint 3 specification/workbook when this implementation was prepared. The configured fields therefore follow the approved project design proposal; exact specification wording and acceptance criteria remain to be checked against that source when available.
