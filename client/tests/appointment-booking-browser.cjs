// Mocked REQ 145–146 browser flow. Run with Playwright and a local frontend.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

const cairo = 'Africa/Cairo';
const advisor = { id: 'advisor-fixture', name: 'Test Advisor', timeZone: cairo };
const originalAdvisor = { id: 'original-advisor', name: 'Original Advisor', timeZone: cairo };
const first = {
  startAt: '2030-01-08T07:00:00.000Z', endAt: '2030-01-08T07:30:00.000Z', localStart: '2030-01-08T09:00'
};
const second = {
  startAt: '2030-01-08T08:00:00.000Z', endAt: '2030-01-08T08:30:00.000Z', localStart: '2030-01-08T10:00'
};
const replacementSlot = {
  startAt: '2030-01-07T07:30:00.000Z', endAt: '2030-01-07T08:00:00.000Z', localStart: '2030-01-07T09:30'
};

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ timezoneId: 'America/Los_Angeles', viewport: { width: 1440, height: 1000 } });
    await page.clock.setFixedTime(new Date('2029-12-31T22:30:00.000Z'));
    await page.addInitScript(() => { window.confirm = () => true; });
    const errors = [];
    const slotRequests = [];
    const appointments = [{
      id: 'original', advisor: originalAdvisor, startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: cairo, purpose: 'Schedule Review', status: 'Booked'
    }, {
      id: 'dst-first', advisor: { name: 'DST Advisor' }, startAt: '2026-10-25T00:00:00.000Z', endAt: '2026-10-25T00:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: 'Europe/Berlin', purpose: 'Other', status: 'Cancelled'
    }, {
      id: 'dst-second', advisor: { name: 'DST Advisor' }, startAt: '2026-10-25T01:00:00.000Z', endAt: '2026-10-25T01:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: 'Europe/Berlin', purpose: 'Other', status: 'Cancelled'
    }];
    let failDay = true;
    page.on('pageerror', error => errors.push(error.message));

    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: 'student-fixture', role: 'Student', fullName: 'Test Student', email: 'student@student.guc.edu.eg',
        student: { studentType: 'Advising' }
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/appointments/mine') return route.fulfill({ json: { appointments } });
      if (path === '/appointments/my-advisor/slots' || path === '/appointments/original/reschedule-slots') {
        const fromDate = url.searchParams.get('fromDate');
        const throughDate = url.searchParams.get('throughDate');
        slotRequests.push({ path, fromDate, throughDate });
        const rescheduling = path.includes('reschedule-slots');
        if (!rescheduling && fromDate === '2030-01-08' && failDay) {
          return route.fulfill({ status: 400, json: { message: 'Daily slots unavailable.' } });
        }
        const candidates = rescheduling ? [replacementSlot] : [first, second];
        const slots = candidates.filter(({ localStart, startAt }) => {
          const date = localStart.slice(0, 10);
          return date >= fromDate && date <= throughDate &&
            !appointments.some(item => item.status === 'Booked' && item.startAt === startAt);
        });
        return route.fulfill({ json: { advisor: rescheduling ? originalAdvisor : advisor, slots } });
      }
      if (path === '/appointments' && request.method() === 'POST') {
        assert.deepEqual(request.postDataJSON(), { startAt: second.startAt, purpose: 'Extra Hours' });
        appointments.push({ ...second, id: 'new-booking', advisor, durationMinutes: 30, timeZoneAtBooking: cairo,
          purpose: 'Extra Hours', status: 'Booked' });
        return route.fulfill({ json: { message: 'Appointment booked.' } });
      }
      if (path === '/appointments/original/reschedule') {
        assert.deepEqual(request.postDataJSON(), { startAt: replacementSlot.startAt });
        appointments[0].status = 'Rescheduled';
        appointments.push({ ...appointments[0], ...replacementSlot, id: 'replacement', status: 'Booked' });
        return route.fulfill({ json: { message: 'Appointment rescheduled.' } });
      }
      if (path === '/appointments/replacement/cancel') {
        const replacement = appointments.find(item => item.id === 'replacement');
        assert.equal(replacement?.status, 'Booked');
        replacement.status = 'Cancelled';
        return route.fulfill({ json: { message: 'Appointment cancelled.' } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    await page.getByRole('button', { name: 'Advisor appointments', exact: true }).click();
    await page.getByRole('heading', { name: 'January 2030', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Previous month' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: /January 1, no available times/ }).getAttribute('aria-current'), 'date');
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.getByRole('heading', { name: 'February 2030', exact: true }).waitFor();
    await page.getByText('No available times this month.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'This month' }).click();
    const availableDay = page.getByRole('button', { name: /January 8, 2 available times/ });
    await availableDay.click();
    assert.equal(await availableDay.getAttribute('aria-pressed'), 'true');
    assert.ok(await availableDay.evaluate(button =>
      getComputedStyle(button.querySelector('time')).color === getComputedStyle(button).color));
    await page.getByRole('alert').filter({ hasText: 'Daily slots unavailable.' }).waitFor();
    assert.equal(await page.getByRole('radio').count(), 0);
    failDay = false;
    await page.getByRole('button', { name: 'Retry times' }).click();
    await page.getByText('Tuesday, January 8', { exact: true }).waitFor();
    await page.locator('.appointment-time-option').filter({ hasText: '10:00' }).click();
    await page.getByLabel('Purpose').selectOption('Extra Hours');
    await page.getByRole('button', { name: 'Confirm appointment' }).click();
    await page.getByText('Appointment booked.', { exact: true }).waitFor();
    await page.getByRole('button', { name: /January 8, 1 available time/ }).waitFor();
    assert.equal(await page.getByRole('radio').count(), 1);
    assert.ok(slotRequests.some(({ fromDate, throughDate }) => fromDate === '2030-01-08' && throughDate === fromDate));

    const historyLabels = await page.locator('.student-appointment-card strong').allTextContents();
    const repeatedHourLabels = historyLabels.filter(label => label.includes('2:00'));
    assert.equal(repeatedHourLabels.length, 2);
    assert.match(repeatedHourLabels[0] + repeatedHourLabels[1], /GMT\+2/);
    assert.match(repeatedHourLabels[0] + repeatedHourLabels[1], /GMT\+1/);
    const original = page.locator('.student-appointment-card').filter({ hasText: 'Original Advisor' });
    await original.getByRole('button', { name: 'Reschedule', exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.textContent.trim() === 'Find a replacement time');
    await page.getByText('Original Advisor:', { exact: false }).first().waitFor();
    await page.getByRole('button', { name: /January 7, 1 available time/ }).click();
    await page.locator('.appointment-time-option').filter({ hasText: '09:30' }).click();
    assert.equal(await page.getByLabel('Purpose').count(), 0);
    await page.getByRole('button', { name: 'Confirm reschedule' }).click();
    await page.getByText('Appointment rescheduled.', { exact: true }).waitFor();
    await original.getByText('Rescheduled', { exact: true }).waitFor();
    const replacement = original.filter({ hasText: '9:30' });
    await replacement.getByRole('button', { name: 'Cancel appointment' }).click();
    await replacement.getByText('Cancelled', { exact: true }).waitFor();
    assert.ok(slotRequests.some(({ path, fromDate, throughDate }) =>
      path.endsWith('/reschedule-slots') && fromDate === '2030-01-07' && throughDate === fromDate));

    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.locator('.appointment-picker').evaluate(element => element.scrollWidth <= element.clientWidth));
    assert.deepEqual(errors, []);
    console.log('PASS: Cairo month navigation, date selection, retry, booking, rescheduling, cancellation, and mobile layout.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
