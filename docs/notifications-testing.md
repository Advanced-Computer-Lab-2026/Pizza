# Test notifications and deadline reminders

Requirements 117, 119, 120 and 121 are in rows 118 and 120–122 on the
**Functional Requirements** sheet. Requirement 117 limits student notifications
to events relevant to their student type and own requests.

Restart the backend with `npm.cmd run dev` from `server`. Start the frontend
with `npm.cmd run dev` from `client`, then open `http://localhost:5173`. Open the
recipient's **Notifications** bell and click **Refresh** after each action. Check
that an unrelated account does not see the same notification. Use test accounts
and test financial records for the payment and reversal scenarios.

## Advising student workflow

1. As Advisor **Mona Elsayed**, open **Advising students → Mostafa Ibrahim
   (64-10009) → Edit draft schedule** if he has an editable draft. Under
   **Request academic approval → Request extra hours**, submit eligible
   courses. For a bachelor project with a saved season, use companion mode.
   A Coordinator should receive **Extra-hours request awaiting a decision**.
2. As Coordinator, open **Advising requests → Extra hours** and approve the
   request. Mostafa should receive **Extra-hours request approved**. Use a
   separate pending request to test rejection and check for **Extra-hours
   request rejected** with the Coordinator response.
3. As Mostafa, open **Advising requests**, view the approved request and settle
   it. Wallet or confirmed Stripe test payment should produce **Extra-hours
   payment confirmed**. Installment deferral on a separate request should
   produce **Extra-hours charge deferred**. A failed or cancelled gateway
   attempt should report that outcome and leave settlement available again.
4. As Advisor, add the settled courses, assign the required groups, save the
   draft and click **Mark ready for student review**. The student should receive
   **Advising schedule ready for review** and be able to open **Weekly schedule**.
5. Before processing, request a slot change from the student's **Weekly
   schedule**. The assigned Advisor should receive **New slot-change request**.
   Withdraw a pending request to test **Slot-change request withdrawn**. Submit
   a separate request and have an Advisor or Coordinator approve or reject it.
   Check the student's inbox for the decision. Resolve all pending requests
   before processing the schedule.
6. As Advisor or Coordinator, process the valid schedule, then reopen it with
   a reason. The student should see **Advising schedule processed** followed by
   **Advising schedule reopened**. Mark it ready again to check that a new
   review cycle creates another review notification.

## Other events by role

| Action | Expected inbox |
| --- | --- |
| A Normal Student opens a whole-schedule swap under **Swaps** | The student who submitted it sees **Schedule swap request open**. |
| An eligible Normal Student completes the swap | Both participants see **Schedule swap completed**, with their own new group. |
| A Coordinator assigns an active Advisor in **Students** | The newly assigned Advisor sees **New student assigned**. Repeating the same assignment does not send another notification. |
| An Advisor submits a graduation plan | Active Coordinators see **Graduation plan awaiting review**. After acceptance or rejection, the student sees **Graduation plan accepted** or **Graduation plan rejected**. |
| An Advisor submits an exit-exam request for an eligible student | Active Coordinators see **Exit-exam request awaiting a decision**. After the decision, the student sees **Exit-exam request decision** with the outcome. |
| An Advisor submits an eligible mandatory-course removal from **Request academic approval** | Active Coordinators see **Mandatory-course removal awaiting a decision**. |
| A Coordinator or Administrator opens an eligible paid or deferred record in **Extra-hours financial records**, enters a reason, and clicks **Request reversal** | Active Coordinators see **Financial reversal awaiting action**. The financial record stays paid or deferred at this stage. |
| A Coordinator or Administrator completes that reversal from the financial record | The student sees **Extra-hours payment refunded** for a wallet credit or **Deferred extra-hours charge cancelled** for a removed installment charge. |

## Deadline reminders

Use an approaching deadline in a test term. An open advising schedule should
produce **Advising deadline approaching** for its active assigned Advisor and
active Coordinators. Compare with an unrelated Advisor, a Normal Student, and a
processed advising schedule. Refresh or rerun the worker and check that it does
not add another copy or reset an existing notification's read status.
See [the deadline testing guide](requirement-121.md#test-through-the-website) for
the read-only preview command and the 24-hour window.

These checks use new workflow actions after the restart. Past actions are not
replayed into the inbox.
