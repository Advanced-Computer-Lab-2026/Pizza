# REQ 143 — Advisor availability

Advisors manage their own availability in **Scheduling → My availability**.
The availability API uses the authenticated Advisor as the owner.

- Recurring weekly windows use **Africa/Cairo**. Each window must be at least
  as long as the appointment duration. Windows on the same weekday cannot overlap.
- Blocked dates cover full Cairo calendar days. Enter just the first date for a
  single day, or choose an inclusive range. The server converts each range
  to UTC instants using Cairo’s offset on the selected dates.
- Saving a block that overlaps a booked appointment is rejected. The availability
  edit and its conflict check run in the same transaction.
- Earlier partial-day blocks keep their original times when saved unchanged.
  Editing their dates replaces them with full-day blocks.
