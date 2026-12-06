# REQ 146 — Student appointment cancellation and rescheduling

## Scope and source

This implementation follows the working scope supplied for REQ 146: Advising Students view their own appointments, cancel appointments subject to the configured cancellation notice, and reschedule by reserving a replacement slot. The formal Sprint 3 requirements workbook was not available in the repository during implementation, so no additional acceptance criteria are claimed here.

No notifications, reminders, calendar integration, advisor-side notes, completion, or no-show workflow is added.

## API and authorization

The existing `/api/appointments` router remains behind authenticated-session middleware and the Student role gate. The service derives the `StudentProfile` from the authenticated user. It scopes reads and mutations by that profile and does not accept client-supplied ownership, advisor, status, duration, end time, purpose, timezone, or policy fields.

- `GET /api/appointments/mine` returns all appointments for the authenticated Advising Student, ordered by start time, including Advisor display name and appointment status.
- `POST /api/appointments/:id/cancel` accepts an empty object and returns 404 for a missing or non-owned appointment. Only `Booked` appointments can be cancelled.
- `POST /api/appointments/:id/reschedule` accepts only `{ "startAt": "<canonical UTC ISO timestamp>" }`. The server derives all replacement fields and retains the original purpose and Advisor.
- `GET /api/appointments/:id/reschedule-slots?fromAt=<UTC ISO>&toAt=<UTC ISO>` returns candidate slots only when the appointment belongs to the authenticated StudentProfile and is still `Booked`. It derives the original Advisor and `durationMinutes` snapshot from the appointment, applies that Advisor's current recurring availability and blocked periods, excludes the source appointment from other-booking overlap checks, and applies the current booking-notice policy. Foreign appointments return 404. The final reschedule mutation independently repeats validation inside its transaction.

## Cancellation policy semantics

Cancellation reads the current global AppointmentPolicy inside the transaction. The configured `cancellationNotice.minimumLeadTimeMinutes` is compared with the time remaining until the appointment. Cancellation is rejected only when remaining time is **less than** the configured notice; exactly at the boundary is allowed. Past appointments are therefore rejected even when the configured value is zero.

REQ 145’s booking policy snapshot remains unchanged. Cancellation uses the current policy as requested for REQ 146; policy changes can therefore affect existing appointments’ cancellation eligibility.

## Rescheduling behavior

Rescheduling enforces both the current cancellation notice for the original appointment and the current booking notice for the replacement. The existing appointment’s duration and purpose are retained. The replacement uses the Advisor’s current availability timezone and must fit a current recurring window, 15-minute start cadence, blocked-period rules, and non-overlap constraints. A replacement must be a different start instant.

The original appointment remains in the collection with status `Rescheduled`, `rescheduledAt`, `rescheduledBy`, and `rescheduledTo`. The replacement is a new `Booked` appointment with `rescheduledFrom`. Those records are created/updated in one transaction; a failed reservation rolls back both changes. The existing status contract is unchanged, and only `Booked` blocks availability.

The original Advisor is retained even if the Student’s current advisor assignment has changed. No existing appointment is silently transferred.

The rescheduling UI labels the original Advisor returned by the owned appointment slot endpoint. A changed default duration does not change the duration snapshot of an existing appointment.

## Concurrency and deployment

Cancellation and rescheduling increment the same StudentProfile and AdvisorAvailability revision documents used by booking. Destination overlap is checked inside the transaction using the existing half-open interval rule. Conditional `Booked` status updates prevent repeat transitions. These guarantees require a replica-set or sharded MongoDB deployment through the existing transaction helper; there is no non-transactional fallback.

## Added Appointment fields

- `cancelledAt`, `cancelledBy`: cancellation audit data.
- `rescheduledAt`, `rescheduledBy`, `rescheduledTo`: history on the prior appointment.
- `rescheduledFrom`: link from replacement appointment to its prior record.

Reasons are not collected because they are optional and not confirmed by the available formal requirement. The booking policy snapshot is not extended: cancellation explicitly uses the current policy, and each replacement stores the policy version and booking notice used for its creation.
