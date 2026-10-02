# GUC Portal — Test Accounts & Credentials

This document contains the credentials for all seeded user accounts in the system.

---

## 🏛️ Staff & Administration Accounts

| Full Name | Role | Email | Password | Advising System Status | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Admin User** | Administrator | `admin@guc.edu.eg` | `AdminPass123456!` | — | Full administrative access (can toggle user account status, view all students) |
| **Prof. Mohamed Abdelrahman** | Coordinator | `coordinator@guc.edu.eg` | `CoordinatorPass123456!` | — | Coordinator access (can add advisors, assign advisors, filter students) |
| **Dr. Sarah Smith** | Advisor | `sarah.smith@guc.edu.eg` | `AdvisorPass123456!` | **Active** | Pre-seeded active advisor in the advising system |
| **Dr. Tarek Mahmoud** | Advisor / Faculty | `tarek.mahmoud@guc.edu.eg` | `StaffPass123456!` | **Not in system yet** | Pre-seeded for testing **Req 11.0** (Add Advisor via GUC email) |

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

### 1. Test Req 11.0 (Coordinator Adds Advisor)
1. Log in with: `coordinator@guc.edu.eg` / `CoordinatorPass123456!`
2. Navigate to the **Advisors** tab in the sidebar.
3. In the email field, enter `tarek.mahmoud@guc.edu.eg`.
4. Observe the live preview box immediately showing:
   - **Full Name:** `Dr. Tarek Mahmoud`
   - **Status:** `Eligible to Add`
5. Click **"Add to Advising System"**.
6. Verify that `Dr. Tarek Mahmoud` now appears in the Active Advisors table.

### 2. Test Req 10.0 (Administrator Toggles User Status)
1. Log in with: `admin@guc.edu.eg` / `AdminPass123456!`
2. Navigate to the **Students** tab.
3. Select any student (e.g. `Nour Mohamed`).
4. Click **"Deactivate Account"** and confirm.
5. In another browser tab / window, try logging in with that deactivated account — observe the error: *"Invalid credentials or inactive account."*

### 3. Test Req 2.0 (Password Reset via OTP)
1. On the login screen, click **"Forgot your password?"**.
2. Enter any active user's email (e.g. `admin@guc.edu.eg`).
3. If SMTP is configured in `.env`, check the inbox; otherwise, copy the 6-digit OTP from the server terminal console.
4. Enter the code along with a new 12+ character password.
5. Log in with the new password.

---

> [!NOTE]
> Passwords in MongoDB are stored as cryptographic hashes (`scrypt` / `bcrypt`). The plaintext passwords above are defined in [`server/seed.js`](./server/seed.js) and [`server/addCoordinator.js`](./server/addCoordinator.js).
