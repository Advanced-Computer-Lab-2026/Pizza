# University Schedule Management System — Sprint 1 analysis

Reviewed 1 November 2026. This is an implementation review, not a claim of evaluation marks earned. Application source was not changed.

## Scope and source

The system is a centralized GUC web platform for students, advisors, coordinators and administrators, supporting schedule preparation and the replacement of paper advising processes.

The authoritative scope is the supplied `CSEN704 - 5 - University Scheduling System Requirements (Project).xlsx`, sheet **Functional Requirements**, column F. Requirement numbers are in column A; requirement N is on worksheet row N+1. The workbook is source material, not instructions to execute scripts, send emails, populate databases or implement all future features.

Sprint 1 contains **46 requirements, totaling 121 marks**: **1–23, 25–34, 49–58, 61, 89 and 128**. The remaining 82 functional requirements belong to Sprint 2. The non-functional grading sheet assigns its criteria to Sprint 3. Missing later-sprint workflows are therefore not Sprint 1 omissions.

The repository has implementation paths for all 46 Sprint 1 requirements, but this does not establish complete compliance. The main confirmed problems are destructive CSV-import rollback and advisor addition changing existing staff accounts. Several requirements have code but no dedicated regression tests or live integration verification.

## Architecture and domain

- `client/src/App.jsx`: React entry point for authentication, profile, notifications, student management, advisors, terms and catalogue. Specialized components implement offerings, standard schedules, advising drafts, academic history, transcripts, preferences and wallet views.
- `server/app.js`: Express application, authentication and authorization, and the core account/catalogue/term endpoints. `server/index.js` connects MongoDB and starts the server.
- `server/routes/`: feature routers. `server/services/`: timetable validation, seat allocation, template updates, student assignments, academic history, transcript generation and workflow presentation.
- `server/models/`: Mongoose entities. A `User` has one of four roles; `StudentProfile.studentType` distinguishes Normal and Advising students, giving the five stakeholder categories in the workbook.
- `Course` is a catalogue record; `CourseOffering` delivers it in a term and contains meeting groups. `ScheduleTemplate` serves normal-student groups; `Schedule` records a student's assignment. `AcademicHistory` contains results; `SchedulingPreference` contains ranked student preferences.
- Sessions use HTTP-only cookies, stored token hashes and account/version checks. Passwords are hashed. Server routes enforce roles rather than relying solely on hidden UI controls.
- Assignment and offering operations use MongoDB transactions and a shared term lock. A replica set or sharded MongoDB deployment is necessary; isolated test doubles do not verify deployment topology or actual concurrency.

## Requirement traceability

**Present** means an identifiable implementation path was found, not that every acceptance condition was independently exercised. **Gap** means a specific mismatch or incomplete path was identified. **Conditional** requires external configuration or live confirmation. References below are relative to the repository root.

