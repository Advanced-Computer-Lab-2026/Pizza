// Component-level REQ 145 browser test; follows the existing Playwright fixture convention.
// Run with Playwright available and Vite running: node tests/appointment-booking-browser.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    const errors = [];
    let slotReads = 0;
    page.on('pageerror', error => errors.push(error.message));

    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: 'advising-student-fixture', role: 'Student', fullName: 'Test Student', email: 'student@student.guc.edu.eg',
        student: { studentType: 'Advising' }
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/appointments/my-advisor/slots') {
        slotReads++;
        if (slotReads === 1) return route.fulfill({ json: {
          advisor: { id: 'advisor-fixture', name: 'Test Advisor', timeZone: 'Europe/Berlin' },
          slots: [
            { startAt: '2026-10-25T00:00:00.000Z', endAt: '2026-10-25T00:15:00.000Z', timeZone: 'Europe/Berlin', localStart: '2026-10-25T02:00', localOffset: '+02:00' },
            { startAt: '2026-10-25T01:00:00.000Z', endAt: '2026-10-25T01:15:00.000Z', timeZone: 'Europe/Berlin', localStart: '2026-10-25T02:00', localOffset: '+01:00' }
          ]
        } });
        return route.fulfill({ status: 503, json: { message: 'Slot service unavailable.' } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    await page.getByRole('button', { name: 'Advisor appointments', exact: true }).click();
    await page.getByRole('heading', { name: 'Advisor appointments', exact: true }).waitFor();
    await page.getByLabel('From (your local time)').fill('2026-10-24T00:00');
    await page.getByLabel('Through (your local time)').fill('2026-10-27T00:00');
    await page.getByRole('button', { name: 'Find available times', exact: true }).click();

    const options = page.locator('.appointment-booking-form select').first().locator('option');
    await options.nth(1).waitFor();
    const repeatedLabels = (await options.allTextContents()).filter(text => text.includes('2026-10-25 02:00'));
    assert.deepEqual(repeatedLabels, [
      '2026-10-25 02:00 (UTC+02:00, Europe/Berlin)',
      '2026-10-25 02:00 (UTC+01:00, Europe/Berlin)'
    ]);

    await page.getByLabel('From (your local time)').fill('2026-11-01T00:00');
    await page.getByLabel('Through (your local time)').fill('2026-11-02T00:00');
    await page.getByRole('button', { name: 'Find available times', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Slot service unavailable.' }).waitFor();
    assert.equal(await page.locator('.appointment-booking-form').count(), 0, 'failed refresh must not leave old slots bookable');
    assert.deepEqual(errors, []);
    console.log('PASS: latest-search state and distinct repeated DST labels. Mock APIs only.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
