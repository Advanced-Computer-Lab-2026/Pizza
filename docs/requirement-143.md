# REQ 143 — Advisor availability settings

Advisors manage their own availability at `/api/advisor-availability/me`.
The API is mounted behind the existing authenticated-session middleware and
Advisor role authorization. The authenticated `req.user._id` is always the
availability owner; the client cannot select another Advisor.

`AdvisorAvailability` stores recurring weekday windows as local `HH:mm`
wall-clock times alongside an IANA timezone. Blocked periods are stored as UTC
instants. The API validates IANA timezone identifiers with
`Intl.DateTimeFormat`; it does not expand recurring windows into concrete
appointment times. Block-period API timestamps use canonical UTC ISO format
(`YYYY-MM-DDTHH:mm:ss.sssZ`).

Timezone-aware slot generation and DST gap/repeated-time behavior are pending
for REQ 145. Do not add custom Date/Intl conversion logic for recurring windows
to this feature.

The repository does not yet define the jointly owned Feature 3 Appointment
model or its blocking statuses. Accordingly, this implementation does not
guess appointment fields/statuses and cannot check a proposed blocked period
against existing appointments. Before that safeguard can be implemented, the
Feature 3 team must agree the Appointment schema, blocking predicate, overlap
query, and concurrency protocol. Availability changes in this feature do not
read, move, update, or delete Appointment records.

The Sprint 3 specification text for duration bounds, timezone defaults, block
length bounds, and blocked-period overlap policy was not present in the
repository. No such bounds or defaults are added here. Appointment duration
must be a positive integer; windows on the same weekday may not overlap and
must be at least the configured duration.
