# Payment manual-test accounts

**Status: removed from the application database after manual testing, at the user's
request.** The accounts below are no longer available. This document describes
the former fixtures; run the creation script explicitly only if new test data is wanted.

Four independent synthetic Advising Students have one approved, unsettled request
each for **CSEN703 — Analysis and Design of Algorithms, 4 full credits, EGP 3,200**.
They use existing courses/offerings and a saved bachelor project season. Mona is their
assigned Advisor. The setup does not pay, defer or create Stripe sessions.

All four passwords: **PaymentTest123456!**

| Scenario | Student ID | Login email | Initial wallet |
| --- | --- | --- | --- |
| Wallet success | 64-10901 | wallet.payment.test@student.guc.edu.eg | EGP 5,000 |
| Stripe success | 64-10902 | stripe.payment.test@student.guc.edu.eg | EGP 0 |
| Next-installment deferral | 64-10903 | installment.payment.test@student.guc.edu.eg | EGP 0 |
| Stripe cancellation / retry / decline | 64-10904 | cancel.payment.test@student.guc.edu.eg | EGP 0 |

Log out between accounts. Open **Advising requests → View details** on the approved
request, then **Payment and settlement**. All start at Awaiting Payment Choice.
Use each account for its scenario: successful payment and deferral consume a request.

1. **Wallet:** with 64-10901 choose **Pay now → University wallet → Pay from wallet**,
   then confirm. Expect Paid, EGP 3,200 debit, remaining wallet **EGP 1,800**, active
   approved course eligibility, and a payment receipt. Refresh: there is no second debit.
2. **Stripe:** keep the Stripe CLI listener running and restart the backend after
   changing server/.env. With 64-10902 choose **Pay now → Stripe test Checkout →
   Continue to payment**, confirm and enter **4242 4242 4242 4242**, a future expiry
   such as **12/34**, and **123** CVC on Stripe. Complete checkout. Expect Paid,
   a Stripe transaction reference and receipt, active course eligibility, wallet EGP 0.
   If the return is still pending, select **Refresh payment status**.
3. **Deferral:** with 64-10903 choose **Add to next university installment → Confirm
   installment deferral**, then confirm. Expect Deferred, outstanding **EGP 3,200**
   linked to the next installment, active course eligibility, wallet EGP 0, and a
   downloadable deferral confirmation clearly distinguished from a paid receipt.
4. **Cancel:** with 64-10904 start Stripe Checkout as above, but do not pay. Use
   Stripe's back/return control to return to the university portal. At **Gateway
   payment is not yet confirmed**, click **Cancel checkout**, then confirm. Expect
   a Cancelled entry in **Payment attempts**, no receipt, no active hours, no debit,
   and the settlement options available again. Choose **Pay now → Stripe test
   Checkout → Retry Stripe Checkout** to start a fresh attempt. Merely returning
   from Stripe does not necessarily close its open session; portal cancellation
   explicitly expires it. A successfully paid transaction cannot be cancelled here.
5. **Optional decline:** before successfully paying with 64-10904, enter
   **4000 0000 0000 0002** on Stripe. Expect a decline and no paid receipt/activation.
   Stripe may keep the checkout open for another card: return and cancel it before
   testing a fresh attempt or selecting another settlement option.
6. **Confirmation downloads:** after scenarios 1–3, click **View confirmation details**
   and **Download payment receipt** or **Download deferral confirmation**. Open the
   downloaded HTML; the browser can print/save it as PDF.

Stripe test card values: [official Stripe testing documentation](https://docs.stripe.com/testing).
Only test settings are accepted by this implementation. Presence of locally configured
keys was checked; no external Stripe payment was performed by the setup.

Mostafa 64-10009 remains available for **insufficient wallet** testing with his
existing EGP 1,800 against an EGP 3,200 request. Login:
**mostafa.advising@student.guc.edu.eg / MostafaAdvising123!**.
Select Pay now → University wallet: payment is disabled. His balance was preserved.

To create the fixtures in another copy of the same seeded development database,
run `node scripts/add-payment-test-data.js` from the server directory. It requires
Mostafa's existing eligible history/project and the current-term CSEN703 offering;
it does not create catalogue courses or offerings. New fixtures reserve project
seats transactionally. Existing tagged fixtures are preserved on reruns: balances,
password changes, completed payments and deferrals are not reset or refunded.
