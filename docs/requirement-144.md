# REQ 144 — Fixed appointment policy

The server applies one appointment policy across all advisors.

| Rule | Time before the appointment |
| --- | --- |
| Minimum booking notice | 30 minutes |
| Minimum cancellation or rescheduling notice | 30 minutes |
| Student reminder | 5 minutes |

Slot searches and booking requests enforce the booking notice. Rescheduling
applies the cancellation notice to the original booking and the booking notice
to the replacement. The reminder worker sends an in-app reminder and queues
email delivery for appointments that are still booked at the reminder time.

The rules are active at startup. The Coordinator and Administrator policy
editor and its API were removed.
