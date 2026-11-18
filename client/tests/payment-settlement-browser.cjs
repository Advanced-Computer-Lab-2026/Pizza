// Browser tests intercept all APIs and Stripe navigation. No funds or real card data.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderSettlementDocument } = require('../../server/services/settlementDocument');
const id = '333333333333333333333333', paymentId = '777777777777777777777777';
const course = { _id: 'cccccccccccccccccccccccc', courseCode: 'CSEN703', title: 'Analysis and Design of Algorithms', credits: 4 };
const receipt = (deferred = false, method = 'Wallet') => ({ kind: deferred ? 'DeferredConfirmation' : 'PaidReceipt', title: deferred ? 'Deferred-payment confirmation' : 'Payment receipt', paid: !deferred,
  studentName: 'Mostafa Ibrahim', studentId: '64-10009', requestId: id, reference: deferred ? 'deferred-test-reference' : 'wallet-test-reference',
  amount: 3200, amountDue: deferred ? 3200 : 0, date: '2026-11-11T12:00:00Z', method: deferred ? 'Next-installment deferral' : method,
  transactionReference: deferred ? null : 'txn-test-reference', installmentLabel: deferred ? 'Next university installment (W2026)' : null,
  installmentReference: deferred ? 'NEXT-W2026' : null, items: [{ code: course.courseCode, title: course.title, hours: 4, rate: 800, subtotal: 3200 }] });
