// Component-level browser coverage; run with the repository's Playwright setup and Vite running.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let releaseFirstRead;
    let firstReadStartedResolve;
    const firstReadStarted = new Promise(resolve => { firstReadStartedResolve = resolve; });
    let readCount = 0;
    let failLoad = true;
    let saveCount = 0;
    let failSave = false;
    let savedBody;

    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: 'coordinator-fixture', role: 'Coordinator', fullName: 'Test Coordinator', email: 'coord@guc.edu.eg'
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/appointment-policies/current' && request.method() === 'GET') {
        readCount++;
        if (failLoad) {
          if (readCount === 1) {
            firstReadStartedResolve();
            await new Promise(resolve => { releaseFirstRead = resolve; });
          }
          return route.fulfill({ status: 503, json: { message: 'Policy service unavailable.' } });
        }
        return route.fulfill({ json: { policy: null } });
      }
      if (path === '/appointment-policies/current' && request.method() === 'PUT') {
        saveCount++;
        savedBody = request.postDataJSON();
        if (failSave) return route.fulfill({ status: 400, json: { message: 'Policy validation failed.' } });
        return route.fulfill({ json: { message: 'Appointment policy saved.', policy: {
          id: 'policy-fixture', version: 1,
          bookingNotice: savedBody.bookingNotice,
          cancellationNotice: savedBody.cancellationNotice,
          reminders: savedBody.reminders.map((reminder, index) => ({ ...reminder, id: `reminder-${index}` })),
          updatedBy: 'coordinator-fixture', updatedAt: '2026-12-05T12:00:00.000Z'
        } } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(`${process.env.TEST_BASE_URL || 'http://127.0.0.1:5173'}/?page=appointmentPolicies`);
    await page.getByText('Loading appointment policy').waitFor();
    await firstReadStarted;
    releaseFirstRead();
    await page.getByRole('alert').filter({ hasText: 'Policy service unavailable.' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Save appointment policy', exact: true }).count(), 0,
      'a failed GET must not expose an empty policy form');

    failLoad = false;
    await page.getByRole('button', { name: 'Retry loading policy', exact: true }).click();
    await page.getByText('No global policy is configured yet. Enter the values approved by your team.').waitFor();
    assert.ok(readCount >= 4, 'retry issues another GET after automatic retries, including any StrictMode reads');

    await page.getByRole('button', { name: 'Save appointment policy', exact: true }).click();
    assert.equal(saveCount, 0, 'required values prevent an invalid submission');
    await page.getByLabel('Minimum booking notice (minutes)').fill('120');
    await page.getByLabel('Minimum cancellation notice (minutes)').fill('60');
    await page.getByRole('button', { name: 'Add reminder', exact: true }).click();
    await page.getByLabel('Reminder 1 (minutes before appointment)').fill('1440');
    await page.getByRole('button', { name: 'Save appointment policy', exact: true }).click();
    await page.locator('.appointment-policy').getByRole('status').filter({ hasText: 'Appointment policy saved.' }).waitFor();
    assert.deepEqual(savedBody, {
      expectedVersion: 0,
      bookingNotice: { minimumLeadTimeMinutes: 120 },
      cancellationNotice: { minimumLeadTimeMinutes: 60 },
      reminders: [{ leadTimeMinutes: 1440 }]
    });
    assert.equal(await page.getByLabel('Reminder 1 (minutes before appointment)').inputValue(), '1440');

    failSave = true;
    await page.getByLabel('Minimum cancellation notice (minutes)').fill('45');
    await page.getByRole('button', { name: 'Save appointment policy', exact: true }).click();
    await page.locator('.appointment-policy').getByRole('alert').filter({ hasText: 'Policy validation failed.' }).waitFor();
    assert.equal(await page.getByLabel('Minimum cancellation notice (minutes)').inputValue(), '45',
      'API errors leave the edited values in the form');
    assert.equal(await page.getByLabel('Reminder 1 (minutes before appointment)').inputValue(), '1440');
    assert.deepEqual(errors, []);
    console.log('PASS: loading, failed-load retry, validation, save payload/state, and API error preservation. Mock APIs only.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
