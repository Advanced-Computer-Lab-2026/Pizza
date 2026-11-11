# Requirements 90–94 — Extra-hours settlement

Workbook source: Functional Requirements A91:E95 and the Non-functional Requirements
sheet. Open **Advising requests → approved request → Payment and settlement** as
the owning Advising Student.

## Behavior and dependencies

| Requirement | Implementation |
| --- | --- |
| 90, dependency 87 | Explicit Pay now / next-installment choice with confirmation. Selecting a radio changes nothing on the server; approved requests remain Awaiting Payment Choice until confirmation |
| 91, dependencies 88/89 | Full wallet payment only with sufficient EGP balance; or Stripe TEST hosted Checkout. Successful server-verified payment activates approved hours/course eligibility. No card numbers, CVVs or gateway passwords are collected/stored by this application |
| 92, dependency 89 | Confirmed deferral creates one outstanding charge, links it to the next installment and immediately activates approved hours/courses, without a wallet/card charge |
| 93, dependency 90 | Failed/cancelled gateway attempts remain in history. Retry creates a new attempt after the previous hosted session is closed. An uncertain network response resumes the same idempotent attempt |
| 94, dependencies 90/91 | View/download an HTML payment receipt or deferral confirmation. Paid receipts show method and transaction reference. Deferral confirmations show installment, outstanding amount and confirmation date and explicitly state they are not paid receipts |

REQ1 active-session authentication, REQ87 approval, REQ88 ownership/itemized costs,
REQ89 wallet ledger, REQ59/60 active-hour/companion rules and REQ81 processing
blockers remain integrated. Activation means the approved allowance and courses
become usable by the Advisor; the system does not invent lecture/tutorial/lab
assignments. The Advisor finishes the draft using the existing slot-assignment flow.

Wallet debits, payment/deferred records, request status and history writes use
MongoDB transactions and the same academic-term lock as processing. Stable
references and unique payment/deferred/ledger indexes prevent double charging.
An open gateway attempt blocks wallet/deferral until it is reconciled or expired
at Stripe. Receipt downloads and every settlement action enforce student ownership.
The old settlement URL delegates to the same service instead of bypassing checks.

The UI retains the project's cards, crimson controls, confirmation dialogs and
responsive typography. It explains insufficient balance, disables duplicate actions,
preserves errors, provides explicit back/refresh/resume/cancel actions and shows
outstanding deferral separately from paid status. Tables and confirmations fit a
390px viewport. Downloaded HTML is escaped, self-contained and printable through
the browser (including Print → Save as PDF); no JavaScript is embedded.

## Stripe setup — action needed from you

Stripe test mode was selected. Neither credential was present during implementation,
so live Stripe-account calls have not been tested. Wallet/deferral and mock-provider
tests are complete; the gateway remains visibly unavailable until configured.

1. Obtain a **test** secret key from your Stripe sandbox/test account. Use an
   ordinary **sk_test_...** secret key. Live keys are rejected. No publishable key
   is needed because this integration redirects to hosted Checkout.
2. For local development, install/authenticate the official Stripe CLI and run:

   ```powershell
   stripe login
   stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,payment_intent.payment_failed --forward-to http://localhost:5000/api/payments/stripe/webhook
   ```

3. The listener prints a **whsec_...** signing secret. Append these settings to
   your existing ignored **server/.env**, preserving the current database/login
   settings. Enter actual secrets locally, not in chat or tracked files:

   ```dotenv
   STRIPE_SECRET_KEY=sk_test_your_value
   STRIPE_WEBHOOK_SECRET=whsec_your_value
   CLIENT_ORIGIN=http://localhost:5173
   ```

4. Keep the listener running. Restart the backend and frontend. If the backend's
   PORT differs from 5000, change the listener's destination accordingly. A hosted
   deployment instead needs a reachable HTTPS webhook and that endpoint's signing
   secret. The CLI secret and a Dashboard endpoint secret are different.

Only the raw-body, signed webhook endpoint bypasses browser-origin authentication.
HMAC signatures and a five-minute timestamp window are checked before processing.
The server retrieves the Checkout Session from Stripe and verifies test mode,
amount, currency, request/payment metadata and current provider status. Browser
return flags never establish payment success. Duplicate events are safe.

The adapter uses Stripe REST API version 2026-10-28.endive, with EGP amounts in minor
units. Checkout creation uses a stable idempotency key. Provider timeouts retain
the pending reservation so a second charge cannot be created from an ambiguous
response. Refresh/resume retries that same attempt.

