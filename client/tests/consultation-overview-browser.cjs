// Mocked browser checks for retired workspace pages and active appointment views.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    const errors = [], retiredReads = [];
    const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
    let role = 'Advisor';
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/me') return route.fulfill({ json: { profile: {
        id: role, role, fullName: 'Test User',
        ...(role === 'Student' ? { student: { studentType: 'Advising' } } : {})
      } } });
      if (url.pathname === '/api/notifications') {
        return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      }
      if (url.pathname === '/api/pending-work-dashboard') {
        return route.fulfill({ json: { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] } });
      }
      if (url.pathname === '/api/submitted-graduation-plans') {
        return route.fulfill({ json: { plans: [] } });
      }
      if (url.pathname === '/api/consultations' || url.pathname.startsWith('/api/consultations/') ||
        url.pathname.startsWith('/api/communication-oversight/')) {
        retiredReads.push(url.pathname);
      }
      if (url.pathname === '/api/appointments/history' || url.pathname === '/api/appointments/advisor') {
        return route.fulfill({ json: { appointments: [] } });
      }
      return route.fulfill({ json: {} });
    });

    for (const participant of ['Advisor', 'Student']) {
      role = participant;
      await page.goto(`${base}/?page=consultationFollowUps`);
      const available = participant === 'Advisor' ? 'Appointments' : 'Consultation history';
      await page.getByRole('button', { name: available, exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Consultation follow-up', exact: true }).count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Consultation follow-up', exact: true }).count(), 0);
      await page.getByRole('button', { name: available, exact: true }).click();
      await page.getByRole('heading', { name: available, exact: true }).waitFor();
    }

    const navigation = page.getByRole('navigation', { name: 'Workspace pages' });
    role = 'Administrator';
    for (const retiredTab of ['consultationOverview', 'communicationOversight']) {
      await page.goto(`${base}/?page=${retiredTab}`);
      await navigation.getByRole('button', { name: 'Home', exact: true }).waitFor();
      await page.waitForURL(url => !url.searchParams.has('page'));
      for (const name of ['Consultation overview', 'Communication oversight']) {
        assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0);
        assert.equal(await page.getByRole('heading', { name, exact: true }).count(), 0);
      }
    }
    assert.deepEqual(retiredReads, []);
    assert.deepEqual(errors, []);
    console.log('PASS: retired admin links return to Home, and appointment history and agenda remain available.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
