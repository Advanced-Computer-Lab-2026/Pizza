# GUC Portal — Test Accounts, Credentials & Database Enhancement

This document contains credentials and profiles for all seeded and enhanced accounts in the MongoDB database, fully satisfying all **Sprint 1 requirements** and **Evaluation Database Specifications** from `University_Scheduling_System_Functional_Requirements (1).txt`.

---

## 📋 Database Enhancement Summary (Sprint 1)

### 1. Requirements Met
- **1 Administrator**: Full administrative rights (user status toggle, profile audit).
- **1 Coordinator**: Advising coordinator rights (add/remove advisors, assign advisors to students, filter directory, manage schedule templates).
- **5 Advisors**: All active in the advising system (`inAdvisingSystem: true`).
- **10 Advising Students**: Complete with:
  - **Student ID**: Official `XX-XXXXX` format (`64-10003` through `64-10012`).
  - **Full Name**: Distinct student identities.
  - **GPA**: Cumulative GPA stored in `AcademicHistory` with passed/failed records.
  - **Faculty**: `MET` (Media Engineering and Technology).
  - **Major**: `Computer Science` (CS) or `DMET`.
  - **Academic Standing**: `Probation` or `Good Academic Standing`.
  - **Study Group / Semester**: `1st semester`, `2nd semester`, `3rd semester`, `4th semester`, `5th semester`, `6th semester`.
  - **Enrollment / Account Status**: `Active` (9 students) and `Inactive` (1 student for testing inactive filtering and login rejection).
  - **Assigned Advisor**: Assigned to specific active advisors, plus 1 unassigned student (`Mariam Adel`) specifically for testing Coordinator advisor assignment (Req 14.0).
  - **Linked Sub-systems**: `Wallet`, `WalletTransaction`, `Notification`, and `AcademicHistory` records initialized for each advising student.
- **Normal Students**: Existing 3 normal students retained (`Nour Mohamed`, `Youssef Medhat`, `Omar Ahmed`) with verified `MET` faculty and `Good Academic Standing`.
- **All CS and DMET Courses**: **100% preserved and untouched** (already uploaded in DB).

---

## 🏛️ Staff & Administration Accounts

| Full Name | Role | Email | Password | Advising System Status | System Capabilities & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Admin User** | Administrator | `admin@guc.edu.eg` | `AdminPass123456!` | — | Full administrator access (Req 9.0, 10.0: toggle user status, inspect users, view all offerings/templates) |
| **Prof. Mohamed Abdelrahman** | Coordinator | `coordinator@guc.edu.eg` | `CoordinatorPass123456!` | — | Coordinator access (Req 11.0, 12.0, 14.0, 16.0–23.0: add/remove advisors, assign advisors, manage offerings and standard templates) |
| **Dr. Sarah Smith** | Advisor | `sarah.smith@guc.edu.eg` | `AdvisorPass123456!` | **Active** | Primary advisor for Layla, Salma, Hana, Ahmed |
| **Dr. Hassan Ali** | Advisor | `hassan.ali@guc.edu.eg` | `HassanPass123456!` | **Active** | Primary advisor for Karim Hassan and Dina Magdy |
| **Dr. Tarek Mahmoud** | Advisor | `tarek.mahmoud@guc.edu.eg` | `StaffPass123456!` | **Active** | Primary advisor for Nouran Sherif |
| **Ali Mahmoud** | Advisor | `ali.mahmoud@guc.edu.eg` | `AdvisorPass304100!` | **Active** | Primary advisor for Yasmine Amr |
| **Dr. Mona El-Sayed** | Advisor | `mona.elsayed@guc.edu.eg` | `MonaPass123456!` | **Active** | Primary advisor for Mostafa Ibrahim |

---

## 🎓 10 Existing Advising Students

