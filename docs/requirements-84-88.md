# Requirements 84–88 — Extra-hours review

Source: project workbook, Functional Requirements A85:E89 and the UI/UX sheet.

| Requirement | Implemented behavior |
| --- | --- |
| 84 | Coordinator list across terms and details: student, requesting Advisor, requested courses/full hours, allowance increase, eligibility checks, itemized rates/subtotals/total, decision, settlement and submission date |
| 85 | Literal, bounded partial student-ID search that combines with filters |
| 86 | Independent requesting-Advisor, Coordinator-decision, settlement-option and settlement-status filters; approval remains Approved after settlement |
| 87 and note | Required response note, confirmation, eligibility/price revalidation and atomic decision/history writes. Approval activates neither hours nor courses and changes no schedules, seats or balances |
| 88 | Advising students see only their own approved requests with courses, credits, rates, subtotals and total; pending/rejected and other students' requests are inaccessible |

The list distinguishes Not Approved, Awaiting Payment Choice, Processing, Paid,
Deferred, Failed, Cancelled and Refunded. The latest payment attempt provides failed/
cancelled states without losing the Coordinator decision. Existing payment and
deferral actions remain. Missing legacy data is labelled Not recorded; partial
course hours are flagged and cannot be approved. Invalid requests may be rejected.

Dependencies reviewed: 84→82 (reopen), 85/86/87→83 (request), 88→86 (filtering),
plus shared REQ59 allowance/GPA, REQ60 bachelor companions, REQ61/72 mandatory and
non-mandatory removals, REQ70 course eligibility and REQ81 processing blockers.
Reopening preserves requests/history; approval rechecks the current academic term,
deadline and editable/review-ready schedule. Paid/deferred requests alone activate
the increase and companion courses. Generic legacy request URLs forward to the
same secured extra-hours services, preventing an alternate approval bypass.

Course hours now always equal the full catalogue credits. The allowance increase
is calculated from the actual saved/requested course load, fixing arbitrary partial
hour inputs. Example: 26 saved + a six-credit repeated course = 32 planned, a
two-hour increase above 30; the six-credit course costs EGP6,000. Ordinary courses
that fit the allowance need no request. Bachelor companion courses still require
approval/payment for all their hours even when they fit the normal allowance.

The UI uses existing cards, crimson buttons, typography, notices and tables. Filter
values survive Back to results. Explicit home/back/clear/refresh/retry actions keep
navigation reversible. Busy/disabled actions, required notes, confirmation dialogs,
inline errors and eligibility blockers provide feedback. Tables have headers and
labelled scrolling regions; totals stay visible on narrow screens. Coordinator
controls never appear in the read-only student detail view.

## Test with existing accounts

A real **Pending, approvable request** has now been added for **Mostafa Ibrahim
(64-10009)**: **CSEN703, 4 full credits, EGP3,200**, submitted by Mona. Coordinator
detail validation returned **canApprove: true**. Its ID is
`6af4c2cceb43b77511b00250`. Start at step 2 below; do not submit a duplicate.
This is a bachelor companion request, so approval is required even though the
20-hour project plus the four-credit course fits the 24-hour allowance. Schedule
assignments and seats were unchanged. Setup script:
`server/scripts/add-extra-hours-approval-test.js`; it preserves existing decisions.

Verified read-only on 11 November 2026. Current deadline: 30 November 2026. Restart
backend/frontend and open http://localhost:5173. Tests created no live requests.

| Role | Email | Password |
| --- | --- | --- |
| Advisor Mona | mona.elsayed@guc.edu.eg | MonaPass123456! |
| Coordinator | coordinator@guc.edu.eg | CoordinatorPass123456! |
| Mostafa, 64-10009 | mostafa.advising@student.guc.edu.eg | MostafaAdvising123! |

1. **Create a valid request.** As Mona: Advising students → Mostafa (64-10009) →
   Edit draft schedule → Request academic approval → Request extra hours.
   His saved draft already has a 20-hour bachelor project. Check **Bachelor-project
   companion courses**, select **CSEN703**, and review. It has **4 full credit
   hours**, EGP800/hour, **EGP3,200 total**, planned total 24 and allowance increase
   0. Approval is still required because it is a bachelor companion. Submit once.
2. **84/85:** As Coordinator: Advising requests → Request type **Extra hours**.
   Search **64-10009**, apply and open details. Verify student, Mona, four course
   hours, eligibility, rate, subtotal/total, Pending decision, Not Approved
   settlement and submission date. Back to results retains the search.
3. **86:** Combine Advisor **Mona**, decision **Pending**, settlement option **Not
   chosen** and settlement status **Not approved**. The request remains. Change
   decision to Approved: no match. Clear filters restores results.
4. **87 rejection:** Open it. Empty response note disables approval/rejection.
   Enter “Please resubmit for testing”, reject and confirm. The note and Rejected
   decision appear; deciding again is unavailable.
5. **87 approval:** As Mona submit the same full CSEN703 companion request again.
   As Coordinator review it, enter an approval note, approve and confirm. Expect
   **Approved / Awaiting payment choice**, no settlement option, and no schedule
   change or charge. The project remains the only saved course until settlement
   and a later Advisor edit.
6. **88:** Log in as Mostafa → **Advising requests**. Open his approved request.
   Verify CSEN703, **4 credits**, **EGP800/hour**, **EGP3,200 subtotal/total**, the
   response and Awaiting Payment Choice. The rejected request is excluded from
   this approved-only view; no Coordinator decision controls appear. Payment is
   unnecessary to test requirement 88.
7. **Optional settlement:** Confirm next-installment deferral only when deliberately
   testing that existing flow. Decision remains Approved; option becomes Next
   installment and status Deferred. The Advisor can then add CSEN703. Deferral is
   not labelled Paid.

Hana has an old three-hour ELCT301 request. Details flag that ELCT301 is six credits
and block approval; reject it with a note instead of using it as a successful test.
If Mostafa already has a pending request, use it rather than submitting a duplicate.
Later academic/schedule changes may alter eligibility.

## Verification

- From server: `node --test tests/extra-hour-review.test.js tests/advising-draft-schedule.test.js`
  — **53 pass**. Covers ownership/roles, literal search and filters, full-course
  billing, GPA/limits, stale versions/prices, concurrent-decision rejection,
  required notes and activation only after payment/deferral.
- From client: `node --test tests/extraHoursRequest.test.js tests/api.test.js`
  — **22 pass**; production build and targeted ESLint pass.
- With Playwright available and frontend on port 5174:
  `node tests/extra-hours-review-browser.cjs` and
  `node tests/extra-hours-browser.cjs`. Mock APIs only; desktop/mobile checks cover
  filters, back navigation, approval/rejection, student read-only details and
  corrected course requests. Screenshots: ignored .cache/req84-88 and .cache/req83.
- Read-only live checks confirm the aggregation/filter pipeline and Mostafa's
  four-credit EGP3,200 preview work. Model-double transaction tests do not replace
  real replica-set concurrency testing. No real test payments were made.
