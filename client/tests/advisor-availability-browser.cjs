// Component-level REQ 143 test using the repository's Playwright browser-test convention.
// Run against Vite with Playwright available; all API calls are intercepted fixtures.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    let releaseAvailabilityRead;
    const availabilityReadStarted = new Promise(resolve => { releaseAvailabilityRead = resolve; });
    let releaseSave;
    let saveStartedResolve;
    let saveStarted = new Promise(resolve => { saveStartedResolve = resolve; });
    let capturedBody;
    let failSave = false;
    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: { id: 'advisor-fixture', role: 'Advisor', fullName: 'Test Advisor', email: 'advisor@guc.edu.eg' } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/advisor-availability/me' && request.method() === 'GET') {
        releaseAvailabilityRead();
        await new Promise(resolve => { releaseAvailabilityRead = resolve; });
        return route.fulfill({ json: { availability: null } });
      }
      if (path === '/advisor-availability/me' && request.method() === 'PUT') {
        capturedBody = request.postDataJSON();
        saveStartedResolve();
        await new Promise(resolve => { releaseSave = resolve; });
        if (failSave) return route.fulfill({ status: 400, json: { message: 'Availability validation failed.' } });
        return route.fulfill({ json: { message: 'Availability saved.', availability: {
          id: 'availability-fixture', version: 1, timeZone: capturedBody.timeZone,
          appointmentDurationMinutes: capturedBody.appointmentDurationMinutes,
          weeklyWindows: capturedBody.weeklyWindows,
          blockedPeriods: capturedBody.blockedPeriods.map((period, index) => ({ ...period, id: `blocked-${index}` })),
          updatedAt: '2026-12-05T12:00:00.000Z'
        } } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    await page.getByRole('button', { name: 'My availability', exact: true }).click();
    await page.getByText('Loading your availability').waitFor();
    await availabilityReadStarted;
    releaseAvailabilityRead();
    await page.getByRole('heading', { name: 'My availability', exact: true }).waitFor();

    await page.locator('input[name="timeZone"]').fill('Africa/Cairo');
    await page.locator('input[name="appointmentDurationMinutes"]').fill('30');
    await page.getByRole('button', { name: 'Add window', exact: true }).click();
    await page.getByLabel('Window 1 start time').fill('09:00');
    await page.getByLabel('Window 1 end time').fill('12:00');
    await page.getByRole('button', { name: 'Add blocked period', exact: true }).click();
    await page.getByLabel('Blocked period 1 start UTC').fill('2027-01-11T08:00');
    await page.getByLabel('Blocked period 1 end UTC').fill('2027-01-11T10:00');

    await page.getByRole('button', { name: 'Save availability', exact: true }).click();
    await saveStarted;
    for (const control of [
      page.locator('input[name="timeZone"]'),
      page.locator('input[name="appointmentDurationMinutes"]'),
      page.getByLabel('Window 1 start time'),
      page.getByLabel('Blocked period 1 start UTC'),
      page.getByRole('button', { name: 'Add window', exact: true }),
      page.getByRole('button', { name: 'Add blocked period', exact: true })
    ]) assert.equal(await control.isDisabled(), true);
    assert.equal(capturedBody.blockedPeriods[0].startAt, '2027-01-11T08:00:00.000Z');
    assert.equal(capturedBody.blockedPeriods[0].endAt, '2027-01-11T10:00:00.000Z');
    releaseSave();
    await page.locator('.advisor-availability').getByRole('status').filter({ hasText: 'Availability saved.' }).waitFor();
    assert.equal(await page.locator('input[name="timeZone"]').inputValue(), 'Africa/Cairo');
    assert.equal(await page.getByLabel('Blocked period 1 start UTC').inputValue(), '2027-01-11T08:00');
    assert.equal(await page.getByLabel('Window 1 start time').isDisabled(), false);

    failSave = true;
    saveStarted = new Promise(resolve => { saveStartedResolve = resolve; });
    await page.getByRole('button', { name: 'Save availability', exact: true }).click();
    await saveStarted;
    releaseSave();
    await page.locator('.advisor-availability').getByRole('alert').filter({ hasText: 'Availability validation failed.' }).waitFor();
    assert.equal(await page.locator('input[name="timeZone"]').inputValue(), 'Africa/Cairo');
    assert.equal(await page.getByLabel('Window 1 start time').inputValue(), '09:00');
    assert.deepEqual(errors, []);
    console.log('PASS: loading, UTC payload serialization, disabled editing while saving, success preservation, and API error preservation. Mock APIs only.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
