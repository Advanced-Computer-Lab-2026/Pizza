// Mocked requests keep this navigation regression test independent of the database.
// NODE_PATH should point to the bundled runtime's node_modules.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const term = { _id: 'term-a', year: 2026, season: 'Winter', termCode: 'W2026' };
const slots = [
  { slotId: 'lecture-a', type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:00', endTime: '10:00', room: 'A1', maxCapacity: 30 },
  { slotId: 'lecture-b', type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '08:00', endTime: '10:00', room: 'B1', maxCapacity: 30 }
];
const offerings = ['a', 'b'].map(id => ({ _id: `offering-${id}`, isPublished: true,
  course: { _id: `course-${id}`, courseCode: `CS-${id}`, title: `Course ${id}` }, slots }));
const selectedCourse = { course: 'course-a', offering: 'offering-a', lectureSlotId: 'lecture-a', tutorialSlotId: '', labSlotId: '' };
const template = { _id: 'template-a', term: term._id, major: 'CS', semester: 3, groupNumber: 1, status: 'Published', courses: [selectedCourse] };

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const writes = []; const errors = [];
    const output = path.resolve('../.cache/schedule-template-wizard');
    fs.mkdirSync(output, { recursive: true });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data = {};
      if (endpoint === '/me') data = { profile: { id: 'coordinator', fullName: 'Coordinator', role: 'Coordinator', email: 'coordinator@guc.edu.eg' } };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/schedule-templates/terms') data = { terms: [term] };
      else if (endpoint === '/schedule-templates/published-offerings') data = { offerings };
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (request.method() === 'POST' || request.method() === 'PATCH') {
        writes.push({ endpoint, method: request.method(), body: request.postDataJSON() });
        data = { message: 'Template saved.', template: { ...template, _id: request.method() === 'POST' ? 'template-new' : template._id, ...request.postDataJSON() } };
      } else if (endpoint === '/schedule-templates') data = { templates: [template] };
      await route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5175');
    await page.getByRole('button', { name: 'Standard schedules', exact: true }).click({ timeout: 10000 }).catch(async error => {
      console.error('Page errors:', errors, 'Page text:', await page.locator('body').innerText());
      throw error;
    });
    await page.waitForURL(url => url.searchParams.get('page') === 'standardSchedules');
    await page.reload();
    await page.getByRole('heading', { name: 'Standard Schedule Management', exact: true }).waitFor();
    await page.getByLabel('Academic year and term').selectOption(term._id, { timeout: 10000 }).catch(async error => {
      console.error('Page errors:', errors, 'Page text:', await page.locator('body').innerText());
      throw error;
    });
    const next = () => page.getByRole('button', { name: 'Next', exact: true });
    const back = () => page.getByRole('button', { name: 'Back', exact: true });
    const heading = name => page.getByRole('heading', { name }).waitFor();
    await heading('Step 1 of 3: Schedule details');
    await page.getByRole('combobox', { name: /^Schedule template/ }).waitFor();
    assert.equal(await page.getByLabel('Published course offering').count(), 0);
    await page.getByLabel('Major', { exact: true }).fill(' ');
    assert(await next().isDisabled());
    await page.getByLabel('Major', { exact: true }).fill('CS');
    await page.getByLabel('Semester', { exact: true }).fill('0');
    assert(await next().isDisabled());
    await page.getByLabel('Semester', { exact: true }).fill('3');
    await page.getByLabel('Study group number', { exact: true }).first().fill('2');
    await next().click(); await heading('Step 2 of 3: Courses and slots');
    assert.equal(await page.getByLabel('Major', { exact: true }).count(), 0);
    assert(await next().isDisabled());
    await page.getByLabel('Published course offering').selectOption('offering-a');
    assert(await next().isDisabled());
    await page.getByLabel('Lecture slot').selectOption('lecture-a');
    await page.getByRole('button', { name: 'Add course', exact: true }).click();
    await page.getByLabel('Published course offering').nth(1).selectOption('offering-a');
    await page.getByLabel('Lecture slot').nth(1).selectOption('lecture-a');
    assert(await next().isDisabled());
    await page.getByLabel('Published course offering').nth(1).selectOption('offering-b');
    await page.getByLabel('Lecture slot').nth(1).selectOption('lecture-a');
    assert(await next().isDisabled()); // Overlapping courses must not reach review.
    await page.getByLabel('Lecture slot').nth(1).selectOption('lecture-b');
    assert(await next().isEnabled());
    await page.getByRole('button', { name: 'Remove course', exact: true }).nth(1).click();
    await back().click();
    assert.equal(await page.getByLabel('Study group number', { exact: true }).first().inputValue(), '2');
    await next().click();
    assert.equal(await page.getByLabel('Lecture slot').inputValue(), 'lecture-a');
    await next().click(); await heading('Step 3 of 3: Review');
    assert.equal(writes.length, 0);
    await page.getByRole('region', { name: 'Review schedule template' }).getByText('Group 1 — Sunday', { exact: false }).waitFor();
    assert.equal(await page.locator('.template-stepper .completed').count(), 2);
    assert.equal(await page.locator('.template-stepper [aria-current="step"]').textContent(), '3Review');
    await page.screenshot({ path: path.join(output, 'desktop-review.png'), fullPage: true });
    await page.getByRole('button', { name: 'Create template', exact: true }).click();
    await page.locator('.alert.success').filter({ hasText: 'Template saved.' }).waitFor();
    assert.deepEqual(writes[0], { endpoint: '/schedule-templates', method: 'POST', body: { term: term._id, major: 'CS', semester: 3, groupNumber: 2, courses: [selectedCourse] } });

    await back().click(); await back().click();
    await page.getByRole('combobox', { name: /^Schedule template/ }).selectOption(template._id);
    await heading('Step 1 of 3: Schedule details');
    await page.getByLabel('Status').selectOption('Draft');
    await next().click(); await next().click();
    await page.getByRole('region', { name: 'Review schedule template' }).getByText('Draft', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Update template', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('button.primary[type="submit"]')?.textContent.includes('Update template'));
    assert.deepEqual(writes[1], { endpoint: '/schedule-templates/template-a', method: 'PATCH', body: { term: term._id, major: 'CS', semester: 3, groupNumber: 1, courses: [selectedCourse], status: 'Draft' } });

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await page.locator('.template-stepper').boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width, `Stepper fits ${width}px viewport`);
      assert(await page.locator('.template-stepper li > span:last-child').evaluateAll(labels => labels.every(label => label.scrollWidth <= label.clientWidth)), 'Step labels fit without overlapping');
      assert(await back().isVisible());
      await page.screenshot({ path: path.join(output, `mobile-${width}-review.png`), fullPage: true });
    }
    await page.getByRole('button', { name: 'Cancel changes', exact: true }).click();
    await heading('Step 1 of 3: Schedule details');
    assert.equal(await page.getByLabel('Major', { exact: true }).inputValue(), 'CS');
    assert.deepEqual(errors, []);
    console.log('PASS: step validation, conflicts, preserved values, review, unchanged POST/PATCH payloads, reset, mobile layout');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
