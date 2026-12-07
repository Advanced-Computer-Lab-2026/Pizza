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
    let slotServiceUnavailable = false;
    let appointments = [{
      id: 'appointment-fixture', advisor: { id: 'advisor-fixture', name: 'Original Advisor' },
      startAt: '2030-01-07T07:00:00.000Z', endAt: '2030-01-07T07:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: 'Africa/Cairo', purpose: 'Schedule Review', status: 'Booked'
    }, {
      id: 'dst-first', advisor: { name: 'DST Advisor' }, startAt: '2026-10-25T00:00:00.000Z', endAt: '2026-10-25T00:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: 'Europe/Berlin', purpose: 'Other', status: 'Cancelled'
    }, {
      id: 'dst-second', advisor: { name: 'DST Advisor' }, startAt: '2026-10-25T01:00:00.000Z', endAt: '2026-10-25T01:30:00.000Z',
      durationMinutes: 30, timeZoneAtBooking: 'Europe/Berlin', purpose: 'Other', status: 'Cancelled'
    }];
    await page.addInitScript(() => { window.confirm = () => true; });
    page.on('pageerror', error => errors.push(error.message));

    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: 'advising-student-fixture', role: 'Student', fullName: 'Test Student', email: 'student@student.guc.edu.eg',
        student: { studentType: 'Advising' }
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/appointments/mine') return route.fulfill({ json: { appointments } });
      if (path === '/appointments/appointment-fixture/reschedule') {
        const { startAt } = request.postDataJSON();
        appointments[0] = { ...appointments[0], status: 'Rescheduled', rescheduledTo: 'replacement-fixture' };
        appointments.push({
          id: 'replacement-fixture', advisor: { id: 'advisor-fixture', name: 'Test Advisor' },
          startAt, endAt: '2030-01-07T08:00:00.000Z', durationMinutes: 30,
          timeZoneAtBooking: 'Africa/Cairo', purpose: 'Schedule Review', status: 'Booked', rescheduledFrom: 'appointment-fixture'
        });
        return route.fulfill({ json: { message: 'Appointment rescheduled.' } });
      }
      if (path === '/appointments/replacement-fixture/cancel') {
        const replacement = appointments.find(appointment => appointment.id === 'replacement-fixture');
        assert.ok(replacement, 'the replacement appointment must exist before cancellation');
        assert.equal(replacement.status, 'Booked', 'only the Booked replacement should be cancelled');
        replacement.status = 'Cancelled';
        replacement.cancelledAt = '2029-12-01T00:00:00.000Z';
        return route.fulfill({ json: { message: 'Appointment cancelled.' } });
      }
      if (path === '/appointments/appointment-fixture/reschedule-slots') return route.fulfill({ json: {
        advisor: { id: 'advisor-fixture', name: 'Original Advisor', timeZone: 'Africa/Cairo' }, durationMinutes: 30,
        slots: [{ startAt: '2030-01-07T07:30:00.000Z', endAt: '2030-01-07T08:00:00.000Z', timeZone: 'Africa/Cairo', localStart: '2030-01-07T09:30', localOffset: '+02:00' }]
      } });
      if (path === '/appointments/my-advisor/slots') {
        slotReads++;
        if (slotServiceUnavailable) return route.fulfill({ status: 503, json: { message: 'Slot service unavailable.' } });
        if (slotReads === 1) return route.fulfill({ json: {
          advisor: { id: 'advisor-fixture', name: 'Test Advisor', timeZone: 'Europe/Berlin' },
          slots: [
            { startAt: '2026-10-25T00:00:00.000Z', endAt: '2026-10-25T00:15:00.000Z', timeZone: 'Europe/Berlin', localStart: '2026-10-25T02:00', localOffset: '+02:00' },
            { startAt: '2026-10-25T01:00:00.000Z', endAt: '2026-10-25T01:15:00.000Z', timeZone: 'Europe/Berlin', localStart: '2026-10-25T02:00', localOffset: '+01:00' }
          ]
        } });
        return route.fulfill({ json: {
          advisor: { id: 'advisor-fixture', name: 'Test Advisor', timeZone: 'Africa/Cairo' },
          slots: [{ startAt: '2030-01-07T07:30:00.000Z', endAt: '2030-01-07T08:00:00.000Z', timeZone: 'Africa/Cairo', localStart: '2030-01-07T09:30', localOffset: '+02:00' }]
        } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5173');
    await page.getByRole('button', { name: 'Advisor appointments', exact: true }).click();
    await page.getByRole('heading', { name: 'Advisor appointments', exact: true }).waitFor();
    const historyLabels = await page.locator('.student-appointment-card strong').allTextContents();
    const repeatedHourLabels = historyLabels.filter(label => label.includes('2:00'));
    assert.equal(repeatedHourLabels.length, 2, 'both repeated local appointment times should be displayed');
    assert.notEqual(repeatedHourLabels[0], repeatedHourLabels[1], 'UTC offset must distinguish repeated-hour appointments');
    assert.match(repeatedHourLabels[0] + repeatedHourLabels[1], /GMT\+2/);
    assert.match(repeatedHourLabels[0] + repeatedHourLabels[1], /GMT\+1/);
    await page.getByLabel('From (your local time)').fill('2026-10-24T00:00');
    await page.getByLabel('Through (your local time)').fill('2026-10-27T00:00');
    await page.getByRole('button', { name: 'Find available times', exact: true }).click();

    const options = page.locator('.appointment-booking-form select').first().locator('option');
    await options.nth(1).waitFor({ state: 'attached' });
    const repeatedLabels = (await options.allTextContents()).filter(text => text.includes('2026-10-25 02:00'));
    assert.deepEqual(repeatedLabels, [
      '2026-10-25 02:00 (UTC+02:00, Europe/Berlin)',
      '2026-10-25 02:00 (UTC+01:00, Europe/Berlin)'
    ]);

    await page.getByLabel('From (your local time)').fill('2026-11-01T00:00');
    await page.getByLabel('Through (your local time)').fill('2026-11-02T00:00');
    slotServiceUnavailable = true;
    await page.getByRole('button', { name: 'Find available times', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Slot service unavailable.' }).waitFor();
    assert.equal(await page.locator('.appointment-booking-form').count(), 0, 'failed refresh must not leave old slots bookable');
    slotServiceUnavailable = false;

    await page.getByRole('button', { name: 'Reschedule', exact: true }).click();
    await page.waitForFunction(() => {
      const input = document.querySelector('.appointment-search input');
      const heading = document.querySelector('#appointment-search-title');
      const headerBottom = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
      return document.activeElement === input && heading?.textContent === 'Find a replacement time' &&
        heading.getBoundingClientRect().top >= headerBottom && input.getBoundingClientRect().bottom <= innerHeight;
    });
    await page.getByLabel('From (your local time)').fill('2030-01-07T09:00');
    await page.getByLabel('Through (your local time)').fill('2030-01-07T12:00');
    await page.getByRole('button', { name: 'Find available times', exact: true }).click();
    await page.getByText('Original Advisor for this appointment:', { exact: false }).waitFor();
    await page.getByLabel('Available times').selectOption('2030-01-07T07:30:00.000Z');
    await page.getByRole('button', { name: 'Confirm reschedule', exact: true }).click();
    await page.getByText('Rescheduled', { exact: true }).waitFor();
    const replacementCard = page.locator('.student-appointment-card').filter({ hasText: 'Test Advisor' });
    await replacementCard.getByText('Booked', { exact: true }).waitFor();
    await replacementCard.getByRole('button', { name: 'Cancel appointment', exact: true }).click();
    await replacementCard.getByText('Cancelled', { exact: true }).waitFor();
    assert.equal(appointments.find(appointment => appointment.id === 'replacement-fixture')?.status, 'Cancelled');
    assert.deepEqual(errors, []);
    console.log('PASS: appointment DST labels, stale-search clearing, reschedule scrolling/focus, original-Advisor rescheduling UI and cancellation. Mock APIs only.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
