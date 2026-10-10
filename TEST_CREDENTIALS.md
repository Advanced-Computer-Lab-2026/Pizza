# GUC Portal — Test Accounts & Credentials

This document contains the credentials for all seeded user accounts in the system.

---

## 🏛️ Staff & Administration Accounts

| Full Name | Role | Email | Password | Advising System Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Admin User** | Administrator | `admin@guc.edu.eg` | `AdminPass123456!` | — | Full administrative access (can toggle user account status, view all students) |
| **Prof. Mohamed Abdelrahman** | Coordinator | `coordinator@guc.edu.eg` | `CoordinatorPass123456!` | — | Coordinator access (can add advisors, assign advisors, filter students) |
| **Dr. Sarah Smith** | Advisor | `sarah.smith@guc.edu.eg` | `AdvisorPass123456!` | **Active** | Pre-seeded active advisor in the advising system |
| **Dr. Hassan Ali** | Advisor / Faculty | `hassan.ali@guc.edu.eg` | `HassanPass123456!` | **Active** | Pre-seeded advisor account |
| **Ali Mahmoud** | Advisor | `ali.mahmoud@guc.edu.eg` | `AdvisorPass304100!` | **Active** | Added by Prof. Mohamed Abdelrahman (Req 11.0) |


---

## 🎓 Student Accounts

All student accounts have active student profiles and are enrolled in Computer Science (Faculty of Media Engineering & Technology).

| Full Name | Student ID | Semester | Student Type | Email | Password | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Nour Mohamed** | `61-10000` | 3 | Normal | `nour.sobh@student.guc.edu.eg` | `Nour12345678` | *Default seed password (or your updated password if reset via OTP)* |
| **Youssef Medhat** | `61-10001` | 3 | Normal | `youssif.eissa@student.guc.edu.eg` | `YoussefPass123456!` | Good academic standing |
| **Omar Ahmed** | `61-10002` | 3 | Normal | `omar.ahmed@student.guc.edu.eg` | `OmarPass123456!` | Good academic standing |

---

## 🛠️ Testing Workflows

### Course Offerings & Schedule Template

The following course offerings are available:

- `CSEN 1001` — Computer and Network Security
- `CSEN301` — Data Structures and Algorithms

A schedule template has been created from these offerings for **Semester 3, Group 1**. It is assigned to **Nour Mohamed** only.

### Advising student for requirements 14 and 15 — pending database creation

Database creation has not been verified. Run `node scripts/add-advising-student.js`
from the `server` directory to create this account without reseeding existing data.

| Full Name | Student ID | Student Type | Email | Password |
| :--- | :--- | :--- | :--- | :--- |
| Layla Ahmed | `64-10003` | Advising | `layla.advising@student.guc.edu.eg` | `LaylaAdvising123456!` |

The new profile starts without an assigned advisor. Assign one as Coordinator
through **Students → View**, then log in as Layla and check **My profile**.

### Advising students for requirement 50

Run `node scripts/add-req50-advising-students.js` from the `server` directory.
Existing accounts are left unchanged.

| Full Name | Student ID | Assigned Advisor | Schedule (current term) | Email | Password |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Karim Hassan | `64-10004` | Hassan Ali | Draft (blocking step: Advisor draft schedule) | `karim.advising@student.guc.edu.eg` | `KarimAdvising123456!` |
| Mariam Adel | `64-10005` | Not assigned | Not started | `mariam.advising@student.guc.edu.eg` | `MariamAdvising123456!` |

