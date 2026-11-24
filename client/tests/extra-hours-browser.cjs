// Browser regression with intercepted APIs; no real student or payment data is changed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const studentId = '111111111111111111111111';
const courses = [
  { course: '222222222222222222222222', courseCode: 'CSEN501', title: 'Software Engineering', credits: 4, courseCategory: 'New', pricePerHour: 800, core: true },
  { course: '333333333333333333333333', courseCode: 'MATH301', title: 'Mathematics III', credits: 4, courseCategory: 'Repeated', pricePerHour: 1000, core: true }
];
const student = { _id: studentId, id: studentId, studentId: '64-10007', fullName: 'Hana Mostafa', email: 'hana.advising@student.guc.edu.eg', studentType: 'Advising', major: 'CS', currentSemester: 5,
  academicStanding: 'Good Academic Standing', advisingReasons: ['Transfer'], pendingRequests: [], workflowStatus: 'Draft' };
const term = { termCode: 'W2026', season: 'Winter', advisingDeadline: '2099-12-31' };
async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    let pending = false, probation = false, failOptions = false, stalePrice = false, bachelorSeason = null;
    const writes = [], previews = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data = {};
      if (endpoint === '/me') data = { profile: { id: 'advisor', role: 'Advisor', fullName: 'Dr. Hassan Ali', email: 'hassan.ali@guc.edu.eg' } };
      else if (endpoint === '/advising-students/filters') data = { advisors: [], majors: [], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] };
      else if (endpoint === '/advising-students') data = { students: [student], term };
      else if (endpoint === `/advising-students/${studentId}`) data = { student, term };
      else if (endpoint.endsWith('/advising-summary')) data = { allowed: 30, approvedHours: 0, probation: false, reasons: [], workflowStatus: 'Draft', bachelorEligible: Boolean(bachelorSeason), mandatory: [], mandatoryCourses: [] };
      else if (endpoint.endsWith('/draft-options')) data = { offerings: [] };
      else if (endpoint.endsWith('/draft')) data = { student, term, schedule: { _id: 'schedule', status: 'Draft', version: 1, courses: [], bachelorSeason }, preferences: { items: [] } };
      else if (endpoint.endsWith('/extra-hours/options')) {
        if (failOptions) return route.fulfill({ status: 409, json: { message: 'Eligibility is temporarily unavailable.' } });
        data = { term, allowedHours: 30, standardHours: 30, committedHours: 0, maximumTotalHours: 33, availableHours: 3,
          bachelorEligible: Boolean(bachelorSeason), bachelorSeason, bachelorAvailableHours: bachelorSeason ? 33 : 0,
          plannedCourses: bachelorSeason ? [] : [{ course: 'base', credits: 25 }], courses,
          graduation: { withinOneYear: false, explanation: 'No accepted graduation plan establishes completion within one year. The three-hour increase limit applies.' },
          blockedReason: probation ? 'Probation students cannot receive extra hours.' : pending ? 'Resolve the existing pending extra-hours request before submitting another.' : null };
      } else if (endpoint.endsWith('/extra-hours/preview')) {
        const body = request.postDataJSON();
        previews.push(body);
        const items = body.items.map(item => ({ ...courses.find(course => course.course === item.course), ...item, subtotal: item.hours * courses.find(course => course.course === item.course).pricePerHour }));
        data = { items, totalHours: items.reduce((n, item) => n + item.hours, 0), additionalHours: body.bachelorCompanions ? 0 : 3, totalCost: items.reduce((n, item) => n + item.subtotal, 0), eligibility: { projectedTotalHours: body.bachelorCompanions ? 8 : 33, maximumTotalHours: 33 } };
      } else if (endpoint.endsWith('/extra-hours')) {
        if (stalePrice) return route.fulfill({ status: 409, json: { message: 'The itemized cost changed. Review the request again before submitting.' } });
        writes.push(request.postDataJSON()); pending = true;
        data = { totalHours: 8, additionalHours: 3, totalCost: 7200, message: 'Extra-hours request submitted.' };
      }
      await route.fulfill({ json: data });
    });
    const open = async () => {
      await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5174');
      await page.getByRole('button', { name: 'Advising students', exact: true }).first().click();
      await page.mouse.move(300, 20);
      await page.getByRole('button', { name: 'Open advising details for Hana Mostafa (64-10007)' }).click();
      await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
      await page.getByText('Request extra hours', { exact: true }).click();
    };
    const form = page.locator('.extra-hours-request');
    await open();
    const review = form.getByRole('button', { name: 'Review request', exact: true });
    await review.waitFor(); assert(await review.isDisabled());
    await form.getByRole('checkbox', { name: /CSEN501/ }).check();
    assert.equal(await form.getByLabel('Requested hours for CSEN501').getAttribute('readonly'), '');
    await form.getByText('These courses fit within the current allowance. Add them through the draft schedule.').waitFor();
    assert(await review.isDisabled());
    await form.getByRole('checkbox', { name: /MATH301/ }).check();
    const output = path.resolve(__dirname, '../../.cache/req83'); fs.mkdirSync(output, { recursive: true });
    await page.getByLabel('Requested hours for MATH301').blur();
    await form.evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 100));
    await page.screenshot({ path: path.join(output, 'desktop-selection.png'), animations: 'disabled' });
    await review.click();
    await form.getByRole('heading', { name: 'Review your request' }).waitFor();
    assert.equal(writes.length, 0, 'Review must not submit a request.');
    await form.getByRole('cell', { name: 'EGP 7,200.00', exact: true }).waitFor();
    await form.getByRole('button', { name: 'Back to request' }).click();
    assert.equal(await form.getByLabel('Requested hours for CSEN501').inputValue(), '4');
    await review.click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(300, 20);
    await page.waitForFunction(() => document.querySelector('#workspace-navigation').getBoundingClientRect().width <= 65);
    await form.locator('.extra-hours-review').scrollIntoViewIfNeeded();
    await form.locator('.extra-hours-review').evaluate(node => window.scrollTo(0, window.scrollY + node.getBoundingClientRect().top - 90));
    await page.screenshot({ path: path.join(output, 'mobile-review.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Page must fit a mobile viewport.');
    stalePrice = true;
    await form.getByRole('button', { name: 'Submit extra-hours request', exact: true }).click();
    await form.getByText('The itemized cost changed. Review the request again before submitting.').waitFor();
    assert.equal(writes.length, 0);
    stalePrice = false;
    await form.getByRole('button', { name: 'Review request', exact: true }).click();
    await form.getByRole('button', { name: 'Submit extra-hours request', exact: true }).click();
    await form.getByText('Resolve the existing pending extra-hours request before submitting another.').waitFor();
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0], { items: [{ course: courses[0].course, hours: 4 }, { course: courses[1].course, hours: 4 }], bachelorCompanions: false, expectedTotalCost: 7200 });
    pending = false; probation = true;
    await open(); await form.getByText('Probation students cannot receive extra hours.').waitFor();
    assert.equal(await form.getByRole('button', { name: 'Review request', exact: true }).count(), 0);
    probation = false; failOptions = true;
    await open(); await form.getByText('Eligibility is temporarily unavailable.').waitFor();
    failOptions = false;
    await form.getByRole('button', { name: 'Retry eligibility' }).click();
    await form.getByRole('button', { name: 'Review request', exact: true }).waitFor();

    bachelorSeason = 'Spring';
    await open();
    const companionMode = form.getByRole('checkbox', { name: /Bachelor-project companion courses/ });
    await companionMode.waitFor();
    assert(await companionMode.isChecked(), 'A saved bachelor season should enable companion mode by default.');
    const search = form.getByLabel('Find an eligible course');
    await search.fill('CSEN501');
    await form.getByRole('checkbox', { name: /CSEN501/ }).check();
    await companionMode.uncheck();
    await companionMode.check();
    assert(await form.getByRole('checkbox', { name: /CSEN501/ }).isChecked());
    await search.fill('MATH301');
    await form.getByRole('checkbox', { name: /MATH301/ }).check();
    await form.getByRole('status').filter({ hasText: 'Selected courses 2' }).waitFor();
    await review.click();
    await form.getByRole('heading', { name: 'Review your request' }).waitFor();
    assert.deepEqual(previews.at(-1), { items: courses.map(course => ({ course: course.course, hours: 4 })), bachelorCompanions: true });
    assert.equal(writes.length, 1, 'The companion review must not submit another request.');
    assert.deepEqual(errors, []);
    console.log('PASS: desktop/mobile selection, mixed pricing, review/back, stale-price error, submission, pending/probation blockers, retry, and two companions in one request.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