| Full Name | Student ID | Faculty | Major | Study Group / Semester | Academic Standing | GPA | Assigned Advisor | Account Status | Email | Plaintext Password | Testing Role / Scenario |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Layla Ahmed** | `64-10003` | MET | CS | 3rd semester | Probation | 1.85 | Dr. Sarah Smith | **Active** | `layla.advising@student.guc.edu.eg` | `LaylaAdvising123456!` | Req 15.0: View assigned advisor in profile |
| **Karim Hassan** | `64-10004` | MET | CS | 5th semester | Probation | 1.70 | Dr. Hassan Ali | **Active** | `karim.advising@student.guc.edu.eg` | `KarimAdvising123456!` | Req 50.0: Draft schedule workflow testing |
| **Mariam Adel** | `64-10005` | MET | CS | 5th semester | Probation | 1.90 | *None (Unassigned)* | **Active** | `mariam.advising@student.guc.edu.eg` | `MariamAdvising123456!` | **Req 14.0**: Test Coordinator assigning an advisor |
| **Salma Nabil** | `64-10006` | MET | DMET | 4th semester | Good Academic Standing | 3.20 | Dr. Sarah Smith | **Active** | `salma.advising@student.guc.edu.eg` | `SalmaAdvising123456!` | Req 52.0: Transfer advising reason, pending requests |
| **Hana Mostafa** | `64-10007` | MET | CS | 5th semester | Good Academic Standing | 2.70 | Dr. Sarah Smith | **Active** | `hana.advising@student.guc.edu.eg` | `HanaAdvising123456!` | Req 54.0 & 55.0: Academic history & official transcripts |
| **Yasmine Amr** | `64-10008` | MET | DMET | 2nd semester | Probation | 1.95 | Ali Mahmoud | **Active** | `yasmine.advising@student.guc.edu.eg` | `YasmineAdvising123!` | Req 8.0: Filter by DMET / Sem 2 / Probation |
| **Mostafa Ibrahim** | `64-10009` | MET | CS | 8th semester | Good Academic Standing | 2.85 | Dr. Mona El-Sayed | **Active** | `mostafa.advising@student.guc.edu.eg` | `MostafaAdvising123!` | Req 60: Bachelor-project eligible; empty current-term draft |
| **Nouran Sherif** | `64-10010` | MET | DMET | 6th semester | Probation | 1.65 | Dr. Tarek Mahmoud | **Active** | `nouran.advising@student.guc.edu.eg` | `NouranAdvising123!` | Req 8.0: Filter by DMET / Sem 6 / Probation |
| **Ahmed Tamer** | `64-10011` | MET | CS | 1st semester | Good Academic Standing | 3.40 | Dr. Sarah Smith | **Active** | `ahmed.advising@student.guc.edu.eg` | `AhmedAdvising123!` | Req 8.0: Filter by CS / Sem 1 / Freshmen advising |
| **Dina Magdy** | `64-10012` | MET | DMET | 3rd semester | Probation | 1.80 | Dr. Hassan Ali | **Inactive** | `dina.advising@student.guc.edu.eg` | `DinaAdvising123!` | **Req 8.0 & 10.0**: Test Inactive filter & blocked login |

---

## 🎒 Normal Student Accounts

| Full Name | Student ID | Faculty | Major | Semester | Academic Standing | Email | Plaintext Password | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Nour Mohamed** | `61-10000` | MET | Computer Science | 3 | Good Academic Standing | `nour.sobh@student.guc.edu.eg` | `Nour12345678` | Assigned to standard schedule group Sem 3 Group 1 |
| **Youssef Medhat** | `61-10001` | MET | Computer Science | 3 | Good Academic Standing | `youssif.eissa@student.guc.edu.eg` | `YoussefPass123456!` | Normal student for schedule assignment tests |
| **Omar Ahmed** | `61-10002` | MET | Computer Science | 3 | Good Academic Standing | `omar.ahmed@student.guc.edu.eg` | `OmarPass123456!` | Normal student for schedule assignment tests |

---

## 🛠️ Sprint 1 Testing Workflows & Verification Steps

