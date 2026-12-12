# GUC Portal — Test Accounts, Database Changes & Sprint 2 Testing Guide

This document records the **current Sprint 2 test data**, **verified test credentials**, and step-by-step paths through the Sprint 2 Functional Requirements. Requirements quoted or summarized below are from the attached Functional Requirements workbook; they are test guidance, not additional user instructions.

> [!NOTE]
> Passwords are hashed in MongoDB. The listed core, graduation and payment test passwords were checked against the stored hashes. Do **not** run `server/seed.js`; it deletes and recreates the database. The fixture scripts below are additive and preserve existing student work.

---

## 1. Database Edits & Additions Summary (Sprint 2 Organization)

### A. Database changes for this setup
- Preserved the existing users, students, academic histories, requests, schedules, wallets and payment records. No existing account or record was deleted.
- Added five isolated Advising Student payment fixtures (`64-10901`–`64-10905`) using `server/scripts/add-payment-test-data.js`. The script uses existing catalogue/course data and checks for collisions before it writes.
- Added the `61-10906` Normal Student with a processed group-2 schedule that has a different course set from the swap pool. Its used slot counts were incremented, so the fixture meets both the group and seat rules.
- Added tagged baseline examples using `server/scripts/add-sprint2-baseline-states.js`: a Pending whole-schedule swap (`64-10002`), a Pending MATH103 lecture change (`64-10008`), a Pending exit-exam request (`64-10014`), and an Accepted graduation plan for Farah with `CSEN1003` marked as an exit-exam course. Removed Farah's older Approved exit-exam request so Req 108 can be tested by submitting a fresh request. The plan, existing Omar Submitted plan, and Layla private Draft show all three plan states.
- Added three labeled MATH103 lecture examples in W2026: a free alternative group for Yasmine, a zero-capacity full group, and a group that overlaps the room/time used by `CSEN1001`. Existing slots, enrollments and schedules were retained.
- Settled one payment-test request through the production settlement service as Wallet/Paid (`64-10901`, EGP 3,200), and one as Deferred (`64-10903`, EGP 3,200). This created the payment, wallet and installment records through the same application flow used by the UI.
- Added one explicitly tagged synthetic Failed Stripe-test attempt to `64-10902`; it did not contact Stripe or charge anything. Use the portal's Retry action with Stripe's decline test card to exercise the sandbox callback path.
- Used Coordinator review to reject Salma's original Pending extra-hours request with a recorded response, while leaving Hana's Pending request and adding a fresh, valid Pending approval example for Mostafa. Use one pending row for approval and another for rejection.
- Added Omar Sameh (`64-11818`, `omar.eissaismail@student.guc.edu.eg`) as an Advising Student for Req 118 using `server/scripts/add-omar-sameh-probation-test.js`. His academic history has 14 passed CS curriculum courses across `W2024`–`S2025` (78 completed credits, GPA 3.70), his standing is Probation in both `S2025` and current `W2026`, and his advisor is Dr. Sarah Smith. His W2026 schedule is an empty Draft. Both warning email markers are unset; setup did not send an email.
- Current term is `W2026`; advising deadline is `2026-12-20` and swap deadline is `2026-12-22`. Earlier terms and the 2027 graduation-planning terms are available for historical/forward-plan tests.

### B. Payment test accounts
All five use `PaymentTest123456!`. Each has an approved extra-hours request for EGP 3,200 unless noted.

| Student | ID | Email | Wallet balance | Request state | Use |
| :--- | :--- | :--- | ---: | :--- | :--- |
| Wallet Payment Test | `64-10901` | `wallet.payment.test@student.guc.edu.eg` | EGP 1,800 after payment | Paid by Wallet | Receipt, transaction and wallet history |
| Stripe Payment Test | `64-10902` | `stripe.payment.test@student.guc.edu.eg` | EGP 0 | Approved; tagged synthetic failed gateway attempt | Gateway retry and sandbox callback |
| Installment Payment Test | `64-10903` | `installment.payment.test@student.guc.edu.eg` | EGP 0 | Deferred | Confirmation and deferred-charge history |
| Cancellation Payment Test | `64-10904` | `cancel.payment.test@student.guc.edu.eg` | EGP 0 | Approved, awaiting payment choice | Separate gateway cancel/retry scenario |
| Sufficient Wallet Test | `64-10905` | `sufficient.payment.test@student.guc.edu.eg` | EGP 5,000 | Approved, awaiting payment choice | Sufficient balance; can be used for another Wallet payment |

`stripe.payment.test` has insufficient wallet funds for the EGP 3,200 request; `sufficient.payment.test` currently has enough. `wallet.payment.test` demonstrates a successful paid request but its remaining balance is now EGP 1,800.