| REQ | Sprint 1 capability | Assessment and implementation evidence |
|---|---|---|
| 1 | GUC login | Present: `server/app.js:329`, `models/User.js`, `utils/passwords.js`; active account and role-specific email checks, no public signup. |
| 2 | Email OTP password reset | Conditional: `app.js:351`, `services/resetEmail.js`; expiry, attempt limit and one-time consumption exist. Local mode logs the OTP when SMTP is absent; inbox delivery was not verified. |
| 3 | Logout | Present: `app.js:394`; deletes session and clears cookie. |
| 4 | Own profile | Present: `app.js:401`, `client/src/App.jsx:957`; student attributes, advisor and current schedule status. |
| 5 | Notifications/read state | Present: `app.js:418` and `:917`, notification UI; event generation for future workflows belongs to Sprint 2. |
| 6 | All-student directory/status | Present: `services/studentDirectory.js`, `app.js:506`; current-term workflow state, blocker and update time. Existing directory tests pass. |
| 7 | Student search | Present: `app.js:506`, student-management UI; ID, name and email query path. |
| 8 | Student filters | Present: `app.js:432` and `:506`; filter choices and combined filtering, covered in directory tests. |
| 9 | Student details | Present: `app.js:654`, selected-student view in `App.jsx`. |
| 10 | Activate/deactivate user | Gap in UI reach: `app.js:695` supports arbitrary user IDs and revokes sessions, but the status toggle in `App.jsx:2116` is on student details. No equivalent general staff-account management path was found. |
| 11 | Add advisor/name lookup | Gap: `app.js:733` and `:769`; unknown names are guessed from email, and existing non-advisor staff can have their role/password replaced. See findings. |
| 12 | Remove advisor | Present with history consistency concern: `app.js:843`; preserves activity records and revokes sessions, but does not close advisor-assignment history when clearing assignments. |
| 13 | Advisor addition/removal email | Conditional/gap: `services/advisingEmail.js`; SMTP is optional and errors are swallowed. Success does not prove email delivery. |
| 14 | Assign/reassign advisor | Present: `app.js:663`, `AdvisorAssignmentHistory`; transactional assignment/history updates. README references a dedicated test file that is absent. |
| 15 | View assigned advisor | Present: `app.js:401`, profile UI displays name and GUC email. |
| 16 | Create academic term/dates | Present with validation gap: `app.js:929`, `models/AcademicTerm.js`; date fields exist but no server-side chronological ordering check was found. |
| 17 | Update academic term/dates | Present with same validation gap: `app.js:1009`; preference deadline enforcement exists separately. |
| 18 | Create catalogue course | Present: `app.js:1094`, catalogue UI and `models/Course.js`; includes elective/Huma types and prerequisites. |
| 19 | View catalogue/details | Present: `app.js:1161` and `:1177`, catalogue UI. |
| 20 | Update catalogue course | Present: `app.js:1204`, catalogue edit form. |
| 21 | Delete catalogue course | Present: `app.js:1300`, catalogue deletion UI. |
| 22 | Create offering/groups | Present: `routes/courseOfferings.js`, `services/courseOfferings.js`, `CourseOfferingCreate.jsx`; dedicated tests pass. |
| 23 | View offerings/details | Present: same router, `CourseOfferingsView.jsx`; dedicated tests pass. |
| 25 | Update offerings/slots | Present: `services/courseOfferingUpdates.js`; version, clash and capacity protection; dedicated tests pass. |
| 26 | Delete offerings/slots | Present: `services/courseOfferingDeletes.js`; assignment/reference checks; dedicated tests pass. |
| 27 | Publish/unpublish offerings | Present: `services/courseOfferingPublication.js`; published-offering gating and reference protection; dedicated tests pass. |
| 28 | Create standard template | Present: `services/scheduleTemplateCreation.js`, `ScheduleTemplatesView.jsx`; dedicated tests pass. |
| 29 | Update standard template | Present: `services/scheduleTemplateUpdates.js`; dedicated tests pass. |
| 30 | Assign/reassign normal student group | Present: `services/studentScheduleAssignment.js`; processed schedule creation and transactional seat updates; dedicated tests pass. |
| 31 | Weekly schedule and visibility | Present: `routes/schedules.js`, `services/scheduleView.js`, `WeeklySchedule.jsx`, `WeeklyCalendar.jsx`; incomplete advising drafts hidden, versioned review validation checked. Sprint 2's mark-ready action is not required here. |
| 32 | Registered courses/credit totals | Present: `services/registeredCourses.js`, `RegisteredCourses.jsx`; draft selections are not registrations. |
| 33 | Registered course slot details | Present: `services/registeredCourseDetails.js`, `RegisteredCourses.jsx`. |
| 34 | Eligible swap destinations | Present: `services/scheduleSwapDestinations.js`, `SwapDestinations.jsx`; exact course-code set and term matching. Swap submission/completion are Sprint 2. |
| 49 | Download/print processed schedule | Present: `client/src/scheduleExport.js`; HTML download and print path with final-status gating. The requirement does not demand PDF here. Browser printing was not exercised. |
| 50 | All advising students | Present: `routes/advisingStudents.js`, `AdvisingStudentsView.jsx`; includes other advisors' students; tests pass. |
| 51 | Advising-student search | Present: same router/view; partial ID/name/email search; tests pass. |
| 52 | Advising-student filters | Present: same router/view; combined advisor, major, reason, status and pending-request filters; tests pass. |
| 53 | Advising-student details | Present: same router/view; any advisor can open an advising student; tests pass. |
| 54 | Academic history | Present: `services/academicHistory.js`, `AcademicHistory.jsx`; completed/current/remaining sections and access restrictions; tests pass. |
| 55 | Academic-year transcript | Present: `routes/academicHistory.js`, `Transcript.jsx`; attended years, terms and makeup results; tests pass. |
| 56 | Transcript PDF | Present: `services/transcriptPdf.js`, transcript download endpoint; dedicated PDF tests pass. |
| 57 | Scheduling preferences | Present: `routes/schedulingPreferences.js`, `SchedulingPreferences.jsx`; priority and deadline checks; tests pass. |
| 58 | Staff view preferences during drafting | Present: `routes/schedules.js:76`, `AdvisingDraftSchedule.jsx`; latest preferences sorted by priority with update time. Draft editing additionally exists but has limitations described below. |
| 61 | Mandatory-course candidates | Present: `services/academicHistory.js:47`, `AcademicHistory.jsx:85`; failed/unattended courses, later passes and approved-removal handling; existing test passes. |
| 89 | Wallet balance/history | Present: `routes/wallet.js`, `WalletView.jsx`; own advising-student wallet, debit/credit history, balance after transaction and references. No dedicated wallet test file found. |
| 128 | Course CSV import | Gap: `app.js:1360`; preview and upsert paths exist, but invalid prerequisites can delete existing courses and writes are not atomic. |

