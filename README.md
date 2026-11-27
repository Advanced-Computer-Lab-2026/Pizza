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
- [How to use](#how-to-use)
- [API reference](#api-reference)
- [Tests](#tests)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## Motivation

Advising students need to coordinate course choices, schedule groups, approvals and academic records with several university roles. This project brings those workflows into one application, helps prevent schedule and resource conflicts, and gives each role access to the tasks and records it is responsible for. It was developed as the University Schedule Management System project for CSEN 704 / DMET 706.

## Build status

The repository contains a React client and an Express/MongoDB server. The project team has reported the following issues; their status against the current submission build has not been verified:

- **Large CSV imports:** importing CSV files with many records has not been reliable.
- **Notifications:** some expected notifications may not be delivered.
- **Server stability:** the backend has crashed frequently during use.

Known setup constraints verified from the repository:

- Workflows that use MongoDB transactions require a replica set or sharded MongoDB deployment.
- Google Calendar and Stripe features need their corresponding environment credentials and external service configuration.
- The client and server run as separate development processes. The client origin must match `CLIENT_ORIGIN` for write requests.

Verification status for this README update: the documented commands, routes, test files and screenshots were checked against the repository. Application tests and production builds were not run as part of this documentation change. Re-test the reported issues and update this list before evaluation.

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

![Student home workspace and weekly schedule](docs/screenshots/student-home.png)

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
   cd <repository-directory>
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

- **Google Calendar:** Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_TOKEN_ENCRYPTION_KEY` and, if needed, `GOOGLE_TIME_ZONE` in `server/.env`. Use the setup instructions in [`docs/requirement-116.md`](docs/requirement-116.md).
- **Stripe Checkout:** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` using Stripe **test-mode** credentials. See [`docs/requirements-90-94.md`](docs/requirements-90-94.md).
- **Email:** Configure the mail settings expected by the server's email services when using email features.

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

The server suites use Node.js's built-in test runner. Client unit tests use the same runner; separate `.cjs` files exercise selected browser workflows.

```sh
# Server tests: run from server
node --test tests/*.test.js

# Client tests: run from client
npm test

# Production client build: run from client
npm run build

# Client lint: run from client
npm run lint
```

Examples of focused suites (run from `server`):

```sh
node --test tests/advising-students-list.test.js
node --test tests/course-offering-create.test.js tests/course-offering-view.test.js
node --test tests/academic-history.test.js tests/academic-transcript.test.js
node --test tests/extra-hour-settlement.test.js
```

Some integration tests need a configured MongoDB database; check each test or its linked guide before running it. Browser test scripts may require the app and test data to be running. Tests that make real changes to configured databases or send real messages/payments should only use isolated development/test services and credentials.

## Contributing

Contributions are welcome from project teammates and reviewers. The system has a broad set of role-specific and database-backed workflows, so a change should include a focused explanation and a regression test where practical.

1. Open an issue or discuss the proposed change with the team.
2. Create a feature branch from the current main branch.
3. Make a focused change that follows the naming and formatting used in the affected area.
4. Run the relevant client or server checks and describe any checks that could not be run.
5. Open a pull request with the user-visible behavior, test evidence and any setup changes.

Do not include `.env` files, OAuth secrets, payment keys, personal records or real student data in commits, screenshots or pull requests.

## Credits

- Project theme and functional requirements: CSEN 704 / DMET 706 course materials, German University in Cairo.
- README structure guidance: [Great Learning - How to Write a README File](https://www.mygreatlearning.com/blog/readme-file/).
- Core framework and integration documentation: [React](https://react.dev/), [Vite](https://vite.dev/), [Express](https://expressjs.com/), [MongoDB](https://www.mongodb.com/docs/), [Mongoose](https://mongoosejs.com/docs/), [Google Calendar API](https://developers.google.com/calendar/api), [Stripe](https://docs.stripe.com/), and [PDFKit](https://pdfkit.org/).
- Add any tutorials, videos, code examples or other online sources actually used by the team here, including contributor names where appropriate.

## License

This application uses Stripe Checkout. The course README checklist calls for the Apache License 2.0 in this case. **The repository currently has no root `LICENSE` file**, so the team should confirm the intended project license and add the corresponding full license text before redistributing the project. Stripe's own service and SDK terms are separate from this application's license.