### C. Existing workflow examples verified in the database
- Normal students have processed schedules; the current swap-request examples include Pending and Withdrawn. Nour's earlier completed request was removed to allow a fresh Req 35 submission; completing her new request will create a current Completed example. Six existing students have no W2026 schedule; advising drafts, Ready for Student Review and Processed schedules are also present.
- Requests include Pending and resolved SlotChange, WholeSwap, MandatoryRemoval, ExtraHour and ExitExam examples. Extra-hours include Approved-awaiting-payment, Paid, Deferred, Withdrawn, Refunded and Cancelled states.
- Graduation plans include Layla's private Draft, Omar's Submitted plan, and Farah's Accepted plan. Schedule activity history includes both Processed and Reopened actions across multiple students and staff.
- The catalogue, published course offerings and multiple academic terms already exist. The W2026 MATH103 offering includes the free, full and intentionally conflicting groups above for inspecting remaining capacity and conflict handling.
- Reset Nour's old completed W2026 swap so she can repeat Req 35: removed the Completed request and reset Nour's and Youssef's paired schedules to Processed, retaining their current groups (Nour Group 1, Youssef Group 2). Nour's Withdrawn request remains as a resolved example; Youssef can complete Nour's fresh request.
- Final audit snapshot after the Req 118, exit-exam and swap fixture updates: **30 users, 22 student profiles, 10 academic terms, 67 courses, 23 offerings, 16 schedules, 26 requests, 5 graduation plans, 5 payment transactions, 2 deferred charges and 5 schedule-history records**. Omar's two academic-standing history rows are for `S2025` and `W2026`. The current term remains `W2026`.

---

## 2. All Verified Login Credentials

### Staff & Administration Accounts
| Full Name | Role | Email | Password | Advising Status | Primary Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Admin User** | Administrator | `admin@guc.edu.eg` | `AdminPass123456!` | — | Req 10, 16–27, 98–102, 123–128 |
| **Prof. Mohamed Abdelrahman** | Coordinator | `coordinator@guc.edu.eg` | `CoordinatorPass123456!` | — | Req 6–9, 11–14, 28–30, 43–48, 59–60, 62–87, 98–102, 109–113, 120–127 |
| **Dr. Sarah Smith** | Advisor | `sarah.smith@guc.edu.eg` | `AdvisorPass123456!` | Active | Main Advisor for Layla (`64-10003`), Karim (`64-10004`), Salma (`64-10006`), Ahmed (`64-10011`), Omar Khaled (`64-10013`), Farah Nabil (`64-10014`) |
| **Dr. Hassan Ali** | Advisor | `hassan.ali@guc.edu.eg` | `HassanPass123456!` | Active | Advisor for Mariam (`64-10005`), Hana (`64-10007`), Dina (`64-10012`); second advisor for draft privacy check |
| **Dr. Tarek Mahmoud** | Advisor | `tarek.mahmoud@guc.edu.eg` | `StaffPass123456!` | Active | Advisor for Nouran (`64-10010`) |
| **Ali Mahmoud** | Advisor | `ali.mahmoud@guc.edu.eg` | `AdvisorPass304100!` | Active | Advisor for Yasmine (`64-10008`) |
| **Dr. Mona El-Sayed** | Advisor | `mona.elsayed@guc.edu.eg` | `MonaPass123456!` | Active | Advisor for Mostafa (`64-10009`) |

### Normal Student Accounts (`W2026` Processed / Swap-Completed Schedules)
| Full Name | Student ID | Major / Sem | Current W2026 Group | Email | Password | Sprint 2 Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Nour Mohamed** | `61-10000` | CS · Sem 3 | **Group 1** | `nour.sobh@student.guc.edu.eg` | `Nour12345678` | Schedule reset to Processed; submit a fresh Group 1 → 2 swap request (Req 35, 39) |
| **Youssef Medhat** | `61-10001` | CS · Sem 3 | **Group 2** | `youssif.eissa@student.guc.edu.eg` | `YoussefPass123456!` | Matching schedule reset to Processed; can complete Nour's fresh request (Req 36–38) |
| **Omar Ahmed** | `61-10002` | CS · Sem 3 | **Group 1** | `omar.ahmed@student.guc.edu.eg` | `OmarPass123456!` | Has the pre-seeded Pending Group 1 → 2 request |
| **Swap Mismatch Test** | `61-10906` | CS · Sem 3 | **Group 2** | `mismatch.swap.test@student.guc.edu.eg` | `NormalMismatch123!` | Same destination group as Youssef, but only 2 of his 3 courses; must not see Omar's request |

