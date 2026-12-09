// Run against Vite with mocked APIs; no email or Google events are sent.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const page = await browser.newPage();
    const errors = [], requests = [];
    let failSync = true;
    let calendarStatus = 'Failed';
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: 'student-fixture', role: 'Student', fullName: 'Test Student', email: 'student@student.guc.edu.eg',
        student: { studentType: 'Advising' }
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [{
        _id: '111111111111111111111111', type: 'AppointmentConfirmation', title: 'Appointment confirmed',
        message: 'Schedule Review on 7 January, 09:00 (Africa/Cairo).', createdAt: '2026-12-06T12:00:00Z', isRead: false
      }], unreadCount: 1, nextCursor: null } });
      if (path === '/calendar/google/status') return route.fulfill({ json: {
        connected: true, accountEmail: 'student@example.com', calendarUrl: 'https://calendar.google.com/'
      } });
      if (path === '/appointments/mine') return route.fulfill({ json: { appointments: [{
        id: 'appointment-fixture', advisor: { name: 'Test Advisor' }, startAt: '2030-01-07T07:00:00.000Z',
        endAt: '2030-01-07T07:30:00.000Z', durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo',
        purpose: 'Schedule Review', status: 'Booked', calendarSync: { status: calendarStatus }
      }] } });
      if (path === '/appointments/calendar-sync') {
        requests.push({ path, method: request.method(), body: request.postData() });
        if (failSync) return route.fulfill({ status: 503, json: { message: 'Could not queue calendar synchronization.' } });
        calendarStatus = 'Synced';
        return route.fulfill({ status: 202, json: { queued: 1, message: '1 appointment calendar update(s) queued. Refresh appointments shortly to check synchronization.' } });
      }
      if (path === '/calendar/google/sync') assert.fail('Appointment sync must not invoke class schedule synchronization.');
      return route.fulfill({ json: {} });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    await page.getByRole('button', { name: 'Advisor appointments', exact: true }).click();
    await page.getByText('Connected to student@example.com.', { exact: true }).waitFor();
    await page.getByText('Calendar sync failed — automatic retry pending', { exact: true }).waitFor();
    const card = page.locator('.student-appointment-card');
    await card.getByText('Booked', { exact: true }).waitFor();
    assert.match(await card.locator('strong').textContent(), /GMT\+2/);
    await page.getByRole('button', { name: 'Sync appointments', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Could not queue calendar synchronization.' }).first().waitFor();
    await card.getByText('Booked', { exact: true }).waitFor();
    failSync = false;
    await page.getByRole('button', { name: 'Sync appointments', exact: true }).click();
    await page.getByText('1 appointment calendar update(s) queued.', { exact: false }).first().waitFor();
    await page.getByText('Connected to student@example.com.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Refresh appointments', exact: true }).click();
    await card.getByText('Calendar up to date', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Notifications (1 unread)', exact: true }).click();
    await page.getByRole('heading', { name: 'Appointment confirmed', exact: true }).waitFor();
    assert.equal(requests.length, 2);
    assert.ok(requests.every(request => request.method === 'POST' && !request.body));
    assert.deepEqual(errors, []);
    console.log('PASS: appointment calendar status, retry errors, queued feedback, connected account retention, notification display and Cairo offset. Mock APIs only.');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
