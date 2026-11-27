# GUC Portal — Test Accounts, Database Changes & Sprint 2 Testing Guide

This document lists **all database edits/additions**, **verified test credentials**, and a **complete step-by-step testing guide for every Sprint 2 Functional Requirement** (as well as Sprint 1 core accounts).

> [!NOTE]
> All passwords are cryptographically hashed in MongoDB (`scrypt`). Every plaintext password listed below matches the stored hash in MongoDB. Do **not** run `server/seed.js`, as it resets the database.

---

## 1. Database Edits & Additions Summary (Sprint 2 Organization)

### A. Removed 2 Students Without Documented Passwords (and All Related Records)
The two legacy graduation-test accounts whose passwords were hidden in `.cache/graduation-testing/logins.json` were completely removed along with all linked records:
- **Removed Users & Student Profiles**:
  - `64-10013` — Adam Nasser (`adam.nasser@student.guc.edu.eg`)
  - `64-10014` — Lina Samir (`lina.samir@student.guc.edu.eg`)
- **Cascaded Records Deleted**:
  - `User`: 2 | `StudentProfile`: 2 | `AcademicHistory`: 2 | `GraduationPlan`: 5 | `Request`: 2 | `RequestHistory`: 4 | `Notification`: 2

### B. Added 2 New Advising Students With Real Records & Verified Passwords
| Full Name | Student ID | Email | Password | Major / Sem | GPA / Standing | Advisor | Wallet | Remaining Curriculum | Testing Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Omar Khaled** | `64-10013` | `omar.khaled@student.guc.edu.eg` | `OmarKhaled123456!` | MET / CS · Sem 10 | 2.40 · Good Academic Standing | Dr. Sarah Smith | EGP 4,000 | `AS102` (failed once, Winter), `bat101` (Winter), `CSEN1003` (Spring) — 227 completed hrs | **Req 103–107 & 110–114** (Graduation Plan creation, draft edit/delete, privacy, submit, Coordinator filter/search/accept/reject, Student view accepted plan) |
| **Farah Nabil** | `64-10014` | `farah.nabil@student.guc.edu.eg` | `FarahNabil123456!` | MET / CS · Sem 10 | 2.65 · Good Academic Standing | Dr. Sarah Smith | EGP 3,500 | `CSEN502` (Winter prerequisite), `CSEN1003` (single remaining Failed Spring course) — 229 completed hrs | **Req 108, 109, 115** (Exit-Exam request, Coordinator reject/approve, Student view exit-exam status & response, Graduation Plan with approved exit exam) |

### C. Academic Term & Course Offering Updates
- **`W2026` (Current Term)** deadlines extended so all Sprint 2 workflows are active:
  - `advisingDeadline`: `2026-12-20T23:59:59.000Z`
  - `swapDeadline`: `2026-12-22T23:59:59.000Z`
- **Published 2027 Graduation-Planning Offerings Verified/Created** (assigned to Dr. Sarah Smith, capacity 5, CS):
  - `AS102` in `W2027` (Monday 09:00–11:00, `C7.401`) — *created & published*
  - `bat101` in `W2027` (Tuesday 09:00–11:00, `C7.402`) — *created & published*
  - `CSEN502` in `W2027` (Wednesday 09:00–11:00, `C7.403`) — *created & published*
  - `CSEN1003` in `S2027` (Monday 09:00–11:00, `C7.404`) — *verified published*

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

### Normal Student Accounts (`W2026` Processed Schedules)
| Full Name | Student ID | Major / Sem | Current W2026 Group | Email | Password | Sprint 2 Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Nour Mohamed** | `61-10000` | CS · Sem 3 | **Group 2** | `nour.sobh@student.guc.edu.eg` | `Nour12345678` | Submits swap request Group 2 → Group 1 (Req 35, 38) |
| **Youssef Medhat** | `61-10001` | CS · Sem 3 | **Group 1** | `youssif.eissa@student.guc.edu.eg` | `YoussefPass123456!` | Views & completes Nour's swap (Req 36, 37) |
| **Omar Ahmed** | `61-10002` | CS · Sem 3 | **Group 1** | `omar.ahmed@student.guc.edu.eg` | `OmarPass123456!` | Submits & withdraws own swap request (Req 39) |

### Advising Student Accounts (12 Active/Test Profiles)
| Full Name | Student ID | Major / Sem | Standing | Advisor | W2026 Schedule | Wallet | Email | Password | Sprint 2 Role |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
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
  5. **Verify**: Copies are created as **Unpublished drafts** with `assigned = 0`, recalculated remaining capacity equal to max capacity, room/instructor conflict flags if any, and any existing offering in the target term is skipped (not overwritten).

---

### Req 35–39 — Whole-Schedule Swaps (Normal Students)
- **Users**:
  - Nour (`nour.sobh@student.guc.edu.eg` / `Nour12345678`) — **Group 2**
  - Youssef (`youssif.eissa@student.guc.edu.eg` / `YoussefPass123456!`) — **Group 1**
  - Omar (`omar.ahmed@student.guc.edu.eg` / `OmarPass123456!`) — **Group 1**
