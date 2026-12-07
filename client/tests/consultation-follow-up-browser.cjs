// REQ153–155 UI workflow with persistent mock records across page reloads.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    const errors = [], items = [];
    let role = 'Advisor', normal = false, participantReads = 0, overviewReads = 0;
    const now = '2026-12-07T09:00:00.000Z';
    const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url());
      const path = url.pathname.replace('/api', '');
      if (path === '/me') return route.fulfill({ json: { profile: {
        id: role === 'Advisor' ? 'advisor-fixture' : 'student-fixture', role, fullName: 'Test User',
        email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
        ...(role === 'Student' ? { student: { studentType: normal ? 'Normal' : 'Advising' } } : {})
      } } });
      if (path === '/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0, nextCursor: null } });
      if (path === '/consultations') {
        participantReads++;
        return route.fulfill({ json: { page: 1, total: 1, totalPages: 1, consultations: [{
          id: 'consultation-fixture', purpose: 'Schedule Review', startAt: now, endAt: '2026-12-07T09:30:00.000Z',
          status: 'Completed', student: { name: 'Layla Ahmed', studentId: '64-10003' }, advisor: 'Dr. Sarah Smith',
          actionCount: items.length, completedActionCount: items.filter(item => ['Completed', 'Closed'].includes(item.status)).length
        }] } });
      }
      if (path === '/consultations/consultation-fixture/actions' && request.method() === 'GET') {
        participantReads++;
        return route.fulfill({ json: { appointmentId: 'consultation-fixture', canCreate: role === 'Advisor',
          actions: items.map(item => ({ ...item, canUpdate: item.ownerRole === role && item.status !== 'Closed',
            canClose: role === 'Advisor' && item.status === 'Completed' })) } });
      }
      if (path === '/consultations/consultation-fixture/actions' && request.method() === 'POST') {
        assert.equal(role, 'Advisor');
        const values = request.postDataJSON();
        assert.deepEqual(Object.keys(values).sort(), ['description', 'dueDate', 'ownerRole', 'title']);
        const item = { ...values, id: `action-${items.length + 1}`, status: 'Pending', progressNote: '', version: 1, overdue: false,
          history: [{ actorRole: 'Advisor', event: 'Created', status: 'Pending', note: '', at: now }] };
        items.push(item);
        return route.fulfill({ status: 201, json: { action: item } });
      }
      if (path.startsWith('/consultations/consultation-fixture/actions/') && request.method() === 'PATCH') {
        const item = items.find(item => path.endsWith(`/${item.id}`));
        const values = request.postDataJSON();
        assert.equal(values.expectedVersion, item.version);
        if (values.status === 'Closed') { assert.equal(role, 'Advisor'); assert.equal(item.status, 'Completed'); }
        else assert.equal(role, item.ownerRole);
        item.status = values.status; item.version++;
        if (values.status !== 'Closed') item.progressNote = values.progressNote;
        item.history.push({ actorRole: role, event: values.status === 'Closed' ? 'Closed' : 'Updated',
          status: values.status, note: values.progressNote, at: now });
        return route.fulfill({ json: { action: item } });
      }
      if (path === '/consultations/overview') {
        assert.ok(['Coordinator', 'Administrator'].includes(role)); overviewReads++;
        const totals = { bookings: 5, statuses: { Booked: 1, Completed: 1, Cancelled: 1, Rescheduled: 1, NoShow: 1 },
          occupiedMinutes: 90, availableMinutes: 150, utilizationPercent: 60, attendancePercent: 50,
          followUps: { total: 2, statuses: { Pending: 0, InProgress: 0, Completed: 0, Closed: 2 }, overdue: 0,
            completionPercent: 100, closurePercent: 100 } };
        return route.fulfill({ json: { range: { fromDate: url.searchParams.get('fromDate'), toDate: url.searchParams.get('toDate') },
          totals, byAdvisor: [{ ...totals, advisor: { id: 'advisor-fixture', name: 'Dr. Sarah Smith' } }],
          advisors: [{ id: 'advisor-fixture', name: 'Dr. Sarah Smith' }],
          definitions: { utilization: 'Occupied minutes divided by configured availability, excluding blocked periods.', followUps: 'Items for consultations in this range.' }
        } });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(`${base}/?page=consultationFollowUps`);
    await page.getByRole('heading', { name: 'Consultation follow-up', exact: true }).waitFor();
    await page.getByLabel('Action title').fill('Confirm lab slots');
    await page.getByLabel('Due date', { exact: true }).fill('2026-12-09');
    await page.getByLabel('Details (optional)').fill('Agree on preferred groups.');
    await page.getByRole('button', { name: 'Create action item', exact: true }).click();
    await page.getByRole('heading', { name: 'Confirm lab slots', exact: true }).waitFor();
    await page.getByLabel('Action title').fill('Review alternatives');
    await page.getByLabel('Owner', { exact: true }).selectOption('Advisor');
    await page.getByLabel('Due date', { exact: true }).fill('2026-12-10');
    await page.getByRole('button', { name: 'Create action item', exact: true }).click();
    await page.getByRole('heading', { name: 'Review alternatives', exact: true }).waitFor();
    const card = title => page.locator('.consultation-action-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    assert.equal(await card('Confirm lab slots').getByRole('button', { name: 'Save progress' }).count(), 0);
    await page.getByLabel('Status for Review alternatives', { exact: true }).selectOption('Completed');
    await page.getByLabel('Progress note for Review alternatives', { exact: true }).fill('Reviewed the available labs.');
    await card('Review alternatives').getByRole('button', { name: 'Save progress' }).click();
    await card('Review alternatives').getByRole('button', { name: 'Close completed item' }).click();
    await card('Review alternatives').getByText('Closed by Advisor', { exact: true }).waitFor();

    role = 'Student';
    await page.reload();
    await page.getByLabel('Status for Confirm lab slots', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Create action item' }).count(), 0);
    assert.equal(await card('Review alternatives').getByRole('button', { name: 'Save progress' }).count(), 0);
    await page.getByLabel('Status for Confirm lab slots', { exact: true }).selectOption('InProgress');
    await page.getByLabel('Progress note for Confirm lab slots', { exact: true }).fill('Contacted the lab coordinator.');
    await card('Confirm lab slots').getByRole('button', { name: 'Save progress' }).click();
    await card('Confirm lab slots').locator('.consultation-action-status').filter({ hasText: 'In progress' }).waitFor();
    await page.reload();
    await page.getByLabel('Progress note for Confirm lab slots', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Progress note for Confirm lab slots', { exact: true }).inputValue(), 'Contacted the lab coordinator.');
    await page.getByLabel('Status for Confirm lab slots', { exact: true }).selectOption('Completed');
    await page.getByLabel('Progress note for Confirm lab slots', { exact: true }).fill('Lab preferences confirmed.');
    await card('Confirm lab slots').getByRole('button', { name: 'Save progress' }).click();
    await card('Confirm lab slots').locator('.consultation-action-status').filter({ hasText: /^Completed$/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Close completed item' }).count(), 0);

    role = 'Advisor'; await page.reload();
    await card('Confirm lab slots').getByRole('button', { name: 'Close completed item' }).click();
    await card('Confirm lab slots').getByText('Closed by Advisor', { exact: true }).waitFor();
    await card('Confirm lab slots').locator('summary').click();
    await card('Confirm lab slots').getByText('Contacted the lab coordinator.', { exact: true }).waitFor();
    await page.mouse.move(1400, 10);
    await page.screenshot({ path: '/private/tmp/pizza-consultation-follow-up-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(380, 10);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.locator('.consultation-action-panel').screenshot({ path: '/private/tmp/pizza-consultation-follow-up-mobile.png' });

    for (const staffRole of ['Coordinator', 'Administrator']) {
      role = staffRole;
      await page.goto(`${base}/?page=consultationOverview`);
      await page.getByRole('heading', { name: 'Consultation overview', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'Appointment outcomes', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Consultation follow-up', exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Create action item' }).count(), 0);
      assert.equal(await page.getByText('Contacted the lab coordinator.', { exact: true }).count(), 0);
      await page.getByLabel('From date', { exact: true }).fill('2026-12-01');
      await page.getByLabel('Through date', { exact: true }).fill('2026-12-07');
      await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
      await page.getByText('Consultations starting 2026-12-01 through 2026-12-07, inclusive', { exact: false }).waitFor();
    }
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.mouse.move(1400, 10);
    await page.screenshot({ path: '/private/tmp/pizza-consultation-overview.png', fullPage: true });
    const before = participantReads;
    role = 'Student'; normal = true;
    await page.goto(`${base}/?page=consultationFollowUps`);
    await page.getByRole('button', { name: 'Swaps', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Consultation follow-up', exact: true }).count(), 0);
    assert.equal(participantReads, before);
    assert.ok(overviewReads >= 4);
    assert.deepEqual(errors, []);
    console.log('PASS: Advisor creation and closure, Student progress and reload persistence, retained history, staff metrics, role navigation and mobile layout. Mock APIs only.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
