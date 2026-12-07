// Run against the built client. API fixtures keep the UI check independent of
// MongoDB and Ollama.
// NODE_PATH must include the bundled runtime's node_modules for Playwright.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validateExamPeriod } = require('../../server/services/examPeriodConfiguration');

const term = { _id: '111111111111111111111111', termCode: 'W2026', year: 2026, season: 'Winter',
  termStart: '2026-09-01', termEnd: '2027-01-31', teachingStart: '2026-09-15', teachingEnd: '2026-12-31',
  advisingDeadline: '2026-10-01', swapDeadline: '2026-10-01' };

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-periods');
    fs.mkdirSync(output, { recursive: true });
    const errors = [], writes = [];
    let periods = [], role = 'Administrator', failNextSave = false, failNextDelete = false, examReads = 0;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data = {}, status = 200;
      if (endpoint === '/me') data = { profile: { id: 'admin', fullName: 'Test Administrator', email: 'staff@guc.edu.eg', role } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/academic-terms') data = { terms: [term] };
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/courses') data = { courses: [] };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint.startsWith('/exam-periods')) {
        if (request.method() === 'GET') { data = { periods }; examReads++; }
        else if (request.method() === 'DELETE') {
          const body = request.postDataJSON();
          const period = periods.find(item => endpoint === '/exam-periods/' + item._id);
          if (!period) { status = 404; data = { message: 'Examination period not found.' }; }
          else if (failNextDelete || body.expectedVersion !== period.__v) {
            failNextDelete = false;
            status = 409;
            data = { message: 'This period was changed by another administrator. Refresh the periods before deleting.' };
          } else {
            writes.push({ method: request.method(), endpoint, body });
            periods = periods.filter(item => item._id !== period._id);
            data = { message: 'Examination period deleted.' };
          }
        }
        else {
          const body = request.postDataJSON();
          const problems = validateExamPeriod(body);
          if (failNextSave) { failNextSave = false; status = 409; data = { message: 'This period was changed by another administrator. Refresh and reopen it.' }; }
          else if (problems.length) { status = 400; data = { message: 'Invalid configuration.', errors: problems }; }
          else {
            writes.push({ method: request.method(), endpoint, body });
            const period = { ...body, term, _id: '222222222222222222222222', __v: (body.expectedVersion ?? -1) + 1 };
            periods = [period];
            status = request.method() === 'POST' ? 201 : 200;
            data = { message: request.method() === 'POST' ? 'Examination period created.' : 'Examination period updated.', period };
          }
        }
      }
      await route.fulfill({ status, json: data });
    });
    const url = (process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPeriods';
    await page.goto(url);
    const screen = page.getByRole('region', { name: 'Examination period management' });
    await screen.getByRole('heading', { name: 'No examination periods found' }).waitFor();
    await screen.getByRole('button', { name: 'Create examination period', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Start date', { exact: true }).fill('2027-01-10');
    await dialog.getByLabel('End date', { exact: true }).fill('2027-01-21');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '120');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').isEditable(), false);
    assert.equal(await dialog.getByLabel('Slot 1 end').inputValue(), '11:00');
    assert.equal(await dialog.getByLabel('Slot 1 end').isEditable(), false);
    assert.equal(await dialog.getByRole('checkbox', { name: 'Friday', exact: true }).count(), 0);
    assert.equal(await dialog.getByRole('checkbox', { name: 'Saturday', exact: true }).count(), 1);
    await dialog.getByLabel('Examination type').selectOption('Final');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '180');
    assert.equal(await dialog.getByLabel('Slot 1 end').inputValue(), '12:00');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '15:00');
    await dialog.getByLabel('Examination type').selectOption('Midterm');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '120');
    assert.equal(await dialog.getByLabel('Slot 1 end').inputValue(), '11:00');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '14:00');
    await dialog.getByLabel('Examination type').selectOption('Final');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '180');
    const create = dialog.getByRole('button', { name: 'Create examination period', exact: true });
    await dialog.getByLabel('Slot 2 start').fill('10:30');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '13:30');
    assert(await create.isDisabled());
    await dialog.getByText('Daily time slots must not overlap.', { exact: true }).waitFor();
    await dialog.getByLabel('Slot 2 start').fill('12:00');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '15:00');
    await dialog.getByLabel('Slot 2 start').fill('23:00');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '');
    assert(await create.isDisabled());
    await dialog.getByText('Slot 2 would end after 23:59. Choose an earlier start time.', { exact: true }).waitFor();
    await dialog.getByLabel('Slot 2 start').fill('');
    assert.equal(await dialog.getByLabel('Slot 2 end').inputValue(), '');
    await dialog.getByLabel('Slot 2 start').fill('12:00');
    assert(await create.isEnabled());
    for (const [width, height] of [[1440, 900], [1366, 768], [1280, 720], [1024, 768], [983, 848], [1093, 614], [1024, 576], [390, 844], [360, 800]]) {
      await page.setViewportSize({ width, height });
      const geometry = await dialog.evaluate(node => ({
        height: node.clientHeight, contentHeight: node.scrollHeight,
        width: node.clientWidth, contentWidth: node.scrollWidth
      }));
      assert(geometry.contentHeight <= geometry.height + 1, `${width}x${height}: dialog needs vertical scrolling: ${JSON.stringify(geometry)}`);
      assert(geometry.contentWidth <= geometry.width + 1, `${width}x${height}: dialog needs horizontal scrolling`);
      const button = await create.boundingBox();
      assert(button.y >= 0 && button.y + button.height <= height, `${width}x${height}: save button is outside the viewport`);
      await page.screenshot({ path: path.join(output, `compact-${width}x${height}.png`), animations: 'disabled' });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: path.join(output, 'create-desktop.png'), animations: 'disabled' });
    await create.click();
    await screen.getByRole('heading', { name: 'W2026 · Final', exact: true }).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.defaultDuration, 180);
    assert.equal(writes[0].body.allowedDays.includes('Friday'), false);
    assert.equal(writes[0].body.term, term._id);
    await page.reload();
    await screen.getByRole('heading', { name: 'W2026 · Final', exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'list-desktop.png'), animations: 'disabled' });

    await screen.getByRole('button', { name: 'Edit W2026 Final' }).click();
    assert.equal(await dialog.getByLabel('Default duration (minutes)').isEditable(), false);
    await dialog.getByLabel('Examination type').selectOption('Midterm');
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '120');
    await dialog.getByRole('button', { name: 'Add daily slot' }).click();
    const save = dialog.getByRole('button', { name: 'Save examination period' });
    assert(await save.isDisabled());
    await dialog.getByLabel('Slot 3 start').fill('15:00');
    assert.equal(await dialog.getByLabel('Slot 3 end').inputValue(), '17:00');
    failNextSave = true;
    await save.click();
    await dialog.getByRole('alert').filter({ hasText: 'changed by another administrator' }).waitFor();
    assert.equal(await dialog.getByLabel('Default duration (minutes)').inputValue(), '120');
    assert.equal(writes.length, 1);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await screen.getByRole('button', { name: 'Refresh', exact: true }).click();
    await screen.getByRole('button', { name: 'Edit W2026 Final' }).click();
    await dialog.getByLabel('Examination type').selectOption('Midterm');
    await save.click();
    await screen.getByText('Daily slots · 120 minute exams', { exact: true }).waitFor();
    assert.equal(writes[1].method, 'PATCH');
    assert.equal(writes[1].body.expectedVersion, 0);
    assert.equal(writes[1].body.defaultDuration, 120);
    assert.equal(writes[1].body.type, 'Midterm');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'list-mobile.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screen.getByRole('button', { name: 'Edit W2026 Midterm' }).click();
    await dialog.getByLabel('Start date', { exact: true }).waitFor();
    await page.screenshot({ path: path.join(output, 'edit-mobile.png'), animations: 'disabled' });
    assert(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    const trash = screen.getByRole('button', { name: 'Delete W2026 Midterm', exact: true });
    const pencil = screen.getByRole('button', { name: 'Edit W2026 Midterm', exact: true });
    const trashBox = await trash.boundingBox(), pencilBox = await pencil.boundingBox();
    assert(trashBox.x >= pencilBox.x + pencilBox.width, 'trash appears beside the edit pencil');
    await trash.click();
    const confirmation = page.getByRole('dialog', { name: 'Delete examination period', exact: true });
    await confirmation.getByText(/W2026 Midterm examination period/).waitFor();
    await confirmation.getByRole('button', { name: 'Keep period', exact: true }).click();
    assert.equal(writes.length, 2, 'cancelling deletion never sends a write');
    await screen.getByRole('heading', { name: 'W2026 · Midterm', exact: true }).waitFor();

    failNextDelete = true;
    await trash.click();
    await confirmation.getByRole('button', { name: 'Delete period', exact: true }).click();
    await screen.getByRole('alert').filter({ hasText: 'Refresh the periods before deleting' }).waitFor();
    assert.equal(writes.length, 2, 'failed deletion keeps the card');
    await screen.getByRole('heading', { name: 'W2026 · Midterm', exact: true }).waitFor();

    await trash.click();
    await confirmation.getByRole('button', { name: 'Delete period', exact: true }).click();
    await screen.getByRole('heading', { name: 'No examination periods found', exact: true }).waitFor();
    assert.equal(writes[2].method, 'DELETE');
    assert.equal(writes[2].body.expectedVersion, 1);
    await page.reload();
    await screen.getByRole('heading', { name: 'No examination periods found', exact: true }).waitFor();

    await page.setViewportSize({ width: 1440, height: 1000 });
    role = 'Coordinator';
    const previousReads = examReads;
    await page.goto(url);
    await page.getByRole('heading', { name: 'Pending work', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Examination periods', exact: true }).count(), 0);
    assert.equal(examReads, previousReads);
    assert.deepEqual(errors, []);
    console.log('Examination period UI passed: create, validation, reload, edit, save conflict, delete confirmation/cancellation/failure/success, navigation authorization, desktop and mobile layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