### Advising Student Accounts (13 Core Profiles; Payment Profiles Above)
| Full Name | Student ID | Major / Sem | Standing | Advisor | W2026 Schedule | Wallet | Email | Password | Sprint 2 Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Omar Sameh** *(Req 118 test account)* | `64-11818` | CS · Sem 5 | **Probation** | Dr. Sarah Smith | **Draft** (empty) | EGP 2,500 | `omar.eissaismail@student.guc.edu.eg` | `OmarSameh123456!` | **Req 118** (two consecutive probation terms; 14 passed courses / 78 credits) |
| **Layla Ahmed** | `64-10003` | CS · Sem 3 | Probation | Dr. Sarah Smith | **Processed** (2 courses) | EGP 1,500 | `layla.advising@student.guc.edu.eg` | `LaylaAdvising123456!` | Req 82 (Reopen), Req 118 (Probation), Req 123–126 (Activity History) |
| **Karim Hassan** | `64-10004` | CS · Sem 5 | Probation | Dr. Sarah Smith | **Draft** (1 course) | EGP 2,000 | `karim.advising@student.guc.edu.eg` | `KarimAdvising123456!` | Req 59 (Probation 25% allowance / extra hours blocked) |
| **Mariam Adel** | `64-10005` | CS · Sem 5 | Good Standing | Dr. Hassan Ali | *None yet* | EGP 1,000 | `mariam.advising@student.guc.edu.eg` | `MariamAdvising123456!` | Req 62 (Create brand-new draft from scratch) |
| **Salma Nabil** | `64-10006` | DMET · Sem 4 | Good Standing | Dr. Sarah Smith | *None yet* | EGP 2,500 | `salma.advising@student.guc.edu.eg` | `SalmaAdvising123456!` | Req 65–69 (Pending Mandatory-Removal request) |
| **Hana Mostafa** | `64-10007` | CS · Sem 5 | Good Standing | Dr. Hassan Ali | **Draft** (1 course, 5 failed) | EGP 3,000 | `hana.advising@student.guc.edu.eg` | `HanaAdvising123456!` | Req 63–78 (Mandatory courses, removal, eligible courses, slots), Req 83–96 (Extra hours) |
| **Yasmine Amr** | `64-10008` | DMET · Sem 2 | Good Standing | Ali Mahmoud | **ReadyForReview** (1 Pending slot-change) | EGP 1,200 | `yasmine.advising@student.guc.edu.eg` | `YasmineAdvising123!` | **Req 40–48** (Slot-change full lifecycle) & **Req 81** (Process schedule) |
| **Mostafa Ibrahim** | `64-10009` | CS · Sem 8 | Good Standing | Dr. Mona El-Sayed | **Draft** (empty, bachelor-eligible) | EGP 5,000 | `mostafa.advising@student.guc.edu.eg` | `MostafaAdvising123!` | **Req 60** (Bachelor Project + companions) & **Req 97–102, 127** (Financial Records & Reversals) |
| **Nouran Sherif** | `64-10010` | DMET · Sem 6 | Good Standing | Dr. Tarek Mahmoud | *None yet* | EGP 500 | `nouran.advising@student.guc.edu.eg` | `NouranAdvising123!` | Directory & filtering tests |
| **Ahmed Tamer** | `64-10011` | CS · Sem 1 | Good Standing | Dr. Sarah Smith | **Draft** (2 validation issues on `MATH103`) | EGP 3,500 | `ahmed.advising@student.guc.edu.eg` | `AhmedAdvising123!` | **Req 79–80** (Validation issues, fix slots, mark Ready for Student Review) |
| **Dina Magdy** | `64-10012` | DMET · Sem 3 | Probation | Dr. Hassan Ali | *None yet* | EGP 800 | `dina.advising@student.guc.edu.eg` | `DinaAdvising123!` | Account status / Probation filtering |
| **Omar Khaled** *(NEW)* | `64-10013` | CS · Sem 10 | Good Standing | Dr. Sarah Smith | *None yet* | EGP 4,000 | `omar.khaled@student.guc.edu.eg` | `OmarKhaled123456!` | **Req 103–107 & 110–114** (Graduation Plans) |
| **Farah Nabil** *(NEW)* | `64-10014` | CS · Sem 10 | Good Standing | Dr. Sarah Smith | *None yet* | EGP 3,500 | `farah.nabil@student.guc.edu.eg` | `FarahNabil123456!` | **Req 108, 109, 115** (Exit Exams) |

---

## 3. Step-by-Step Sprint 2 Testing Guide

