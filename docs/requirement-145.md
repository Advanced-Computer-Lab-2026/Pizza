# REQ 145 — Advising student appointment booking

## Scope

An authenticated Advising Student can browse live slots for the Advisor assigned to their `StudentProfile` and book one with purpose `Schedule Review`, `Extra Hours`, `Graduation Plan`, or `Other`. The server derives the student, assigned Advisor, duration, end instant, status, and policy snapshot. It does not accept trusted identity or scheduling fields from the browser.

REQ 145 does not implement cancellation, rescheduling, reminder delivery, email, notifications, or calendar synchronization. Those operations may extend the shared Appointment model in later Feature 3 requirements.

## Shared Appointment contract

The `Appointment` model uses the `appointments` collection. `student` references `StudentProfile`; `advisor` references `User`. `startAt` and `endAt` are UTC instants. `durationMinutes` and `timeZoneAtBooking` snapshot the availability used when booking. `purpose` uses the four REQ 145 values. `bookedAt` records booking time; `policySnapshot` records the global policy version and minimum booking notice applied at booking.

Statuses chosen for the shared contract:

- `Booked`: active and blocks availability.
- `Cancelled`, `Rescheduled`, `Completed`, `NoShow`: do not block availability.

REQ 145 creates only `Booked` appointments. Later requirements own status transitions. Future statuses may be extended by the team, but availability queries must use one shared blocking-status predicate rather than treating every status as active.

## Slot calculation

Weekly windows remain local weekday and `HH:mm` values in the Advisor’s IANA timezone. Blocked periods and appointments are UTC instants. Slot generation resolves each local window boundary with `@js-temporal/polyfill` Temporal APIs; it does not calculate timezone offsets manually.

To make DST behavior explicit, a local window occurrence with an ambiguous or nonexistent boundary is skipped for that date (`disambiguation: 'reject'`). Candidate starts use a 15-minute grid anchored at the window start. Duration is elapsed minutes between UTC instants. A slot must fit entirely inside its window and requested range, meet the configured minimum booking notice, and have no half-open interval overlap with a blocked period or a `Booked` appointment. The overlap predicate is `aStart < bEnd && bStart < aEnd`, so adjacent appointments are allowed.

The 15-minute slot cadence and DST gap/fold policy are implementation choices because the available REQ 145 wording does not specify them. They should be confirmed by the Feature 3 team before release.

Slot searches and booking requests require at least 30 minutes of notice under the fixed appointment policy.

## Concurrency and availability edits

Booking runs in the shared transaction helper and increments `AdvisorAvailability.bookingRevision` before rechecking availability and overlapping appointments. Availability edits increment the same revision in a transaction, then reject blocked periods that overlap a `Booked` appointment. Booking also writes `StudentProfile.appointmentBookingRevision` in the same transaction, so a concurrent advisor reassignment conflicts with the booking write. A transaction retry re-reads the committed assignment; if the conditional student lock no longer matches the Advisor read earlier in that attempt, booking returns `409` without creating an appointment. The existing availability form `version` remains separate, so booking does not cause a spurious stale-form conflict.

MongoDB must run as a replica set or sharded cluster for this guarantee. The existing transaction helper intentionally has no non-transactional fallback.

## APIs

- `GET /api/appointments/my-advisor/slots?fromAt=<UTC ISO>&toAt=<UTC ISO>` — Advising Student only; derives assignment from the authenticated profile.
- `POST /api/appointments` — accepts only `{ "startAt": "<UTC ISO>", "purpose": "Schedule Review" }`. The server rechecks the slot under the Advisor lock before inserting.

Both are mounted behind session authentication and the Student role gate. The service additionally requires an Advising profile and a currently active assigned Advisor.

The student calendar uses `fromDate` and `throughDate` (both inclusive Cairo dates in `YYYY-MM-DD` format) to fetch availability for a month or a selected day. That range may span up to 31 Cairo calendar dates. Searches using `fromAt` and `toAt` use the 31 UTC calendar date limit.

The appointment records the policy version and minimum booking notice that applied when it was booked.

For a window crossing a fall-back DST transition, distinct instants can share the same local wall-clock time. Slot responses include the corresponding UTC offset (`localOffset`) and the student UI displays it with the IANA timezone so those choices remain distinguishable. The existing behavior for ambiguous or nonexistent window boundaries remains to skip that window occurrence for that date.
