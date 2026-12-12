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
          id: 'availability-fixture', version: 1, timeZone: 'Africa/Cairo',
          appointmentDurationMinutes: capturedBody.appointmentDurationMinutes,
          weeklyWindows: capturedBody.weeklyWindows,
          blockedPeriods: capturedBody.blockedPeriods.map((period, index) => ({ ...period, id: `blocked-${index}` })),
          updatedAt: '2026-12-05T12:00:00.000Z'
        } } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    const navigation = page.getByRole('navigation', { name: 'Workspace pages' });
    await navigation.getByRole('button', { name: 'Appointments', exact: true }).click();
    assert.equal(await navigation.getByRole('button', { name: 'My availability', exact: true }).count(), 0);
    await page.getByRole('heading', { name: 'Consultation agenda', exact: true }).waitFor();
    const sections = page.getByRole('group', { name: 'Appointment sections' });
    await sections.getByRole('button', { name: 'My availability', exact: true }).click();
    await page.getByText('Loading your availability').waitFor();
    await availabilityReadStarted;
    releaseAvailabilityRead();
    await page.getByRole('heading', { name: 'My availability', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Consultation agenda', exact: true }).count(), 0);

    await page.getByText('Cairo time', { exact: true }).waitFor();
    assert.equal(await page.locator('input[name="timeZone"]').count(), 0);
    await page.locator('input[name="appointmentDurationMinutes"]').fill('30');
    await sections.getByRole('button', { name: 'Agenda', exact: true }).click();
    await page.getByRole('heading', { name: 'Consultation agenda', exact: true }).waitFor();
    await sections.getByRole('button', { name: 'My availability', exact: true }).click();
    assert.equal(await page.locator('input[name="appointmentDurationMinutes"]').inputValue(), '30');
    await page.getByRole('button', { name: 'Add window', exact: true }).click();
    await page.getByLabel('Window 1 start time').fill('09:00');
    await page.getByLabel('Window 1 end time').fill('12:00');
    await page.getByRole('button', { name: 'Add blocked dates', exact: true }).click();
    await page.getByLabel('Blocked period 1 first date').fill('2027-01-11');
    await page.getByLabel('Blocked period 1 last date').fill('2027-01-12');
    await page.getByRole('button', { name: 'Add blocked dates', exact: true }).click();
    await page.getByLabel('Blocked period 2 first date').fill('2027-01-15');

    await page.getByRole('button', { name: 'Save availability', exact: true }).click();
    await saveStarted;
    for (const control of [
      page.locator('input[name="appointmentDurationMinutes"]'),
      page.getByLabel('Window 1 start time'),
      page.getByLabel('Blocked period 1 first date'),
      page.getByRole('button', { name: 'Add window', exact: true }),
      page.getByRole('button', { name: 'Add blocked dates', exact: true })
    ]) assert.equal(await control.isDisabled(), true);
    assert.equal(capturedBody.timeZone, undefined);
    assert.deepEqual(capturedBody.blockedPeriods, [
      { startDate: '2027-01-11', endDate: '2027-01-12' },
      { startDate: '2027-01-15', endDate: '2027-01-15' }
    ]);
    releaseSave();
    await page.locator('.advisor-availability').getByRole('status').filter({ hasText: 'Availability saved.' }).waitFor();
    assert.equal(await page.getByLabel('Blocked period 1 first date').inputValue(), '2027-01-11');
    assert.equal(await page.getByLabel('Blocked period 1 last date').inputValue(), '2027-01-12');
    assert.equal(await page.getByLabel('Window 1 start time').isDisabled(), false);
    assert.equal(await page.locator('.advisor-availability input[type="datetime-local"]').count(), 0);

    failSave = true;
    saveStarted = new Promise(resolve => { saveStartedResolve = resolve; });
    await page.getByRole('button', { name: 'Save availability', exact: true }).click();
    await saveStarted;
    releaseSave();
    await page.locator('.advisor-availability').getByRole('alert').filter({ hasText: 'Availability validation failed.' }).waitFor();
    assert.equal(await page.getByLabel('Window 1 start time').inputValue(), '09:00');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.locator('.advisor-availability').evaluate(element => element.scrollWidth <= element.clientWidth),
      'The availability form should fit a phone viewport.');
    assert.deepEqual(errors, []);
    console.log('PASS: Cairo label, date-only ranges, single-day blocks, save feedback, and mobile layout. Mock APIs only.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