### Req 24 — Duplicate Course Offerings Into a Target Term
- **User**: Administrator (`admin@guc.edu.eg` / `AdminPass123456!`)
- **Steps**:
  1. Open **Course catalogue → View course offerings**.
  2. Click **Duplicate offerings from previous term**.
  3. Select source term **`W2026`** and target term **`SU2027`** (or **`S2027`**).
  4. Click **Duplicate offerings**.
  5. **Verify**: Copies are created as **Unpublished drafts** with `assigned = 0`, recalculated remaining capacity equal to max capacity, room/instructor conflict flags, and any existing offering in the target term skipped (not overwritten). In source `W2026`, open **MATH103** first: group 3 is full (zero seats) and group 4 deliberately overlaps the `CSEN1001` room/time, so the copied draft should retain the conflict for review.

---

### Req 35–39 — Whole-Schedule Swaps (Normal Students)
- **Users**:
  - Omar Ahmed (`omar.ahmed@stomaudent.guc.edu.eg` / `OmarPass123456!`) — **Group 1**, pre-seeded Pending request to Group 2
  - Youssef (`youssif.eissa@student.guc.edu.eg` / `YoussefPass123456!`) — **Group 2**, matching course set
  - Swap Mismatch Test (`mismatch.swap.test@student.guc.edu.eg` / `NormalMismatch123!`) — **Group 2**, different course set
  - Nour (`nour.sobh@student.guc.edu.eg` / `Nour12345678`) — **Group 1**, for submitting, withdrawing and completing a fresh request
- **Steps**:
  1. **Req 35 (Submit)**: Log in as **Nour**, open **Swaps**. Verify current Group 1 is auto-populated and read-only, select desired **Group 2**, and submit. Under **My swap requests**, verify the new request is **Open** (Req 38).
  2. **Req 36 (Exact match filter)**: Log in as **Swap Mismatch Test** (Group 2) and open **Swaps → Open swap requests**. Omar's request must not appear: the group matches, but this test schedule has a different subject set.
  3. **Req 39 (Withdraw)**: Return to **Nour** and withdraw the request. Verify it becomes **Withdrawn** and cannot be withdrawn again.
  4. To test completion, log in as **Nour** again and submit a second request for **Group 2**. Log in as **Youssef** (Group 2) and open **Swaps → Open swap requests**. Nour's new request should appear without her identity because the schedules match (Req 36). If Omar's other pending request is also listed, leave it open while testing Nour's request. Click **Complete swap** on Nour's request (Req 37).
  5. **Verify**: Nour moves to Group 2 and Youssef to Group 1, including all lecture/tutorial/lab slots; registered subjects are unchanged and the request becomes **Completed**. Omar remains in Group 1 with his own request still open. Check both swap histories and notifications (Req 38, 117).

---