async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const errors = [], writes = []; page.on('pageerror', error => errors.push(error.message));
    let status = 'Approved', balance = 1800, active = null, attempts = [], confirmation = null, configured = true;
    const output = path.resolve(__dirname, '../../.cache/req90-94'); fs.mkdirSync(output, { recursive: true });
    await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Hosted Stripe Checkout test fixture</h1><p>No real payment is processed in this browser test.</p>' }));
    await page.route('**/api/**', async route => {
      const req = route.request(), endpoint = new URL(req.url()).pathname.replace('/api', ''); let data = {};
      if (endpoint === '/me') data = { profile: { id: 'student', role: 'Student', fullName: 'Mostafa Ibrahim', email: 'mostafa.advising@student.guc.edu.eg', student: { studentType: 'Advising' } } };
      else if (endpoint.endsWith('/settlement/document')) return route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'Content-Disposition': `attachment; filename="${confirmation.paid ? 'payment-receipt' : 'deferral-confirmation'}-test.html"` }, body: renderSettlementDocument(confirmation) });
      else if (endpoint.endsWith('/checkout/cancel')) { writes.push({ action: 'Cancel' }); status = 'AwaitingPayment'; attempts = [{ ...active, status: 'Cancelled' }]; active = null; data = { message: 'Checkout cancelled.' }; }
      else if (endpoint.endsWith('/settlement')) {
        if (req.method() === 'POST') {
          const body = req.postDataJSON(); writes.push(body);
          if (body.method === 'Wallet') { assert(balance >= 3200); balance -= 3200; status = 'Paid'; confirmation = receipt(); data = { message: 'Wallet payment confirmed.' }; }
          else if (body.method === 'Deferred') { status = 'Deferred'; confirmation = receipt(true); data = { message: 'Deferral confirmed.' }; }
          else {
            status = 'AwaitingPayment'; active = { id: paymentId, method: 'Gateway', status: 'Pending', amount: 3200, reference: 'stripe-test-reference', checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_fixture' };
            attempts = [active]; data = { payment: active, message: 'Stripe test checkout is ready.' };
          }
        } else data = { requestId: id, status, amount: 3200, currency: 'EGP', wallet: { balance, currency: 'EGP' }, walletSufficient: balance >= 3200,
          canChoose: ['Approved', 'AwaitingPayment'].includes(status) && !active, gatewayConfigured: configured, activePayment: active, attempts,
          canRetry: !active && attempts.some(attempt => ['Failed', 'Cancelled'].includes(attempt.status)), receipt: confirmation,
          installment: { reference: 'NEXT-W2026', label: 'Next university installment (W2026)', dueDate: null } };
      } else if (endpoint === `/schedules/extra-hours-requests/${id}`) data = { request: {
        _id: id, status, coordinatorDecision: 'Approved', settlementStage: status === 'Paid' ? 'Paid' : status === 'Deferred' ? 'Deferred' : active ? 'Processing' : 'AwaitingPaymentChoice',
        student: { studentId: '64-10009', user: { fullName: 'Mostafa Ibrahim' } }, submittedBy: { fullName: 'Dr. Mona El-Sayed' }, term: { termCode: 'W2026' },
        items: [{ course, courseCredits: 4, hours: 4, courseCategory: 'New', pricePerHour: 800, subtotal: 3200 }], totalHours: 4, additionalHours: 0, totalCost: 3200, responseNote: 'Approved for testing.' }, review: null };
      if (endpoint.endsWith('/history')) data = [];
      await route.fulfill({ json: data });
    });
    const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5174';
    const open = async extra => { await page.goto(`${base}/?payment_request=${id}${extra || ''}`); await page.getByRole('heading', { name: 'Payment and settlement', exact: true }).waitFor(); };
    const panel = page.locator('.extra-hours-settlement');
    const confirm = async () => page.getByRole('dialog').getByRole('button', { name: 'Confirm action' }).click();
    await open(); await panel.getByRole('radio', { name: /^Pay now/ }).check(); await panel.getByRole('radio', { name: /^University wallet/ }).check();
    assert(await panel.getByRole('button', { name: 'Pay from wallet', exact: true }).isDisabled()); assert.equal(writes.length, 0);
    // Successful wallet payment is tested with a sufficient simulated balance.
    balance = 5000; await open(); await panel.getByRole('radio', { name: /^Pay now/ }).check(); await panel.getByRole('radio', { name: /^University wallet/ }).check();
    await panel.getByRole('button', { name: 'Pay from wallet', exact: true }).click(); await confirm();
    await panel.getByRole('heading', { name: 'Payment receipt', exact: true }).waitFor(); assert.equal(balance, 1800); assert.equal(writes.filter(row => row.method === 'Wallet').length, 1);
    await panel.getByRole('button', { name: 'View confirmation details' }).click(); await panel.getByText('txn-test-reference', { exact: true }).waitFor();
    const walletDownload = page.waitForEvent('download'); await panel.getByRole('button', { name: 'Download payment receipt' }).click(); await (await walletDownload).saveAs(path.join(output, 'wallet-receipt.html'));
    assert(fs.readFileSync(path.join(output, 'wallet-receipt.html'), 'utf8').includes('Payment receipt'));
    // Deferral does not debit the wallet and has a distinct document/title.
    status = 'Approved'; confirmation = null; configured = false; await open();
    await panel.getByRole('radio', { name: /^Add to next university installment/ }).check();
    await panel.getByRole('button', { name: 'Confirm installment deferral' }).click(); await confirm();
    await panel.getByRole('heading', { name: 'Deferred-payment confirmation', exact: true }).waitFor(); assert.equal(balance, 1800);
    await panel.getByRole('button', { name: 'View confirmation details' }).click(); await panel.getByText('NEXT-W2026', { exact: true }).waitFor();
    await panel.evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 95)); await page.screenshot({ path: path.join(output, 'deferral-desktop.png'), animations: 'disabled' });
    const deferredDownload = page.waitForEvent('download'); await panel.getByRole('button', { name: 'Download deferral confirmation' }).click(); await (await deferredDownload).saveAs(path.join(output, 'deferral-confirmation.html'));
    assert(fs.readFileSync(path.join(output, 'deferral-confirmation.html'), 'utf8').includes('OUTSTANDING'));
    await page.setViewportSize({ width: 390, height: 844 });
    if (await page.getByRole('button', { name: 'Collapse navigation', exact: true }).count()) await page.getByRole('button', { name: 'Collapse navigation', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#workspace-navigation').getBoundingClientRect().width <= 65);
    await panel.locator('.settlement-confirmation').scrollIntoViewIfNeeded(); await panel.locator('.settlement-confirmation').evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 90));
    await page.screenshot({ path: path.join(output, 'deferral-mobile.png'), animations: 'disabled' }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    // Cancel an open checkout before retrying. A forged return flag cannot show a receipt.
    configured = true; status = 'AwaitingPayment'; confirmation = null;
    active = { id: paymentId, method: 'Gateway', status: 'Pending', reference: 'old-stripe-attempt', amount: 3200, checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_fixture' }; attempts = [active];
    await open('&success=true'); await panel.getByRole('button', { name: 'Cancel checkout' }).click(); await confirm();
    await panel.getByText('The previous gateway attempt failed or was cancelled. You can retry Stripe Checkout or choose another option.').waitFor();
    assert.equal(await panel.getByRole('heading', { name: 'Payment receipt', exact: true }).count(), 0);
    await panel.getByRole('radio', { name: /^Pay now/ }).check(); await panel.getByRole('radio', { name: /^Stripe test Checkout/ }).check();
    await panel.getByRole('button', { name: 'Retry Stripe Checkout' }).click(); await confirm(); await page.waitForURL('https://checkout.stripe.com/**');
    assert(writes.find(row => row.method === 'Gateway')?.attemptKey);
    await open('&payment_return=' + paymentId + '&success=true'); await panel.getByRole('button', { name: 'Resume Stripe Checkout' }).waitFor();
    assert.equal(await panel.getByRole('heading', { name: 'Payment receipt', exact: true }).count(), 0);
    status = 'Paid'; active = null; attempts[0].status = 'Successful'; confirmation = receipt(false, 'Stripe test Checkout');
    await panel.getByRole('button', { name: 'Refresh payment status' }).click(); await panel.getByRole('heading', { name: 'Payment receipt', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await page.route('**/settlement-document-preview', route => route.fulfill({ contentType: 'text/html', body: renderSettlementDocument(receipt(true)) }));
    await page.goto(`${base}/settlement-document-preview`);
    await page.getByRole('heading', { name: 'Deferred-payment confirmation', exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'downloaded-confirmation-mobile.png'), fullPage: true, animations: 'disabled' });
    console.log('PASS: insufficient/successful wallet, explicit settlement confirmation, non-paid deferral document, downloads, mobile fit, cancel/retry, Stripe redirect/return and no success from forged browser flags. Mock APIs only.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