Log in as `sarah.smith@guc.edu.eg` and open **Advising students**: Layla (yours),
Karim (Hassan Ali's) and Mariam (unassigned) all appear; normal students do not.

### Advising student and requests for requirement 52

Run `node scripts/add-req52-advising-filters.js` from the `server` directory after the
requirement 50 script. Existing accounts are left unchanged; a current academic term is required.

| Full Name | Student ID | Major | Advising Reason | Assigned Advisor | Schedule (current term) | Pending Request | Email | Password |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Salma Nabil | `64-10006` | DMET | Transfer | Dr. Sarah Smith | Ready for student review | Extra hours | `salma.advising@student.guc.edu.eg` | `SalmaAdvising123456!` |

The script also adds a pending mandatory-course removal request for Karim Hassan (`64-10004`).

### Advising student for requirement 54 (academic history)

Run `node scripts/add-req54-academic-history.js` from the `server` directory. Existing accounts are
left unchanged; a current academic term is required. Created and verified on 2026-10-08.

| Full Name | Student ID | Major | Semester | Advising Reason | Assigned Advisor | Schedule (current term) | GPA / Completed hours | Email | Password |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Hana Mostafa | `64-10007` | Computer Science | 5 | Transfer | Dr. Sarah Smith | Processed: CSEN501, CSEN502, MATH501 (16 h) | 2.70 / 48 | `hana.advising@student.guc.edu.eg` | `HanaAdvising123456!` |

Hana has no course-by-course graded records (transfer credit is recorded as totals only), so her
completed-courses list is empty. Graded records need a past academic term, and adding one would
change the app-wide current term.

### Transcripts for requirement 55 (reversible)

Run `node scripts/add-req55-transcripts.js` from the `server` directory after the requirement 54
script. It adds past terms `W2024`, `S2024`, `SU2024` (academic year 2024) and `W2025`, `S2025`
(academic year 2025) and 17 graded records to **Hana Mostafa** (`64-10007`, credentials above).
No new users are created. Added and verified on 2026-10-08.

| Academic year | Term | Results |
| :--- | :--- | :--- |
| 2024 | Winter (W2024) | Regular: CSEN102 A-, AS102 B+, PHYS101 C, MATH103 F (failed) · First makeup: MATH103 C+ |
| 2024 | Spring (S2024) | Regular: CSEN202 B, ELCT201 B-, MATH203 F (failed) · First makeup: MATH203 unattended · Second makeup: MATH203 C- |
| 2024 | Summer (SU2024) | Regular: DE101 A |
| 2025 | Winter (W2025) | Regular: CSEN301 B+, MATH301 C, ELCT301 unattended |
| 2025 | Spring (S2025) | Regular: CSEN401 A-, CSEN403 B, MATH401 F (failed) |

> [!WARNING]
> While these past terms exist, the app resolves `S2025` as the current term, so the
> `TEST2027UPDATED` schedules and requests used by requirements 31 and 50–54 show as not started.
> Run `node scripts/add-req55-transcripts.js --remove` to delete exactly this data and restore them.

### 1. Test Req 11.0 & 13.0 (Coordinator Adds Advisor & Account Creation)
1. Log in with: `coordinator@guc.edu.eg` / `CoordinatorPass123456!`
2. Navigate to the **Advisors** tab in the sidebar.
3. In the email field, enter `tarek.mahmoud@guc.edu.eg` (or any new staff email, e.g. `hassan.ali@guc.edu.eg`).
4. Observe the live preview box immediately showing:
   - **Full Name:** `Dr. Tarek Mahmoud` (or `Hassan Ali` derived from email)
   - **Status:** `Eligible to Add (Account will be created/activated)`
5. Click **"Add to Advising System"**.
6. Observe:
   - Success box displays the advisor's **Login Email** and **Generated Password** (e.g. `AdvisorPass749201!`).
   - The server terminal console prints the formatted credentials banner.
   - The advisor is added to the Active Advisors table.
7. Open an incognito window or log out, then log in with the new advisor credentials (`tarek.mahmoud@guc.edu.eg` / `AdvisorPass...`) -> Access granted!

### 2. Test Req 12.0 & 13.0 (Coordinator Removes Advisor & History Preservation)
1. Log in as Coordinator (`coordinator@guc.edu.eg`).
2. In the **Advisors** tab:
   - Either enter `tarek.mahmoud@guc.edu.eg` in the search box to view the preview and click **"Remove from Advising System"**, OR click **"Remove"** directly on their row in the Active Advisors table.
3. Confirm the popup alert.
4. Observe:
   - The server terminal prints the removal notice.
   - The advisor is removed from the active table.
   - All `ScheduleActivity` audit history in the database is **100% preserved**.
5. Try logging in as `tarek.mahmoud@guc.edu.eg` -> Blocked with `403 Forbidden` (*"Your advisor account has not been added to the advising system by a coordinator"*).

### 3. Test Req 10.0 (Administrator Toggles User Status)
1. Log in with: `admin@guc.edu.eg` / `AdminPass123456!`
2. Navigate to the **Students** tab.
3. Select any student (e.g. `Nour Mohamed`).
4. Click **"Deactivate Account"** and confirm.
5. In another browser tab / window, try logging in with that deactivated account — observe the error: *"Invalid credentials or inactive account."*

### 4. Test Req 2.0 (Password Reset via OTP)
1. On the login screen, click **"Forgot your password?"**.
2. Enter any active user's email (e.g. `admin@guc.edu.eg`).
3. If SMTP is configured in `.env`, check the inbox; otherwise, copy the 6-digit OTP from the server terminal console.
4. Enter the code along with a new 12+ character password.
5. Log in with the new password.

---

> [!NOTE]
> Passwords in MongoDB are stored as cryptographic hashes (`scrypt` / `bcrypt`). The plaintext passwords above are defined in [`server/seed.js`](./server/seed.js) and [`server/addCoordinator.js`](./server/addCoordinator.js).