### Req 40–48 — Advising Student Slot-Change Requests
- **Users**:
  - Yasmine (`yasmine.advising@student.guc.edu.eg` / `YasmineAdvising123!`)
  - Ali Mahmoud (`ali.mahmoud@guc.edu.eg` / `AdvisorPass304100!`) or Coordinator (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`)
- **Steps**:
  1. **Req 40 & 41 (Student Submit & View)**: Log in as **Yasmine**, open **Requests → Slot changes**. View her existing **Pending** `MATH103` request and status/response details. Click **Request** (opens the popup modal) to submit a new request for another assigned component if available.
  2. **Req 42 (Student Withdraw)**: On a **Pending** card, click **Withdraw request** and confirm. Verify status becomes **Withdrawn** (Approved/Rejected/Withdrawn cards cannot be withdrawn). *(Re-submit a Pending request if you withdrew the only one, so you can test staff review below.)*
  3. **Req 43–46 (Staff List, Search, Filter, Details)**: Log in as **Ali Mahmoud** (sees his assigned students) or **Coordinator** (sees all). Open **Requests → Slot changes**.
     - **Req 44**: Type `64-10008`, `Yasmine`, or `MATH103` in the search bar (filters automatically).
     - **Req 45**: Filter by **Status** (`Pending`), **Advisor**, **Course**, and **Submitted from/to** dates. Click underlined **Clear filters** to reset.
     - **Req 46**: Click **View details** to open the details popup modal.
  4. **Req 47 (Compare Alternatives)**: Inside the modal, inspect remaining seats and clash checks. MATH103 group 2 is the free alternative; group 3 has zero seats; group 4 overlaps the `CSEN1001` room/time and is the deliberate conflict case.
  5. **Req 48 (Approve or Reject)**: Select a valid replacement slot (no clash, seats > 0), enter an optional response note, and click **Approve** (or **Reject**). Verify seat counts and Yasmine's schedule update atomically while staying **Ready for Student Review** until processed.

---

### Req 59 & 60 — Advising Rules, Credit Allowance & Bachelor Project
- **Req 59 (Probation 25% Reduced Allowance & Rules)**:
  - Log in as **Dr. Sarah Smith** (`sarah.smith@guc.edu.eg` / `AdvisorPass123456!`), open **Advising students**, and select **Karim Hassan** (`64-10004`, Sem 5, Probation).
  - Verify advising reason, **25% reduced credit-hour allowance** (rounded up from 30 → 23 hrs), workflow status, and that **extra hours are blocked** for probation students.
- **Req 60 (Bachelor Project & Companion Courses)**:
  - Log in as **Dr. Mona El-Sayed** (`mona.elsayed@guc.edu.eg` / `MonaPass123456!`), open **Advising students → Mostafa Ibrahim** (`64-10009`), and open his W2026 draft schedule.
  - Verify **Bachelor-project eligibility = Eligible**.
  - Add **`REQ60-BPROJ`**, select **Winter** or **Spring**, assign its lecture group, and save.
  - Request extra hours for companions **`CSEN703`**, **`CSEN704`**, **`REQ60-GERMAN`**, and **`REQ60-SEMINAR`** (check **Bachelor-project companion courses**, 14 hours).
  - Approve as **Coordinator** (`coordinator@guc.edu.eg` → **Requests → Extra hours**).
  - Log in as **Mostafa** (`mostafa.advising@student.guc.edu.eg` / `MostafaAdvising123!`), open **Requests → Extra hours**, view details, and settle via **Wallet** or **Next installment**.
  - Return as **Dr. Mona** and add the 4 companion courses and their lecture slots to Mostafa's draft.

---

### Req 62–78 — Draft Schedule Creation, Mandatory Courses, Removal & Slot Assignment
- **Req 62 (Create Open Draft + Preferences)**:
  - Log in as **Dr. Hassan Ali** (`hassan.ali@guc.edu.eg` / `HassanPass123456!`), open **Advising students → Mariam Adel** (`64-10005`), and click **Create draft schedule**. Verify any submitted scheduling preferences are displayed alongside the draft builder.
- **Req 63 & 64 (Mandatory Courses & Request Mandatory Removal)**:
  - As **Dr. Hassan Ali**, open **Hana Mostafa** (`64-10007`, 5 failed courses) → **Edit draft schedule**.
  - Select mandatory courses first (Req 63) and observe credit-hour tracking (Req 73).
  - Click **Request removal** on a mandatory candidate, choose a valid reason code (`FirstMakeup`, `SecondMakeup`, `Completed157Hours`, or `RestrictedPair`), enter a reason, and submit (Req 64).
- **Req 65–69 (Coordinator Reviews Mandatory-Removal Requests)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`), open **Requests → Course removals**.
  - Search by student ID (`64-10006` or `64-10007`), course code, or advisor name/email (Req 66).
  - Filter by **Advisor**, **Status** (`Pending`), and **Submitted dates** (Req 67).
  - Click **Open request** to open the details popup modal (Req 68), enter a response note, and click **Approve** or **Reject** (Req 69).
- **Req 70–78 (Eligible Non-Mandatory Courses, Credit Counters, Save Draft, Slots)**:
  - In **Hana Mostafa** (`64-10007`) or **Karim Hassan** (`64-10004`) draft schedule:
    - View eligible non-mandatory courses (Req 70), add (Req 71) and remove (Req 72) a course while watching **Selected / Allowed / Extra / Remaining** hours update live (Req 73).
    - Click **Save draft** (Req 74), leave and return to verify persistence.
    - Select a course to view available Lecture/Tutorial/Lab slots with remaining seats (Req 75), **assign** (Req 76), **change** (Req 77), and **remove** (Req 78) a slot — verify clash prevention and atomic seat updates.

---

### Req 79–82 — Validation Issues, Ready for Review, Process & Reopen
- **Req 79 & 80 (Validation Issues → Ready for Student Review)**:
  - Log in as **Dr. Sarah Smith** (`sarah.smith@guc.edu.eg` / `AdvisorPass123456!`), open **Advising students → Ahmed Tamer** (`64-10011`) → **Edit draft schedule**.
  - Click **Check draft for issues** — verify the 2 missing-slot issues for `MATH103` (lecture & tutorial) block **Ready for Student Review** (Req 79).
  - Assign a Lecture and Tutorial slot for `MATH103`, click **Save draft**, re-check (0 issues), and click **Mark Ready for Student Review** (Req 80).
  - Log in as **Ahmed Tamer** (`ahmed.advising@student.guc.edu.eg` / `AhmedAdvising123!`) to verify he can now view his completed draft schedule on **Home**.