## Prioritized findings

### 1. High: CSV import can delete existing catalogue courses (REQ 128)

At `server/app.js:1388`, pass 1 updates existing records and clears their prerequisites before pass 2 resolves prerequisite codes. When a code is unknown, `app.js:1448` deletes every course whose code appears in the upload. This includes courses that existed before the import, despite the comment describing deletion of newly created courses only. Errors during other writes can also leave partial changes because the import has no enclosing transaction.

Concrete trigger: upload a row updating an existing course and reference a nonexistent prerequisite. The existing course is updated in pass 1, then deleted in the error branch. This violates the explicit rule that an invalid file imports no rows and can leave offering/history references dangling. This is a static code finding; no destructive reproduction was run.

Recommended correction: resolve and validate all prerequisite references before writing, then perform the full upsert in a MongoDB transaction. Remove the broad delete-based rollback. Add regression cases for invalid prerequisites on existing courses, mixed new/existing rows, and failure midway through persistence.

### 2. High: adding an advisor overwrites other staff roles and passwords (REQ 11)

`server/app.js:781` rejects an existing active advisor, but does not reject an existing Coordinator or Administrator. At lines 802–804, that account is changed to Advisor and given a replacement password. The UI also labels such an account eligible to add (`client/src/App.jsx:1010`). A coordinator entering an administrator's email can therefore remove that person's administrator role and replace their credentials.

Recommended correction: reject accounts with incompatible roles and separate advising membership from identity/credential management. Use an authoritative existing staff name rather than `nameFromEmail` for unknown addresses. The workbook's login note says credentials already exist; confirm whether creating new advisor identities is intended before retaining that extension. The routes additionally authorize Administrators for REQ 11/12 although the workbook lists Coordinator; treat this as a role-policy deviation to resolve.

### 3. Medium: email success is not tracked (REQ 2/13)

Password reset has a development console fallback (`services/resetEmail.js`); actual inbox delivery requires SMTP. Advisor emails are skipped without SMTP and SMTP exceptions are only logged (`services/advisingEmail.js:51–69`), while the caller returns successful membership modification. Generated advisor passwords are printed to server logs at line 35 and returned by the addition endpoint.

Recommended correction: configure and verify email delivery in the evaluation environment, record failures for retry, and avoid logging plaintext credentials. Neither SMTP configuration nor real delivery was checked, and no emails were sent during this review.

### 4. Medium: advisor removal leaves open assignment history (REQ 12/14)

Removal clears `StudentProfile.assignedAdvisor` at `app.js:866`, but does not close the associated `AdvisorAssignmentHistory` records. The reassignment route does close them. Removing an advisor can therefore leave historical rows representing a current assignment that no longer exists.

Recommended correction: close affected history intervals and clear assignments in one transaction, preserving previous records. Verify removal followed by reassignment.

### 5. Medium: term ordering is not validated (REQ 16/17)

The create/update handlers parse dates, and the schema checks date types and required fields, but neither checks term start before end or teaching dates inside the term. Reversed valid dates can be saved through the API and disrupt `getCurrentTerm()` and deadline-based behavior. Recommended correction: validate the complete resulting term on both create and partial update; define intended deadline boundaries explicitly.

### 6. Medium: account-status UI covers students only (REQ 10)

