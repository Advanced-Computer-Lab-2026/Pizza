// Built-client workflow check with API fixtures; no MongoDB or LLM is used.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const term = { _id: '111111111111111111111111', termCode: 'W2026', season: 'Winter', year: 2026 };
const midtermId = '222222222222222222222222', finalId = '333333333333333333333333';
const allCourses = Array.from({ length: 7 }, (_, index) => ({
  id: (index + 10).toString(16).padStart(24, '0'), courseCode: `CSEN${100 + index}`, title: `Published course ${index + 1}`
}));
const period = (id, type) => ({ _id: id, term, type, __v: 0, excludedCourses: [], startDate: '2027-01-10', endDate: '2027-01-21',
  allowedDays: ['Sunday', 'Monday'], defaultDuration: type === 'Final' ? 180 : 120,
  timeSlots: [{ startTime: '09:00', endTime: type === 'Final' ? '12:00' : '11:00' }] });

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-course-exemptions');
    fs.mkdirSync(output, { recursive: true });
    const records = new Map([[midtermId, period(midtermId, 'Midterm')], [finalId, period(finalId, 'Final')]]);
    let eligibleCourses = [...allCourses], failNextSave = false;
    const writes = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    function view(record) {
      const excluded = new Set(record.excludedCourses);
      const courses = eligibleCourses.map(course => ({ ...course, exempt: excluded.has(course.id) }));
      const requiredCourseIds = courses.filter(course => !course.exempt).map(course => course.id);
      return { period: record, courses, excludedCourseIds: [...record.excludedCourses], requiredCourseIds,
        unavailableExclusions: allCourses.filter(course => excluded.has(course.id) && !eligibleCourses.some(item => item.id === course.id)),
        totals: { eligible: courses.length, exempt: courses.length - requiredCourseIds.length, required: requiredCourseIds.length } };
    }
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.replace('/api', '');
      const match = endpoint.match(/^\/exam-periods\/([^/]+)\/(courses|exclusions)$/);
      let status = 200, data = {};
      if (endpoint === '/me') data = { profile: { id: 'admin', fullName: 'Test Administrator', email: 'staff@guc.edu.eg', role: 'Administrator' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/academic-terms') data = { terms: [term] };
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/courses') data = { courses: [] };
      else if (endpoint === '/exam-periods') data = { periods: [...records.values()] };
      else if (match) {
        const record = records.get(match[1]);
        if (!record) { status = 404; data = { message: 'Examination period not found.' }; }
        else if (request.method() === 'GET') data = view(record);
        else {
          const body = request.postDataJSON();
          writes.push(body);
          if (failNextSave) {
            failNextSave = false; record.__v++;
            status = 409; data = { message: 'This examination period changed. Reload its courses before saving exemptions.' };
          } else if (body.expectedVersion !== record.__v) {
            status = 409; data = { message: 'Reload its courses before saving exemptions.' };
          } else if (body.excludedCourses.some(id => !eligibleCourses.some(course => course.id === id))) {
            status = 400; data = { message: 'Only published offerings in this term may be exempt.' };
          } else {
            record.excludedCourses = [...body.excludedCourses]; record.__v++;
            data = { ...view(record), message: 'Course exemptions saved.' };
          }
        }
      }
      await route.fulfill({ status, json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPeriods');
    const openMidterm = () => page.getByRole('button', { name: 'Course exemptions for W2026 Midterm', exact: true }).click();
    await openMidterm();
    const screen = page.getByRole('region', { name: 'Examination course exemptions' });
    const search = screen.getByRole('searchbox', { name: 'Search courses', exact: true });
    const requirement = screen.getByRole('combobox', { name: 'Examination requirement', exact: true });
    const save = screen.getByRole('button', { name: 'Save exemptions', exact: true });
    const checkbox = code => screen.getByRole('checkbox', { name: `Exempt ${code}`, exact: true });
    await checkbox('CSEN100').waitFor();
    assert(await save.isDisabled());
    assert.equal(await screen.getByRole('listitem').count(), 5);
    await checkbox('CSEN100').check();
    await search.fill('CSEN106');
    await checkbox('CSEN106').check();
    await search.fill('');
    await screen.getByRole('button', { name: 'Next', exact: true }).click();
    assert(await checkbox('CSEN106').isChecked());
    await requirement.selectOption('exempt');
    assert.equal(await screen.getByRole('listitem').count(), 2);
    assert(await checkbox('CSEN100').isChecked());
    await screen.getByRole('button', { name: 'Back to periods', exact: true }).click();
    const unsaved = page.getByRole('dialog', { name: 'Unsaved course exemptions', exact: true });
    await unsaved.getByRole('button', { name: 'Keep editing', exact: true }).click();
    assert.equal(writes.length, 0);
    failNextSave = true;
    await save.click();
    await screen.getByRole('alert').filter({ hasText: 'Reload its courses' }).waitFor();
    assert(await checkbox('CSEN100').isChecked());
    assert(await checkbox('CSEN106').isChecked());
    await screen.getByRole('button', { name: 'Reload courses', exact: true }).click();
    await page.getByRole('dialog', { name: 'Reload course exemptions', exact: true }).getByRole('button', { name: 'Reload courses', exact: true }).click();
    await screen.getByText('No matching courses', { exact: true }).waitFor();
    await requirement.selectOption('all');
    assert.equal(await checkbox('CSEN100').isChecked(), false);
    await checkbox('CSEN100').check();
    await search.fill('CSEN106');
    await checkbox('CSEN106').check();
    await save.click();
    await screen.getByText('Course exemptions saved.', { exact: true }).waitFor();
    assert.equal(writes[1].expectedVersion, 1);
    assert.deepEqual(new Set(writes[1].excludedCourses), new Set([allCourses[0].id, allCourses[6].id]));
    await search.fill('');
    await page.screenshot({ path: path.join(output, 'desktop.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await screen.getByRole('button', { name: 'Back to periods', exact: true }).click();
    await page.getByRole('button', { name: 'Course exemptions for W2026 Final', exact: true }).click();
    await checkbox('CSEN100').waitFor();
    assert.equal(await checkbox('CSEN100').isChecked(), false, 'Final and Midterm exemptions remain independent');
    await screen.getByRole('button', { name: 'Back to periods', exact: true }).click();
    await page.reload();
    await openMidterm();
    await checkbox('CSEN100').waitFor();
    assert(await checkbox('CSEN100').isChecked());
    await checkbox('CSEN100').uncheck();
    await save.click();
    await screen.getByText('Course exemptions saved.', { exact: true }).waitFor();
    assert.deepEqual(records.get(midtermId).excludedCourses, [allCourses[6].id]);
    eligibleCourses = allCourses.slice(0, 6); // A previously exempt course is unpublished.
    await screen.getByRole('button', { name: 'Reload courses', exact: true }).click();
    await screen.getByRole('button', { name: 'Remove unavailable exemption CSEN106', exact: true }).waitFor();
    assert(await save.isDisabled());
    await screen.getByRole('button', { name: 'Remove unavailable exemption CSEN106', exact: true }).click();
    await save.click();
    await screen.getByText('Course exemptions saved.', { exact: true }).waitFor();
    assert.deepEqual(records.get(midtermId).excludedCourses, []);
    assert.deepEqual(errors, []);
    console.log('Course exemptions UI passed: search, pagination, unsaved changes, stale saves, reload, persistence, restoration, period scope, unavailable courses and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