- **Req 81 (Process Schedule)**:
  - Log in as **Ali Mahmoud** (`ali.mahmoud@guc.edu.eg`) or **Coordinator**, open **Yasmine Amr** (`64-10008`).
  - While her `MATH103` slot-change request is **Pending**, confirm **Process schedule** is blocked.
  - Resolve the pending slot-change request (Req 48), then click **Process schedule**. Verify status becomes **Processed** and pre-processing slot-change requests are disabled.
- **Req 82 (Reopen Processed Schedule)**:
  - Log in as **Dr. Sarah Smith** or **Coordinator**, open **Layla Ahmed** (`64-10003`, currently **Processed**).
  - Click **Reopen schedule**, enter a required reopening reason (e.g., `"Student requested schedule adjustment"`), and confirm.
  - Verify status returns to **Draft**, schedule is hidden from Layla until marked Ready for Student Review again, and a **Reopened** entry is recorded in **Records → Schedule activity history** (Req 123).

---

### Req 83–88, 90–102 & 127 — Extra Credit Hours, Payment Settlement & Financial Records
- **Req 83 & 96 (Advisor Requests & Withdraws Extra Hours)**:
  - Log in as **Dr. Hassan Ali** (`hassan.ali@guc.edu.eg`), open **Hana Mostafa** (`64-10007`) → **Request extra hours**.
  - Select an eligible course (within the +3 hr non-graduating limit and 34 hr cap), submit (Req 83).
  - *To test Req 96*: Open **Requests → Extra hours**, click **View details** on the Pending request, and click **Withdraw request**. Then submit a new request for Coordinator review.
- **Req 84–87 (Coordinator Reviews Extra-Hours Requests)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg`), open **Requests → Extra hours**.
  - Search by student ID (`64-10007` or `64-10009`) (Req 85) and filter by **Advisor**, **Decision**, **Settlement option**, **Settlement status** (Req 86).
  - Click **View details** (Req 84) to inspect eligibility checks and itemized cost (EGP 1,000/hr repeated, EGP 800/hr new).
  - Approve Mostafa's tagged Pending request (`64-10009`; current eligibility review permits approval) and reject Hana's Pending request (`64-10007`) with response notes (Req 87). Salma's earlier request is already Rejected and remains available as a resolved-history example.
- **Req 88, 90–95, 97 (Advising Student Views, Settles, Retries & Downloads Receipt)**:
  - **Already paid (Req 88, 91, 94, 95, 97):** Log in as `wallet.payment.test@student.guc.edu.eg` / `PaymentTest123456!` (`64-10901`). Open **Requests → Extra hours** and verify the EGP 3,200 Wallet request is **Paid**; open details, download the receipt, then check **Finances → Extra-hours financial records** and **My wallet**.
  - **Already deferred (Req 90, 92, 94, 95, 97):** Log in as `installment.payment.test@student.guc.edu.eg` / `PaymentTest123456!` (`64-10903`). Open the request, verify the next-installment reference and amount, download the deferred-payment confirmation, and check financial records.
  - **Sufficient wallet (Req 90–91):** `sufficient.payment.test@student.guc.edu.eg` / `PaymentTest123456!` (`64-10905`) has EGP 5,000 against an EGP 3,200 approved request. Choose **Pay now → Wallet** to create a second successful payment. `stripe.payment.test@student.guc.edu.eg` (`64-10902`) has EGP 0, so its request demonstrates the insufficient-wallet block.
  - **Failed Gateway and retry (Req 91, 93):** Log in as `stripe.payment.test@student.guc.edu.eg` / `PaymentTest123456!`, open its approved extra-hours request, and verify the tagged **Failed** attempt and **Retry** action. Click **Retry** and complete the Stripe sandbox checkout with generic-decline card `4000 0000 0000 0002`, any future expiry and any CVC; return to the portal and refresh. Retry once more with success card `4242 4242 4242 4242` to verify settlement. Stripe's [testing guide](https://docs.stripe.com/testing#declined-payments) lists these test values; use only the configured test checkout.
  - **Cancelled attempt / retry (Req 93):** Use `cancel.payment.test@student.guc.edu.eg` / `PaymentTest123456!` (`64-10904`), start Gateway checkout, cancel it, then return and retry.
- **Req 98–102 & 127 (Coordinator / Administrator Financial Records, Reversals & Export)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg`) or **Administrator** (`admin@guc.edu.eg`).
  - Open **Records → Extra-hours financial records** (Req 98).
  - Search by student ID (`64-10009`), request ID, or reference (Req 99); filter by date, settlement option, and status (Req 100).
  - Click **View details** on a record (Req 101).
  - **Req 102 (Reversal)**: Use `installment.payment.test` (`64-10903`) to test **Cancel unpaid deferred charge**; verify no wallet credit. Use the paid `64-10901` Wallet record for **Refund paid charge to wallet**, then verify one wallet credit and retained reversal history.
  - **Req 127 (Export)**: Click **Export displayed records (CSV)** to download the filtered CSV.