The backend status endpoint is general, but the UI toggle is available through a selected student's details. The workbook says “user account,” which includes staff. Add a staff-account selection/status path if the evaluation expects all roles, or obtain an explicit narrower acceptance interpretation.

### 7. Supporting draft editor is not a finished advising workflow

REQ 58 asks staff to view preferences during draft work. The project also exposes a draft-write endpoint. `services/advisingDraftSchedule.js` checks published offerings, prerequisites, eligible groups and timetable clashes, but does not check/increment/decrement slot capacities and does not check the advising deadline. It marks every Core course Mandatory through `categoryFor`, independently of the failed/unattended candidate logic. It also requires every offered component's slot when saving a selected course.

These are limitations of extra implemented behavior, not a reason to mark all Sprint 2 scheduling requirements missing in Sprint 1. Before extending this editor for Sprint 2, connect it to shared seat accounting and deadline/mandatory-course rules. REQ 74 will also require saving incomplete schedules with missing slots. In particular, draft references should not make assigned-seat counts misleading for the already implemented offering-management screens.

## Verification performed

| Check | Result | Limit |
|---|---|---|
| Backend `node --test --test-reporter=tap tests/*.test.js` | **310 passed, 0 failed** | First sandbox run encountered local HTTP `EACCES`; successful rerun used approved execution outside the sandbox. Tests use persistence/authentication doubles. |
| Frontend `npm.cmd test` | **19 passed, 0 failed** | API-response and download helper tests, not complete UI journeys. |
| Frontend `npm.cmd run build` | **Passed** | Production bundling confirms compilation, not functional completeness. |
| Frontend `npm.cmd run lint` | **Failed: 5 errors, 2 warnings** | Existing errors in `AdvisingDraftSchedule.jsx`, `ScheduleTemplatesView.jsx`, `SchedulingPreferences.jsx`; hook-dependency warnings in `App.jsx` and `SchedulingPreferences.jsx`. |
| Live MongoDB/SMTP/browser verification | **Not performed** | No database seed scripts, real emails, destructive imports or live user-account mutations were executed. |

The automated suites emphasize offerings, templates, normal-student assignment, advising directories, academic history, transcripts, preferences and draft editing. Passing these tests does not prove the untested import/advisor paths correct. There are no dedicated checked-in test files for authentication, advisor membership/assignment, CSV import or wallet history in `server/tests`. Some shared authentication behavior is exercised through feature tests.

The README refers to `server/tests/advisor-assignment.test.js`, which is absent. Its transcript section also describes a fixed latest historical term; the actual `utils/currentTerm.js` selects an active term, otherwise the most recently started term, otherwise the next upcoming term. Update this documentation to avoid misleading demo setup.

## Evaluation data and source ambiguities

The workbook's **Evaluation DB** sheet asks for 10 advising students with academic/profile attributes, all CS/DMET courses, 10 electives, 5 advisors, 1 coordinator and 1 administrator. Seed and enhancement scripts exist, but script existence is not evidence that the current database contains these records. Verify counts, curriculum coverage, current-term dates, published offerings and representative schedules before evaluation. Do not automatically run destructive reseeding to satisfy this checklist.

Two workbook details need interpretation rather than silent correction: the REQ 13 dependency cell B14 contains the numeric value `46338`, and the REQ 50/51 notes say `XX-XXXX` while their example `64-12345` has five digits after the dash. The implementation uses the example's `XX-XXXXX` format. The curriculum sheet also has a cached total of zero for DMET 502 in G50 despite D50:F50 containing 2, 2, 2; verify the intended total before treating that cached value as course data.

## Next work, restricted to Sprint 1

1. Fix CSV validation/transaction behavior and staff-role overwrite first, with focused regression tests.
2. Complete advisor email/error handling and assignment-history consistency; establish verified staff identities.
3. Add chronological term validation and resolve the account-status UI scope.
4. Clear existing frontend lint failures and correct README test/setup instructions.
5. Exercise each stakeholder's Sprint 1 journey against a disposable MongoDB replica set with the required evaluation dataset, including real test email delivery and browser printing/downloads.

Do not require swap execution, slot-change approval, extra-hours settlement, graduation-plan approval, OAuth calendar synchronization, workflow reminders or activity/financial exports for this Sprint 1 review. Those are Sprint 2 requirements even where models or helper services already anticipate them.
