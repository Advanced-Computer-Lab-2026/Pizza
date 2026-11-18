# Academic workspace frontend redesign

The current interface uses a charcoal navigation rail, red primary actions and
gold highlights inspired by the German flag. Task groups and page search use the
same role permissions. The inbox supports All and Unread views, refresh and
marking individual updates read. Sign-in keeps password recovery and adds a
password visibility control. Major workflow screens load on demand.

The redesign is confined to `client/`. Backend routes, authorization, models and persistence rules remain unchanged. Existing academic workflows and API contracts are retained.

## Interface coverage

- Authentication, password recovery, profile and role-specific workspace shortcuts.
- Student and advisor directories, details, notifications and academic-term management.
- Course catalogue, CSV import, offering creation, publication, editing and deletion.
- Standard schedule templates, student assignment, advising drafts and scheduling preferences.
- Weekly schedules, registered courses, academic history, transcripts and wallet views.

`src/design.css` owns the shared black, crimson and gold palette, typography, spacing, responsive layouts and semantic status treatments. Fonts use the local system stack; the interface does not require a remote font service. Feature styles use shared tokens. Shared frontend components live under `src/ui/`.

## Requested usability criteria

| Criterion | Implementation |
| --- | --- |
| Consistency | Shared action buttons and SVG icons; standardized forms, tables, badges and feedback |
| Explicit navigation | Ordered breadcrumbs, sidebar navigation and task-specific Back, Cancel and Return to List actions |
| Search and filtering | Student/advising filters, course search/type filters, term search and offering search/publication filters |
| Saved work | Save, restore and discard local snapshots for catalogue courses, terms, offerings, templates, preferences and advising drafts |
| Clear feedback | Dismissible success/info/error toasts, persistent inline validation and accessible confirmation dialogs; no native alert/confirm/prompt calls |
| Invalid actions | Disabled submits and visible explanations for missing fields, invalid term dates, missing assignment templates, unchanged drafts, deadlines and schedule clashes |
| Scheduling | Time-proportional Week view, responsive Agenda view, meeting legends, summaries, room information, overlapping-event lanes and expandable editor previews |
| Conflict prevention | Selected-group overlaps and offering room/instructor checks appear before submit; assignment templates are checked before confirmation |
| Accessibility | Named fields, semantic headings/tables, current-page navigation, live feedback, focus indicators, skip link, dialog keyboard handling and reduced-motion/forced-color support |
| Responsive behavior | Sidebar becomes scrollable navigation; forms/cards collapse; wide tables and timetable scroll within their own regions; narrow screens initially use Agenda |

Local drafts are explicitly saved on the current device, scoped by account and task/record. They are separate from submitted server drafts and never contain authentication credentials. Successful submissions retire the corresponding local snapshot. Existing server validation and concurrency controls remain authoritative: another user can change availability after a preview loads.

## Verification

Run from `client/`:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

The tests cover API error handling, meeting conflicts, resource conflicts, chained/concurrent timetable layouts and preview mapping. Live browser checks exercised administrator, coordinator, advisor and advising-student navigation, catalogue search, local draft save/restore/discard, explicit cancellation, template previews and an existing student's Week/Agenda schedule. Desktop and narrow-screen layouts were inspected. Academic create/update/delete/assignment submissions were not performed against the live database during UI verification.

## Grading boundary

The supplied workbook was reviewed from the desktop attachment. **Functional
Requirements** rows 2–129 list requirements 1–128. **Non-functional Requirements**
rows 3–10, 14–15 and 20 cover information architecture, feedback, reversible
navigation, learnability, visibility, efficiency, error handling, satisfaction,
consistency, visual quality and regression of prior workflows.

| Workbook requirements | Interface entry points |
| --- | --- |
| 1–5 | Sign-in, password recovery, account menu and Notifications |
| 6–15 | Student directory and details, staff account lookup, Advisor management and assignment |
| 16–30 | Academic terms, catalogue, offerings and standard schedules |
| 31–49 | Weekly schedule, registered courses, normal swaps and advising slot requests |
| 50–64 | Advising directory, academic history, preferences and draft editor |
| 65–83 | Advising requests, mandatory removals, course eligibility, slot assignment, processing and reopening |
| 84–102 | Extra-hours review and settlement, wallet, financial records and reversals |
| 103–115 | Graduation plan creation and private drafts, submission review and exit exams |
| 116–121 | Calendar connection and Notifications. OAuth, event generation, email and reminders depend on existing server services |
| 122–128 | Pending work, schedule activity history, CSV exports and course CSV import |

The current server emits some, but not all, events listed in requirements
117, 119 and 120. For example, the Advisor’s notification on slot-change
withdrawal and Coordinator notifications for extra-hours, mandatory course
removal and financial reversal are absent from the associated server flows.
The probation email for requirement 118 also omits the termination warning
specified in its notes. The client displays persisted notifications and cannot
guarantee delivery of events the server does not create. These server gaps
are outside this frontend-only change. The audit maps the workbook to entry
points and records known gaps. It does not certify all backend behavior or the
subjective UI grade.

## Home and navigation update

Each role now lands on a dedicated Home page, separate from My profile. Profile access is the account button at the top right, with a user icon and an accessible name. The footer has been removed. Navigation is fixed below the header, scrolls independently and collapses to an icon rail; the toggle exposes its expanded state, and Escape collapses the panel and returns focus to the toggle. Narrow screens start collapsed and expand over the page with a dismiss control.

`src/workspaceNavigation.js` supplies both sidebar entries and Home shortcuts from the existing backend permissions. Coordinators no longer see administrator-only catalogue or academic-term tools; administrators do not see coordinator-only standard schedules. Normal students do not see advising-only wallet, history or preference tools. Profile is available from the account control and has no sidebar entry.

In the administrator/coordinator student directory, each student's name now opens their details. The redundant View Details button and its action column were removed. Advisor directories already use student names for navigation.
