// Mocked browser checks for the Administrator overview and retired follow-up page.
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
      if (url.pathname === '/api/consultations/overview') {
        assert.equal(role, 'Administrator');
        const totals = { bookings: 5, statuses: { Booked: 1, Completed: 1, Cancelled: 1, Rescheduled: 1, NoShow: 1 },
          occupiedMinutes: 90, availableMinutes: 150, utilizationPercent: 60, attendancePercent: 50 };
        const advisor = { id: 'advisor-fixture', name: 'Dr. Sarah Smith' };
        return route.fulfill({ json: {
          range: { fromDate: url.searchParams.get('fromDate'), toDate: url.searchParams.get('toDate') },
          totals, byAdvisor: [{ ...totals, advisor }], advisors: [advisor],
          definitions: { utilization: 'Occupied minutes divided by configured availability, excluding blocked periods.' }
        } });
      }
      if (url.pathname === '/api/consultations' || url.pathname.startsWith('/api/consultations/')) {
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
      const available = participant === 'Advisor' ? 'Advisor appointments' : 'Consultation history';
      await page.getByRole('button', { name: available, exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Consultation follow-up', exact: true }).count(), 0);
      assert.equal(await page.getByRole('heading', { name: 'Consultation follow-up', exact: true }).count(), 0);
      await page.getByRole('button', { name: available, exact: true }).click();
      await page.getByRole('heading', { name: available, exact: true }).waitFor();
    }

    const overviewUrl = `${base}/?page=consultationOverview`;
    const navigation = page.getByRole('navigation', { name: 'Workspace pages' });
    const overviewTab = navigation.getByRole('button', { name: 'Consultation overview', exact: true });
    role = 'Coordinator';
    await page.goto(overviewUrl);
    await navigation.getByRole('button', { name: 'Home', exact: true }).waitFor();
    assert.equal(await overviewTab.count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Consultation overview', exact: true }).count(), 0);

    role = 'Administrator';
    await page.goto(overviewUrl);
    await overviewTab.waitFor();
    await page.getByRole('heading', { name: 'Appointment outcomes', exact: true }).waitFor();
    await page.getByRole('cell', { name: 'Dr. Sarah Smith', exact: true }).waitFor();
    assert.equal(await page.getByText('Follow-up completion', { exact: true }).count(), 0);
    await page.getByLabel('From date', { exact: true }).fill('2026-12-01');
    await page.getByLabel('Through date', { exact: true }).fill('2026-12-07');
    await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await page.getByText('Consultations starting 2026-12-01 through 2026-12-07, inclusive', { exact: false }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.locator('.consultation-overview').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    assert.deepEqual(retiredReads, []);
    assert.deepEqual(errors, []);
    console.log('PASS: retired follow-up navigation, appointment history and agenda, Administrator-only overview, filters, and mobile layout.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
