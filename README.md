# University Schedule Management System

A role-based web application for managing academic schedules and advising workflows at the German University in Cairo (GUC). Students, advisors, coordinators and administrators use one system to plan and review schedules, manage academic records, and handle requests that were previously processed through separate, paper-based workflows.

## Table of contents

- [Motivation](#motivation)
- [Build status](#build-status)
- [Code style](#code-style)
- [Screenshots](#screenshots)
- [Technology stack](#technology-stack)
- [Features](#features)
- [Code examples](#code-examples)
- [Installation and configuration](#installation-and-configuration)
- [Local email testing for teammates](#local-email-testing-for-teammates)
- [How to use](#how-to-use)
- [API reference](#api-reference)
- [Tests](#tests)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## Motivation

Advising students need to coordinate course choices, schedule groups, approvals and academic records with several university roles. This project brings those workflows into one application, helps prevent schedule and resource conflicts, and gives each role access to the tasks and records it is responsible for. It was developed as the University Schedule Management System project for CSEN 704 / DMET 706.

## Build status

The application builds cleanly (`npm run build` in `client/`) and all 131 client unit tests pass (`npm test` in `client/`). Known limitations and issues tracked by the team:

- **Large CSV imports:** importing CSV files with a very large number of course or student records can be slow or require chunked uploads.
- **Notification delivery:** real-time updates rely on polling/refresh rather than WebSockets, and email delivery requires valid SMTP credentials.
- **MongoDB replica set requirement:** transactional workflows (such as schedule swaps, seat allocation, and wallet settlements) require a MongoDB replica set or Atlas cluster rather than a standalone local instance.
- **Optional external integrations:** Google Calendar sync and Stripe Checkout require valid OAuth / Stripe test-mode credentials in `server/.env`.
- **Origin matching:** the client and server run as separate processes, so `CLIENT_ORIGIN` in `server/.env` must match the frontend URL (`http://localhost:5173`) for authenticated write requests.

## Code style

- Server: CommonJS JavaScript, with `camelCase` for variables and functions, `PascalCase` for model constructors, and `UPPER_SNAKE_CASE` for environment variables.
- Client: ES modules and React components; component files use `PascalCase`, while helpers and hooks use `camelCase` (hooks start with `use`).
- Routes handle HTTP input and responses; reusable business rules and workflows are kept in `server/services/` and client helpers in `client/src/`.
- Follow the surrounding file's formatting and naming when adding code. The client ESLint configuration is in `client/eslint.config.js`.

## Screenshots

The screenshots below show the sign-in page and representative student and staff workspaces.

### Sign in

![University Schedule sign-in page](docs/screenshots/sign-in.png)

### Student home and weekly schedule

![Student home workspace and weekly schedule](docs/screenshots/student-home.jpg)

### Standard schedule management

![Coordinator standard schedule management](docs/screenshots/standard-schedules.png)

### Academic term administration

![Administrator academic terms page](docs/screenshots/academic-terms.png)

### Student directory

![Administrator student directory](docs/screenshots/student-directory.png)

## Technology stack

| Area | Technologies |
| --- | --- |
| Client | React 19, Vite 8, JavaScript, CSS |
| Server | Node.js, Express 5 |
| Database | MongoDB with Mongoose |
| Integrations | Google Calendar API and OAuth, Stripe Checkout, Nodemailer, PDFKit |
| Testing and quality | Node.js built-in test runner, ESLint, browser-based client test scripts |

The project uses the required MERN stack: MongoDB, Express, React and Node.js.

## Features

Features are shown according to application role and account type.

- **Accounts and permissions:** Sign in and out, password reset, session handling, role-based access for Students, Advisors, Coordinators and Administrators, and staff account status management.
- **Student and advisor administration:** Student directory with search, filters, pagination, workflow status, advisor assignment and advisor management.
- **Course catalogue and academic terms:** Manage course records and terms; create, browse, duplicate, update, publish and delete course offerings and their lecture, tutorial and lab groups.
- **Advising schedules:** Build and validate draft schedules, assign groups and meeting times, check seats and timetable conflicts, submit schedules for review, process or reopen schedules, and view schedule activity.
- **Student schedules:** View weekly and registered courses, manage scheduling preferences, make whole-schedule swaps and slot-change requests, review request history and receive notifications.
- **Advising workflows:** Review mandatory course removals, extra-hour requests and slot changes; view advising student lists, student details, workflow dashboards and assigned work.
- **Extra hours and finance:** Calculate request costs and eligibility, review and decide requests, pay from a wallet or Stripe test Checkout, defer eligible charges to a later installment, and view receipts and financial records.
- **Academic records and progression:** View academic history and transcripts, download transcript PDFs, create and review graduation plans and drafts, manage exit-exam requests, and view academic standing and eligibility.
- **Calendar and reminders:** Connect and sync schedules with Google Calendar; receive in-app notifications including reminders for open advising work approaching its deadline.
- **Administrative tools:** Manage standard schedule templates, student records, course offerings, academic terms, advisors, and notification or request workflows.

## Code examples

The following short examples are taken from the implementation. See the linked source files for full validation and error handling.

### Check whether an advising schedule can be processed

From [`server/services/advisingDraftSchedule.js`](server/services/advisingDraftSchedule.js):

```js
function canProcessSchedule(schedule) {
  return schedule?.scheduleType === 'Advising' && !requiresReviewAfterReopen(schedule) &&
    (editableStatuses.has(schedule.status) || reviewStatuses.has(schedule.status));
}
```

### Check meeting time overlap

From [`server/models/shared/meetings.js`](server/models/shared/meetings.js):

```js
function overlaps(a, b) {
  return a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
}
```

### Convert a term's graduation plan assignments

From [`client/src/graduationPlanForm.js`](client/src/graduationPlanForm.js):

```js
export function planTerms(terms, assignments) {
  return terms.map(term => ({ term: term.id, courses: Object.entries(assignments)
    .filter(([, value]) => value.split(':')[0] === term.id)
    .map(([course, value]) => ({ course, isExitExam: value.endsWith(':exit') })) }));
}
```

### Validate a Stripe Checkout return URL

From [`client/src/paymentSettlement.js`](client/src/paymentSettlement.js):

```js
export function checkoutAddress(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.stripe.com' &&
      !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
```

### Read a validated payment request ID after Checkout

From [`client/src/paymentSettlement.js`](client/src/paymentSettlement.js):

```js
export function paymentReturnRequest(search = window.location.search) {
  const id = new URLSearchParams(search).get('payment_request');
  return /^[a-f\d]{24}$/i.test(id || '') ? id : '';
}
```

## Installation and configuration

### Prerequisites

- Node.js `^20.19.0` or `>=22.12.0` (the installed Vite version requires this range).
- npm, included with Node.js.
- A MongoDB deployment. Use a replica set or sharded deployment for workflows that use MongoDB transactions.
- Git to clone the repository.
- Optional external services: Google OAuth and Calendar API for calendar sync; Stripe test-mode credentials for Checkout; SMTP settings if enabling email workflows.

### Set up the project

1. Clone the repository and open a terminal in its root directory.

   ```sh
   git clone https://github.com/Advanced-Computer-Lab-2026/Pizza.git
   cd Pizza
   ```

2. Install server dependencies:

   ```sh
   cd server
   npm install
   ```

3. Create the server environment file from the example. On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

   Set `MONGO_URI` and `AUTH_SECRET` in `server/.env`. `CLIENT_ORIGIN` defaults to `http://localhost:5173`. Keep real credentials private and do not commit `.env`.

4. Install client dependencies in another terminal:

   ```sh
   cd client
   npm install
   ```

5. Start the server and client in separate terminals:

   ```sh
   # Terminal 1
   cd server
   npm run dev
   ```

   ```sh
   # Terminal 2
   cd client
   npm run dev
   ```

6. Open [http://localhost:5173](http://localhost:5173). The API server uses port `5000` by default. Check that [http://localhost:5000/api/message](http://localhost:5000/api/message) returns JSON if the client cannot reach the server.

For automatic server restarts during development, run `npm run dev:watch` from `server`. The frontend is configured to use port 5173; stop an existing process on that port before starting another client. Configure test accounts and data using your development database and the team's approved seed/setup scripts. Do not use production credentials for local testing.

### Optional integrations

- **AI draft optimizer:** Start Ollama on the server machine and run `ollama pull qwen3:4b`. The default Ollama URL and model work locally without an API key. Override `OLLAMA_BASE_URL` or `OLLAMA_DRAFT_MODEL` in `server/.env` if needed. In an editable advising draft, use **Generate AI draft** to compare options, enter a refinement, or apply a choice. Coordinators can view **Records → AI draft audit trail**. The time-saved estimate uses `AI_DRAFT_MANUAL_BASELINE_SECONDS` (default 300 seconds) minus the elapsed time from first generation to apply, with a minimum of zero.

- **Google Calendar:** Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_TOKEN_ENCRYPTION_KEY` and, if needed, `GOOGLE_TIME_ZONE` in `server/.env`. Use the setup instructions in [`docs/requirement-116.md`](docs/requirement-116.md).
- **Stripe Checkout:** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` using Stripe **test-mode** credentials. See [`docs/requirements-90-94.md`](docs/requirements-90-94.md).
- **Email:** Configure the mail settings expected by the server's email services when using email features.

### Examination scheduling priorities (requirement 132)

Coordinators open **Exam preparation → AI priorities**, enter general preferences, and select **Generate timetables**. The integration calls the local Ollama Chat API with strict JSON output, `think: false`, and **`qwen3:1.7b`**. Only preference text and aggregate counts are sent.

On a tester's machine where Ollama and this model are already available, `OLLAMA_BASE_URL` defaults to `http://127.0.0.1:11434`; only local loopback HTTP addresses are accepted. `OLLAMA_TIMEOUT_MS` defaults to 60000 per attempt. Nothing installs, downloads, starts, or probes a model on application startup. A live inference happens only when the Coordinator requests interpretation.

The server accepts only `balanced`, `max_spacing`, or `compact`, with `low`, `medium`, or `high` spacing, daily-workload and compactness priorities. It maps them to fixed weights of 1, 3 and 6. Coverage, zero student clashes, exemptions and period slots are mandatory. Invalid model output triggers one retry. If Ollama fails, the Coordinator can retry with the same prompt.

Validated priorities and provenance are saved on the examination period and restored on reload. Concurrent edits are refused, and changed registrations or period configuration mark older priorities for review. Candidate timetable construction uses these saved priorities in the next tab.

The browser fixtures in `client/tests/exam-priorities-browser.cjs` and `client/tests/exam-recovery-browser.cjs` cover the AI request flow and retries. Use local Ollama for the live model check.

### Candidate examination timetables (requirement 133)

After AI interpretation, the application generates candidates automatically and opens **Choose a draft**. JavaScript builds up to three distinct alternatives using weighted greedy graph coloring over the configured dates and slots. All published non-exempt courses are included, including courses without registrations. Friday is excluded. Midterms default to 120 minutes and Finals to 180 minutes.

Courses with high weighted conflict counts are scheduled first. Slot scoring minimizes the number of overlapping student/exam pairs before applying preparation-gap, daily-workload and compactness penalties. Alternatives vary conflict-weight/degree orderings and predefined strategy multipliers; up to three passes of local moves strictly reduce clashes. The bounded heuristic does not prove global optimality. If only one distinct placement is found, the UI says so; unscheduled courses, unresolved course pairs and affected-student counts are exposed without student identities. Average preparation gap is elapsed time from each student's exam ending to their next exam starting, averaged across those successive pairs, in days.

Generation uses current AI priorities. The server rechecks registrations and period settings before saving all alternatives atomically and refuses stale or concurrent requests. The Coordinator can open any candidate in **Edit & publish**, adjust exam dates, times and durations, and publish once validation passes. **AI recommendation** is available for comparing generated candidates.

Interactive generation allows periods up to one year and 1500 configured date/time slots. If the search reaches its work budget, review any unscheduled courses. The browser fixture in `client/tests/exam-candidates-browser.cjs` uses the JavaScript scheduling engine.
## Local email testing for teammates

Every teammate can test emails in a browser at [http://localhost:8025](http://localhost:8025).
`localhost` means the computer running the app: each teammate starts their own
inbox and backend. Your local inbox is not automatically shared with other computers.
No Gmail credentials, Google OAuth setup or Docker installation is needed for this
email test setup. Calendar synchronization has its own OAuth requirements.

Complete the normal dependency and database setup above first. The commands below
work in Windows PowerShell, macOS and Linux terminals on x64 or arm64 computers.
For independent tests, each teammate should use a separate development database
with the necessary test accounts/data. If you share one database, take turns with
only one backend running: appointment email jobs are shared, so another running
backend can process an email into its own inbox instead of yours.

1. **Start the inbox** in a terminal from the project root:

   ```sh
   cd server
   npm run mail:inbox
   ```

   On its first run, this downloads the official Mailpit **v1.34.1** release for your
   operating system, verifies its pinned SHA-256 digest and extracts it. Internet
   access to GitHub is needed for this first download. Windows uses the included
   PowerShell `Expand-Archive` command; macOS/Linux use `tar`.
   Later runs reuse the downloaded tool. Keep this terminal open. If an inbox is
   already running locally, the command reports its URL and exits successfully.

2. **Start the backend in local email mode** in a second terminal from the project root:

   ```sh
   cd server
   npm run dev:mail
   ```

   Stop any existing backend on port 5000 before running this command. Use
   `dev:mail` in place of `dev` for this test session. It checks the inbox, loads
   your existing `server/.env` and overrides SMTP settings for this process only:
   local host `127.0.0.1`, SMTP port `1025`, no SMTP authentication or TLS, and
   sender `advising@guc.edu.eg`. It does not rewrite `.env`, change account emails,
   seed the database or require shared email passwords. All application emails
   handled by this backend session are captured locally.

3. **Start the frontend** in a third terminal from the project root:

   ```sh
   cd client
   npm run dev
   ```

4. Open both the [website](http://localhost:5173) and the
   [test inbox](http://localhost:8025). Sign into the website with an existing test
   account. Fake student addresses, such as Layla's, work as test recipients:
   emails appear in the local inbox and are not delivered to an external mailbox.
   Open an email to inspect its recipient, subject, text and appointment time.

### Appointment confirmation, rescheduling and reminder checks

- Book an appointment. Check the in-app notification and its confirmation email
  in the test inbox. Email work is checked every 30 seconds.
- Select **Reschedule**, choose a replacement slot and select **Confirm reschedule**.
  Check for **GUC Advising — Appointment rescheduled**, containing the new time.
  Selecting the first Reschedule button only opens the replacement form.
- Cancel or reschedule a booking at least 30 minutes before it starts and check
  the corresponding in-app notification and email. Any replacement slot also
  requires at least 30 minutes of booking notice.
- To test a reminder, have the Advisor open a window and book a slot at least
  30 minutes ahead. Keep the backend running until five minutes before the
  appointment. Check the notification bell and inbox, allowing up to 60 seconds
  for processing and UI polling.
- Cancelled and rescheduled original bookings stop generating reminders.
  A replacement booking has its own reminder time.

### Health check, stopping and troubleshooting

From `server/`, run:

```sh
npm run mail:check
```

This checks both the inbox web service and SMTP without sending an email.
If it fails, start `mail:inbox` first and make sure ports **8025** (web inbox) and
**1025** (SMTP) are free. If the first download is blocked, allow access to the
official GitHub release URL printed by the script and retry.
If emails do not appear, confirm that the backend was started with **`dev:mail`**,
that the intended action completed, and that you allowed time for the worker.
An earlier failed email delivery may wait up to five minutes before retrying.

Use **Ctrl+C** in the running inbox and backend terminals to stop them. Later,
start the backend with the normal **`npm run dev`** command to use the saved SMTP
configuration again. Downloaded binaries and messages from inboxes launched by
this script are kept under `server/.cache/mailpit/`, which is ignored by Git;
messages persist across inbox restarts. Each teammate has their own copy. Capture
testing verifies generated emails and SMTP handoff; delivery to real external
inboxes is a separate test.

Mailpit source, supported releases and license: [official Mailpit repository](https://github.com/axllent/mailpit).

## How to use

1. Start MongoDB, then start the server and client as described above.
2. Sign in with an account configured for the relevant role. Available pages and actions depend on role and student type.
3. Students can review their schedule and available academic workflows. Advising students can also manage their advising-related requests, history, plans and finances.
4. Advisors can find advising students, edit and review draft schedules, and handle assigned requests.
5. Coordinators can review work queues, manage schedule templates and make decisions for workflows assigned to the Coordinator role.
6. Administrators can manage academic terms, catalogue courses and course offerings, along with administrative records.
7. Sign out when finished. Integrations such as Google Calendar and Stripe Checkout require their optional configuration first.

## API reference

The API is served from `http://localhost:5000/api`. Most routes require an authenticated session, and access is restricted by role. These examples are representative; see `server/app.js` and `server/routes/` for request fields, response shapes, query parameters and the complete route list.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Authenticate a user session. |
| `GET` | `/api/advising-students` | List advising students for an Advisor; supports search and filters. |
| `GET` | `/api/academic-history/me` | Get the signed-in advising student's academic history. |
| `GET` | `/api/academic-history/students/:id/transcripts/:year` | Get an advising student's transcript for an attended year (Advisor or Coordinator). |
| `GET` | `/api/schedules/me` | Get the signed-in student's schedule. |
| `PUT` | `/api/schedules/students/:id/draft` | Save an advising student's draft schedule (authorized staff). |
| `GET` | `/api/course-offerings` | List course offerings (Administrator). |
| `POST` | `/api/schedules/extra-hours-requests/:id/settlement` | Settle an approved extra-hours request (Student). |

Successful responses are JSON except document downloads such as transcript PDFs. The server returns JSON error messages for failed API requests. Check the route middleware before calling a route because authorization rules vary by role.

## Tests

Both the server and client test suites use Node.js's built-in test runner (`node --test`), covering role authorization, schedule validation, offering management, academic transcripts, graduation plans, extra-hour payments, and UI workflow logic.

### Run all tests

```sh
# Server test suites (run from server/)
node --test tests/*.test.js

# Client unit tests (run from client/)
npm test

# Client lint and production build (run from client/)
npm run lint
npm run build
```

### Representative test suites (8 of 50+ automated suites)

| # | Test suite | What it verifies | Command |
| --- | --- | --- | --- |
| 1 | `server/tests/advising-draft-schedule.test.js` | Advising draft creation, role restrictions, timetable conflict checks, seat allocation, prerequisites, and optimistic version locking. | `node --test tests/advising-draft-schedule.test.js` |
| 2 | `server/tests/course-offering-create.test.js` | Administrator course offering creation, lecture/tutorial/lab group capacities, and rejection of unauthorized roles. | `node --test tests/course-offering-create.test.js` |
| 3 | `server/tests/academic-history.test.js` | Academic history grouping (completed, current, remaining), mandatory failed/unattended retake rules, and role-scoped access. | `node --test tests/academic-history.test.js` |
| 4 | `server/tests/extra-hour-settlement.test.js` | Wallet payment, Stripe test Checkout URL validation, webhook signature verification, and charge deferral. | `node --test tests/extra-hour-settlement.test.js` |
| 5 | `server/tests/graduation-plan-create.test.js` | Advisor graduation-plan creation, offering availability checks, exit-exam linking, and rejection of invalid/forged payloads. | `node --test tests/graduation-plan-create.test.js` |
| 6 | `server/tests/pending-work-dashboard.test.js` | Coordinator-only authorization, derived student workflow statuses, and grouped actionable request summaries. | `node --test tests/pending-work-dashboard.test.js` |
| 7 | `server/tests/exit-exams.test.js` | Single-failed-course exit-exam eligibility evaluation, duplicate-request prevention, and Coordinator approve/reject workflow. | `node --test tests/exit-exams.test.js` |
| 8 | `client/tests/` (via `npm test`) | 131 client unit tests covering swap request rules, submitted graduation-plan filters, workspace role navigation, and payment return handling. | `cd client && npm test` |

### Verified client test output

```text
✔ REQ 111 combines status, Advisor, and inclusive date range in the list query
✔ REQ 112 sends Student ID, Advisor name, and Advisor GUC email through the backend search parameter
✔ REQ38 defines exactly the four statuses, each with a distinct badge and explanation
✔ REQ35 toggles desired groups without duplicates and keeps them sorted
✔ coordinators only see the academic tools authorized by the existing backend
ℹ tests 131
ℹ pass 131
ℹ fail 0
```

> **Note:** Integration tests in `server/tests/` bind a local HTTP test server and require a configured test MongoDB instance in `server/.env`. Use isolated development/test credentials rather than production data.

## Contributing

Contributions are welcome from project teammates and reviewers. The system has a broad set of role-specific and database-backed workflows, so a change should include a focused explanation and a regression test where practical.

1. Open an issue or discuss the proposed change with the team.
2. Create a feature branch from the current main branch.
3. Make a focused change that follows the naming and formatting used in the affected area.
4. Run the relevant client or server checks and describe any checks that could not be run.
5. Open a pull request with the user-visible behavior, test evidence and any setup changes.

Do not include `.env` files, OAuth secrets, payment keys, personal records or real student data in commits, screenshots or pull requests.

## Credits

- **Course & Requirements:** CSEN 704 / DMET 706 — Advanced Computer Lab, Media Engineering and Technology, German University in Cairo (Assoc. Prof. Mervat Abuelkheir and the teaching assistant team).
- **README Structure Guide:** [Great Learning — How to Write a README File](https://www.mygreatlearning.com/blog/readme-file/).
- **Official Documentation:** [React](https://react.dev/), [Vite](https://vite.dev/), [Express](https://expressjs.com/), [MongoDB](https://www.mongodb.com/docs/), [Mongoose](https://mongoosejs.com/docs/), [Node.js Test Runner](https://nodejs.org/api/test.html), [Google Calendar API](https://developers.google.com/calendar/api), [Stripe Checkout](https://docs.stripe.com/payments/checkout), [Nodemailer](https://nodemailer.com/), and [PDFKit](https://pdfkit.org/).
- **Video & Online Learning References:** [Net Ninja — MERN Stack Tutorial (YouTube)](https://www.youtube.com/playlist?list=PL4cUxeGkcC9iJ_KkrkBZWZRHVwnzLIoUE) and [Traversy Media — Express & MongoDB REST API Tutorials (YouTube)](https://www.youtube.com/@TraversyMedia).

## License

This project integrates **Stripe Checkout** for test-mode extra-hours payments and is licensed under the **Apache License, Version 2.0**.

```text
Copyright 2026 Team Pizza (CSEN 704 / DMET 706 — German University in Cairo)

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

See the full license text in [`LICENSE`](LICENSE). Third-party services and SDKs (including Stripe and Google Calendar API) remain subject to their respective terms of service.