---

### Req 103–115 — Graduation Plans & Exit Exams (Using New Students `64-10013` & `64-10014`)
- **Req 103–107 & 110–114 (Graduation Plans — Student `64-10013` Omar Khaled)**:
  1. Log in as **Dr. Sarah Smith** (`sarah.smith@guc.edu.eg` / `AdvisorPass123456!`), open **Advising students**, search **`64-10013`**, and select **Omar Khaled**.
  2. **Req 103 (Create)**: Click **Create graduation plan**. Assign **`CSEN1003` → `S2027`**, **`AS102` → `W2027`**, **`bat101` → `W2027`**. Click **Create graduation plan** (private Draft; Spring 4/24 hrs, Winter 8/24 hrs).
  3. **Req 104 (Update Draft)**: Open **Manage my private drafts → Open draft**. Change `CSEN1003` to **Unassigned**, click **Save private draft**, leave and reopen to verify persistence, then restore `S2027` and save.
  4. **Req 106 (Save Unfinished Draft & Privacy)**: Click **Save new unfinished draft**, assign only `AS102`, and save. Log in as **Dr. Hassan Ali** (`hassan.ali@guc.edu.eg`), open `64-10013 → Manage my private drafts` — confirm Sarah's private drafts are **hidden**.
  5. **Req 105 (Delete Draft)**: Log back in as **Dr. Sarah Smith** and delete the extra unfinished draft.
  6. **Req 107 (Submit)**: Open the complete draft and click **Submit graduation plan**. Status becomes **Submitted** (read-only).
  7. **Req 110–113 (Coordinator View, Filter, Search, Accept/Reject)**: Log in as **Coordinator** (`coordinator@guc.edu.eg`), open **Requests → Graduation plans**. Search `64-10013` or `Sarah` (Req 112), filter by **Status**, **Advisor**, **Dates** (Req 111), click **Open plan** (popup modal), enter a response note, and test **Reject plan** (returns to Sarah as private draft) or **Accept plan** (Req 113).
  8. **Req 114 (Student View Accepted Plan)**: After Coordinator accepts, log in as **Omar Khaled** (`omar.khaled@student.guc.edu.eg` / `OmarKhaled123456!`) and open **Requests → Graduation plan** to view the read-only accepted plan.

- **Req 108, 109 & 115 (Exit Exams — Student `64-10014` Farah Nabil)**:
  1. Log in as **Dr. Sarah Smith** (`sarah.smith@guc.edu.eg`), open **Advising students**, search **`64-10014`**, and select **Farah Nabil**.
  2. **Req 108 (Request Exit Exam)**: Farah's old **Approved** request has been removed. Her earlier request is **Rejected**, so it does not block a fresh request. Log in as **Dr. Sarah Smith**, open **Advising students**, search `64-10014`, then open **Exit exams → Request exit exam**. Verify eligibility identifies `CSEN1003` as the single remaining failed course that cannot be repeated before graduation because prerequisite `CSEN502` is placed in the following Winter; submit a new request with a reason.
  3. **Req 115 (Student View Pending)**: Log in as **Farah Nabil** (`farah.nabil@student.guc.edu.eg` / `FarahNabil123456!`), open **Requests → Exit exams → View details**. Verify `CSEN1003`, **Pending**, and Sarah's explanation.
  4. **Req 109 (Coordinator Reject & Approve)**: Log in as **Coordinator** (`coordinator@guc.edu.eg`), open **Requests → Exit exams**, and search `64-10014`. A **Rejected** example is already available to inspect. To test approval, first submit a fresh request as Sarah, then approve it with a response note as Coordinator; approval will block another request for the same course.
  5. **Req 115 (Student View) & Plan Integration**: Farah can view her Rejected request and any new Pending or resolved request as the student. Her Accepted graduation-plan fixture remains seeded with `CSEN502` in `W2027` and `CSEN1003` marked as an exit-exam course.

---

