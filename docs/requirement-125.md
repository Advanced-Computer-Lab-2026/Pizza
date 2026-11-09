# Requirement 125 — Search schedule activity history

In **Schedule activity history** or an advising student's details, a Coordinator or Administrator can enter a student ID, staff name, or staff GUC email. Results update as the user types. Matching accepts part of any one field, ignores capitalization and trims surrounding spaces. Removing the search text preserves the selected action and dates. **Clear filters** resets all four controls.

| Requirement | Relationship to search |
| --- | --- |
| 122 — Pending-work dashboard | The sprint's declared prerequisite supplies workflow context. A Coordinator investigating a student's blocking step can use that student's ID to find earlier schedule actions. |
| 123 — Schedule activity history | Supplies the authorized global and student-specific records in newest-first order. Search uses the student ID, staff name and email recorded at the time of each action, so later account edits preserve historical matches. |
| 124 — Action and date filters | Search narrows the same result set. An entry must match the search text and every active action or date constraint. |
| 81 and 82 — Process and reopen | These transitions create the audit entries and capture the searchable identity fields. |
| 1 — GUC login | The history endpoints use the authenticated role to authorize reads. Search runs within the records returned for the current view. |