- **Steps**:
  1. **Req 35 (Submit)**: Log in as **Nour**, open **Swaps**. Notice current Group 2 is auto-populated and read-only. Select desired **Group 1** and click **Submit swap request**.
  2. **Req 38 (History)**: Scroll to **My swap requests** — verify the request appears with status **Open**. (Attempting a second open request is blocked.)
  3. **Req 36 & 37 (View & Complete)**: Log in as **Youssef** (Group 1), open **Swaps → Open swap requests**. Confirm Nour's request is visible **without revealing Nour's name/ID**. Click **Complete swap** and confirm.
  4. **Verify**: Youssef moves to **Group 2** and Nour moves to **Group 1** atomically; both histories show **Completed** (Req 38), and both receive notifications (Req 117).
  5. **Req 39 (Withdraw)**: Log in as **Omar** (Group 1), open **Swaps**, submit a swap request for **Group 2**, then click **Withdraw request** in **My swap requests**. Status changes to **Withdrawn** and cannot be withdrawn again.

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
  4. **Req 47 (Compare Alternatives)**: Inside the modal, inspect the **Current vs. Alternatives** table showing remaining seats and timetable clash checks for each group.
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
  - Enter a response note and click **Approve request** (or **Reject request**) (Req 87).
- **Req 88, 90–95, 97 (Advising Student Views, Settles, Retries & Downloads Receipt)**:
  - Log in as **Hana Mostafa** (`hana.advising@student.guc.edu.eg` / `HanaAdvising123456!`) or **Mostafa Ibrahim** (`mostafa.advising@student.guc.edu.eg` / `MostafaAdvising123!`).
  - Open **Requests → Extra hours → View details** to see courses, hours, price/hr, subtotals, total cost (Req 88) and decision/settlement history (Req 95).
  - Choose **Pay now** (Wallet or Sandbox Payment Gateway — test both success and failed/cancelled retry for Req 93) (Req 90, 91) **OR** **Add to next university installment** (Req 92).
  - Download the **Payment Receipt** or **Deferred-Payment Confirmation** (Req 94).
  - Open **Finances → Extra-hours financial records** to verify personal payment/deferred-charge history (Req 97) and **Finances → My wallet** for updated balance/transactions (Req 89).
- **Req 98–102 & 127 (Coordinator / Administrator Financial Records, Reversals & Export)**:
  - Log in as **Coordinator** (`coordinator@guc.edu.eg`) or **Administrator** (`admin@guc.edu.eg`).
  - Open **Records → Extra-hours financial records** (Req 98).
  - Search by student ID (`64-10009`), request ID, or reference (Req 99); filter by date, settlement option, and status (Req 100).
  - Click **View details** on a record (Req 101).
  - **Req 102 (Reversal)**: On Mostafa's `Pending` deferred charge (or a newly `Successful` paid charge), enter a cancellation reason and click **Cancel unpaid deferred charge** (removes installment charge without crediting wallet) or **Refund paid charge to wallet** (credits wallet once and prevents duplicate refund).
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
  2. **Req 108 (Request Exit Exam)**: Open **Request an exit exam**. Verify eligibility confirms `CSEN1003` (Spring) cannot be repeated because prerequisite `CSEN502` finishes the following Winter. Enter an explanation and click **Submit exit-exam request** (status **Pending**).
  3. **Req 115 (Student View Pending)**: Log in as **Farah Nabil** (`farah.nabil@student.guc.edu.eg` / `FarahNabil123456!`), open **Requests → Exit exams → View details**. Verify `CSEN1003`, **Pending**, and Sarah's explanation.
  4. **Req 109 (Coordinator Reject & Approve)**: Log in as **Coordinator** (`coordinator@guc.edu.eg`), open **Requests → Exit exams → Open request** for `64-10014`. First test **Reject exit exam** with a note; verify Farah sees **Rejected** and the response (Req 115). Then submit a new request as Sarah and **Approve exit exam** as Coordinator.
  5. **Req 115 (Student View Approved) & Plan Integration**: Verify Farah sees both the Rejected and Approved requests. As Sarah, create and submit a graduation plan for `64-10014` placing `CSEN502` in `W2027` and covering `CSEN1003` with the approved exit exam.

---

### Req 116–126 — Calendar Sync, Notifications, Reminders, Dashboard & Activity History
- **Req 116 (Third-Party Calendar OAuth Sync)**:
  - Log in as **Nour Mohamed** (`nour.sobh@student.guc.edu.eg` / `Nour12345678`) or **Layla Ahmed** (`layla.advising@student.guc.edu.eg` / `LaylaAdvising123456!`).
  - On **Home → Full weekly timetable**, click **Connect Google Calendar** and sync the processed schedule.
- **Req 117, 119, 120 (In-App Notifications)**:
  - After performing swaps, slot-change requests/decisions, schedule processing/reopening, extra-hours decisions/payments/refunds, graduation plan submissions/decisions, and exit-exam decisions, click the **Bell icon** in the top bar for the affected Student (Req 117), Advisor (Req 119), or Coordinator (Req 120) and mark notifications as read.
- **Req 118 (Two Consecutive Probation Semesters Warning Email)**:
  - Verified via probation standing progression on probation advising students (e.g. `64-10003` Layla Ahmed / `64-10004` Karim Hassan) when a second consecutive probation semester is recorded.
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