### 1. Test Req 14.0 (Coordinator Assigns Advisor to Unassigned Advising Student)
1. Log in with **Coordinator** credentials: `coordinator@guc.edu.eg` / `CoordinatorPass123456!`.
2. Go to the **Students** tab.
3. Locate **Mariam Adel** (`64-10005`), who has no assigned advisor.
4. Click **View / Assign Advisor**.
5. Select any active advisor (e.g. `Dr. Sarah Smith` or `Dr. Mona El-Sayed`) and save.
6. Verify the assigned advisor is updated immediately in the student directory.
7. Log out and log in as **Mariam Adel** (`mariam.advising@student.guc.edu.eg` / `MariamAdvising123456!`).
8. Open **My Profile** — observe that the selected advisor is displayed as her assigned advisor (Req 15.0).

### 2. Test Req 8.0 & 10.0 (Filter Directory by Inactive Status & Inactive Login Rejection)
1. Log in with **Administrator** (`admin@guc.edu.eg` / `AdminPass123456!`) or **Coordinator** (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`).
2. Go to the **Students** tab.
3. Open the **Account Status** filter and select **Inactive**.
4. Observe **Dina Magdy** (`64-10012`) appearing in the results.
5. In an incognito window, try logging in with `dina.advising@student.guc.edu.eg` / `DinaAdvising123!`.
6. Observe rejection: *"Invalid credentials or inactive account"*.
7. As Administrator, click **"Activate Account"** on Dina's profile.
8. Re-attempt login as Dina — access granted!

### 3. Test Req 8.0 (Comprehensive Student Directory Filtering)
Log in as Coordinator or Administrator:
- Filter by **Faculty**: Select `MET` (all students display).
- Filter by **Major**: Select `CS` (shows Layla, Karim, Mariam, Hana, Mostafa, Ahmed) vs. `DMET` (shows Salma, Yasmine, Nouran, Dina).
- Filter by **Academic Standing**: Select `Probation` (shows Layla, Karim, Mariam, Yasmine, Nouran, Dina) vs. `Good Academic Standing` (shows Salma, Hana, Mostafa, Ahmed, Nour, Youssef, Omar).
- Filter by **Study Group / Semester**: Select Sem 1, 2, 3, 4, 5, or 6.

### 4. Test Req 11.0, 12.0 & 13.0 (Add & Remove Advisors in Advising System)
1. Log in as **Coordinator** (`coordinator@guc.edu.eg` / `CoordinatorPass123456!`).
2. Open the **Advisors** tab. All 5 active advisors are listed in the table.
3. Add a new advisor by entering a `@guc.edu.eg` email (e.g. `khaled.sayed@guc.edu.eg`).
4. Click **"Add to Advising System"** — temporary password is generated and displayed.
5. Remove an advisor from the table — confirm warning dialog.
6. Verify the advisor can no longer access advising features, while all historical schedule logs are preserved.

### 5. Test Req 23.0 & Notes (Accurate Course Seat & Remaining Calculation)
- Course offerings track remaining seats dynamically using:
  $$\text{Remaining Seats} = \text{Capacity} - \text{Assigned Students}$$
- When 2 students are assigned to a schedule group/template sharing a slot, the slot reflects `2` assigned students and accurately calculates `Remaining = Capacity - 2`.

---

### 6. Test Req 60 (Bachelor Project and Companion Courses)

Mostafa Ibrahim (`64-10009`) is an existing **Advising** student assigned to Dr. Mona El-Sayed. His semester is now 8, GPA remains 2.85, and his completed-course history establishes bachelor eligibility, including English and RPW. Completed hours are 191. His W2026 schedule is an empty **Draft**. His previous profile/history are backed up under the ignored `.cache/req60/` directory.

1. Log in as `mona.elsayed@guc.edu.eg` / `MonaPass123456!`.
2. Open **Advising students**, search `64-10009`, and open Mostafa's draft schedule. Bachelor eligibility should be shown as eligible.
3. Add **REQ60-BPROJ — Bachelor Project (REQ 60 test)**, choose **Winter** or **Spring**, select its lecture group, and save. The project and season were deliberately left unselected by setup.
4. To test companions, request extra hours for **CSEN703**, **CSEN704**, **REQ60-GERMAN**, and **REQ60-SEMINAR**. Check **Bachelor-project companion courses** and request **14 hours**. Obtain Coordinator approval in **Advising requests**.
5. Log in as Mostafa using `mostafa.advising@student.guc.edu.eg` / `MostafaAdvising123!` and settle the approved request through wallet payment or installment deferral. Then return as the Advisor, add the four companion courses and their lecture groups, and save.

The three `REQ60-*` catalogue entries are synthetic test fixtures. The project uses **20 test hours**, so the complete two-core/two-humanities combination totals **34 hours**, within the application's overall cap. These hours are not official curriculum values. All five offerings are published, eligible for CS semester 8, and use separate days and test rooms. No extra-hour approval or payment was pre-created.

Verified against saved MongoDB data: bachelor eligibility, empty Draft, all five options returned by the scheduling endpoints, and both account passwords. Selection-rule checks accept either project season, reject a missing season and unapproved companions, and accept the approved four-companion combination. Setup script: `server/scripts/add-req60-bachelor-project.js`; it refuses to overwrite an existing fixture or schedule.

### 7. Test Req 79 (Two Saved Validation Issues)

Ahmed Tamer (`64-10011`) now has exactly two validation issues in his W2026 draft:
`MATH103: assign a required lecture group.` and
`MATH103: assign a required tutorial group.` His existing MATH103 course remains selected;
only its lecture and tutorial assignments were cleared. Both seats were released atomically.
No catalogue courses or offerings were created or changed structurally.

1. Log in as Dr. Sarah Smith: `sarah.smith@guc.edu.eg` / `AdvisorPass123456!`.
2. Open **Advising students**, search `64-10011`, and choose **Edit draft schedule**.
3. Reload the draft if it was already open, then click **Check draft for issues**.
4. Expect exactly the two missing-group messages above.
5. To resolve them, select an available MATH103 lecture and tutorial group, click
   **Save draft changes**, then check again. Expect no validation issues if no other data changed.

Setup: `node scripts/add-req79-validation-issues.js` from `server`. It uses the normal
draft-save service, preserves an existing schedule/offering backup under `.cache/req79/`,
checks the saved issue list and seat deltas, and makes no further writes when already configured.

### 8. Test Req 35–39 (Whole-Schedule Swap: Submit, Open Requests, Complete, History, Withdraw)

All data is created through the app. No sample script is used.

| Account | Role in the test |
| :--- | :--- |
| Nour `nour.sobh@student.guc.edu.eg` / `Nour12345678` | Group 1, submits the request (REQ 35) and sees it in history (REQ 38) |
| Omar `omar.ahmed@student.guc.edu.eg` / `OmarPass123456!` | Assigned to Group 2 by the Coordinator, sees (REQ 36) and completes (REQ 37) the request |
| Youssef `youssif.eissa@student.guc.edu.eg` / `YoussefPass123456!` | Stays in Group 1, so must **not** see Nour's request; submits and withdraws his own request (REQ 39) |

Preparation:
1. Remove the old sample requests once: `node scripts/remove-req38-sample-swaps.js` (report), then
   `node scripts/remove-req38-sample-swaps.js --yes` (delete) from `server`.
2. The W2026 swap deadline (2026-09-10) has passed, so swaps are blocked. An Administrator opens
   **Academic terms**, edits W2026 and sets **Whole-Schedule Swap Deadline** to a future date. Restore it afterwards.
3. A Coordinator assigns Omar (61-10002) to CS semester 3 **Group 2** under **Standard schedules** (REQ 30).

REQ 39: an Open request shows **Withdraw request** under **My swap requests**. Completed, Withdrawn and Expired
requests have no button and the server refuses them.

The full step-by-step browser plans are in the REQ 35–38 and REQ 39 implementation reports.

> [!NOTE]
> All passwords are cryptographically hashed in MongoDB with `scrypt`. The plaintext credentials listed above are the exact test credentials matching the hashes stored in the database.