### Req 116–126 — Calendar Sync, Notifications, Reminders, Dashboard & Activity History
- **Req 116 (Third-Party Calendar OAuth Sync)**:
  - Log in as **Nour Mohamed** (`nour.sobh@student.guc.edu.eg` / `Nour12345678`) or **Layla Ahmed** (`layla.advising@student.guc.edu.eg` / `LaylaAdvising123456!`).
  - On **Home → Full weekly timetable**, click **Connect Google Calendar** and sync the processed schedule.
- **Req 117, 119, 120 (In-App Notifications)**:
  - After performing swaps, slot-change requests/decisions, schedule processing/reopening, extra-hours decisions/payments/refunds, graduation plan submissions/decisions, and exit-exam decisions, click the **Bell icon** in the top bar for the affected Student (Req 117), Advisor (Req 119), or Coordinator (Req 120) and mark notifications as read.
- **Req 118 (Two Consecutive Probation Semesters Warning Email)**:
  - Use **Omar Sameh** (`64-11818`, `omar.eissaismail@student.guc.edu.eg` / `OmarSameh123456!`). His Advising Student profile ID is `6b107436aedd5d637d6dac2d`. His 14 completed courses are recorded in Academic History, and the consecutive `S2025` and `W2026` Probation history rows are already seeded. Seeding did not send an email.
  - Sign in to the portal as **Coordinator** (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`) or **Administrator** (`admin@guc.edu.eg` / `AdminPass123456!`). There is no client form for this operation; use an authenticated API client or the browser console on the portal origin with the same signed-in session.
  - To trigger Req 118 once, send `POST /api/academic-standing/6b107436aedd5d637d6dac2d` with JSON `{"termId":"6ac01c8ca06bbcd2f819a983","standing":"Probation"}`. This records/updates Omar's current `W2026` standing and checks the already stored previous `S2025` standing. In the browser console, run:
    ```js
    fetch('/api/academic-standing/6b107436aedd5d637d6dac2d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ termId: '6ac01c8ca06bbcd2f819a983', standing: 'Probation' })
    }).then(response => response.json()).then(console.log);
    ```
  - Verify the response has `warningEmailSent: true` if SMTP delivery succeeds, then check Omar's mailbox for the warning. The email must say that if he does not leave probation in the following semester, he may be at risk of termination. The `warningEmailSentAt` marker prevents sending the same term's warning twice, so do not repeat the call after success. If delivery fails, the claim is cleared and the response explains it can be retried.
- **Req 121 (Pre-Deadline Reminders)**:
  - From `server/`, run `node scripts/run-advising-deadline-reminders.js` (or wait for the scheduled job) before `W2026`'s advising deadline (`2026-12-20`) to trigger reminders to Advisors and Coordinator for open schedules.
- **Req 122 (Coordinator Pending-Work Dashboard)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`) and stay on **Home**.
  - Verify the **Pending work** dashboard displays all students grouped by student type and Advisor with system-derived workflow statuses, blocking steps, and open/completed requests.
- **Req 123–126 (Schedule Activity History — View, Filter, Search, Export)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg`) or **Administrator** (`admin@guc.edu.eg`).
  - Open **Records → Schedule activity history** (Req 123) — also viewable per-student inside **Students → [Advising Student]**.
  - Filter by **Action type** (`Processed` / `Reopened`) and **From / Through date** (Req 124).
  - Search by student ID (e.g. `64-10003`) or staff name/email (Req 125).
  - Click **Export displayed history (CSV)** to download the filtered CSV (Req 126).


---

## Sprint 3 — Feature 4 private messaging (REQ 156, 157, 158, 162)

No new accounts were created. These existing accounts cover every role the messaging checks need. Messages and attachments you send are stored in the shared database (`advisingconversations`, `advisingmessages` and the GridFS bucket `advisingChatFiles`).

| Purpose | Account | Password |
| :--- | :--- | :--- |
| Advising student | Layla Ahmed `64-10003`, `layla.advising@student.guc.edu.eg` | `LaylaAdvising123456!` |
| Layla's assigned advisor | Dr. Sarah Smith, `sarah.smith@guc.edu.eg` | `AdvisorPass123456!` |
| Unrelated advising student | Mariam Adel `64-10005` (advisor: Dr. Hassan Ali), `mariam.advising@student.guc.edu.eg` | `MariamAdvising123456!` |
| Unassigned advisor (not Layla's) | Dr. Hassan Ali, `hassan.ali@guc.edu.eg` | `HassanPass123456!` |
| No access (no Messages page) | Coordinator `coordinator@guc.edu.eg` / Administrator `admin@guc.edu.eg` | see table above |

Open **Communication → Messages** in two separate browser sessions (for example a normal window and a private window). Each session cookie belongs to one account. The contract and the integration guide are in `docs/feature-4-messaging.md`.