Optional next-installment settings are NEXT_INSTALLMENT_REFERENCE and
NEXT_INSTALLMENT_DUE_DATE. Otherwise the linked reference is NEXT-W2026 for the
current term, and the confirmation honestly states the university will schedule
the date. No due date is invented.

Official references: [Checkout creation](https://docs.stripe.com/api/checkout/sessions/create),
[retrieve session](https://docs.stripe.com/api/checkout/sessions/retrieve),
[expire session](https://docs.stripe.com/api/checkout/sessions/expire),
[webhook signatures](https://docs.stripe.com/events/manage-webhook-endpoints),
[test cards](https://docs.stripe.com/testing).

## Manual testing with current data

The [four dedicated payment test accounts](payment-test-data.md) were removed
from the application database after manual testing, at the user's request.
The linked guide records their former scenarios and an explicit setup script
for future testing. Mostafa's data was preserved during cleanup.

Existing student: **Mostafa Ibrahim — 64-10009**.
Login: **mostafa.advising@student.guc.edu.eg / MostafaAdvising123!**.
His existing approved CSEN703 companion request is **EGP3,200**, ID
**6af4c2cceb43b77511b00250**. Its full course has four credits. Wallet balance is
**EGP1,800**, preserved at your request. No test payment, wallet top-up or deferral
was performed on the application database.

1. Open **Advising requests**, select his approved request, and find **Payment and
   settlement**. Expect amount EGP3,200, balance EGP1,800, Awaiting Payment Choice.
2. **90:** select Pay now and switch to Add to next installment without confirming.
   Refresh: request is still unsettled and nothing has been charged or activated.
3. **91 insufficient wallet:** select Pay now → University wallet. The full-wallet
   confirmation is disabled with an insufficient-balance explanation. No split
   payment is offered. Use **64-10901** from the dedicated test accounts for a
   successful wallet payment without changing Mostafa's balance.
4. **91 Stripe (after configuring keys):** Pay now → Stripe test Checkout → Continue
   to payment → Confirm. Only on Stripe's hosted page, use test card
   **4242 4242 4242 4242**, any valid future expiry and a three-digit test CVC.
   On return, the server verifies the result. Expect Paid and active hours/courses,
   with no wallet debit. The page can be refreshed if the webhook is still arriving.
5. **93 cancellation/retry:** before completing a successful payment, cancel/return
   from Checkout. If the session is still open, choose **Cancel checkout** in the
   portal and confirm. This expires the session at Stripe. Expect Cancelled in
   attempt history, inactive hours and **Retry Stripe Checkout** after selecting
   Pay now → Stripe. Retry uses a new attempt. A generic-decline test card is
   **4000 0000 0000 0002**; failed attempts can be retried once the previous session
   is closed. An open session may also be resumed on Stripe.
6. **92 alternative final branch:** use the unsettled request and select Add to
   next installment → Confirm installment deferral → Confirm. Expect Deferred,
   outstanding EGP3,200 linked to NEXT-W2026, immediate usable eligibility, and
   wallet balance unchanged at EGP1,800.
7. **94:** after payment or deferral, select View confirmation details and Download.
   Paid receipt: method, transaction reference, amount and date. Deferral: related
   installment, amount due and confirmation date, clearly labelled outstanding.
   The downloaded .html file can be opened and printed/saved as PDF in a browser.

Payment and deferral are mutually exclusive final branches. Test radio changes,
insufficient funds and gateway cancellation first; use a fresh approved request
for each other final settlement branch. A settled request cannot be paid/deferred
again. The automated tests reset isolated state to exercise every branch.

## Verification

- From server: node --test tests/extra-hour-settlement.test.js
  tests/extra-hour-review.test.js tests/advising-draft-schedule.test.js — **64 pass**.
- From client: node --test tests/paymentSettlement.test.js
  tests/extraHoursRequest.test.js tests/api.test.js — **25 pass**.
- Production build and targeted ESLint pass. Browser test:
  node tests/payment-settlement-browser.cjs, with Playwright available and frontend
  on port 5174. Every API and Stripe navigation is intercepted; no funds/cards are
  submitted. Covers explicit choice, insufficient/successful wallet, deferral,
  downloads, mobile layout, cancel/retry, return handling and forged-success flags.
- Live data checks were read-only. Actual Stripe-account validation awaits your
  test credentials; transaction concurrency uses model doubles rather than a real
  provider/replica-set stress test. Generated artifacts are under ignored
  .cache/req90-94.
