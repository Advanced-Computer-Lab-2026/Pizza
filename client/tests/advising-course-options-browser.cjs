// Karim's mandatory-first regression, using intercepted APIs only.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const studentId = '111111111111111111111111';
const math = { _id: '222222222222222222222222', courseCode: 'MATH103', title: 'Maths', credits: 8, offeringSeason: 'Winter' };
const spring = { _id: '333333333333333333333333', courseCode: 'CSEN202', title: 'Introduction to Computer Programming', credits: 6, offeringSeason: 'Spring' };
const circuits = { _id: '444444444444444444444444', courseCode: 'ELCT301', title: 'Electric Circuits I', credits: 6, offeringSeason: 'Winter' };
const mathOffering = { _id: '555555555555555555555555', course: math, slots: [] };
const circuitsOffering = { _id: '666666666666666666666666', course: circuits, slots: [] };
const student = { id: studentId, _id: studentId, studentId: '64-10004', fullName: 'Karim Hassan', email: 'karim.advising@student.guc.edu.eg', studentType: 'Advising', major: 'CS', currentSemester: 5, academicStanding: 'Probation', advisingReasons: ['Probation', 'MultipleFailures'], assignedAdvisor: null, pendingRequests: [], workflowStatus: 'Not Started' };
const term = { _id: 'term', year: 2026, season: 'Winter', termCode: 'W2026', advisingDeadline: '2099-12-31' };

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    let approvedRemoval = false; let schedule = null; const writes = []; const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const endpoint = new URL(request.url()).pathname.replace('/api', ''); let data = {};
      if (endpoint === '/me') data = { profile: { id: 'advisor', role: 'Advisor', fullName: 'Dr. Hassan Ali', email: 'hassan.ali@guc.edu.eg' } };
      else if (endpoint === '/advising-students/filters') data = { advisors: [], majors: ['CS'], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] };
      else if (endpoint === '/advising-students') data = { students: [student], term };
      else if (endpoint === `/advising-students/${studentId}`) data = { student, term };
      else if (endpoint.endsWith('/advising-summary')) data = { allowed: 23, approvedHours: 0, probation: true, reasons: ['Probation'], workflowStatus: 'Not Started', bachelorEligible: false,
        mandatory: (approvedRemoval ? [math] : [math, spring]).map(c => c._id), mandatoryCourses: (approvedRemoval ? [math] : [math, spring]).map(c => ({ ...c, removalCases: ['FirstMakeup'] })) };
      else if (endpoint.endsWith('/draft-options')) data = { offerings: [mathOffering, circuitsOffering] };
      else if (endpoint.endsWith('/draft')) {
        if (request.method() === 'PUT') {
          const body = request.postDataJSON(); writes.push(body);
          if (!approvedRemoval && body.courses.some(c => c.course === circuits._id)) return route.fulfill({ status: 409, json: { message: 'Select all mandatory courses first, or obtain an approved removal.' } });
          schedule = { status: 'Draft', version: 1, courses: body.courses };
        }
        data = { student, term, schedule, preferences: { items: [] } };
      }
      await route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://localhost:5174');
    const open = async () => {
      await page.getByRole('button', { name: 'Advising students', exact: true }).first().click();
      await page.getByRole('button', { name: 'Open advising details for Karim Hassan (64-10004)' }).click();
      await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
      await page.getByRole('heading', { name: 'Draft courses', exact: true }).waitFor();
    };
    await open();
    await page.getByText('Eligible non-mandatory courses', { exact: true }).click();
    await page.getByText('ELCT301 · Electric Circuits I · 6 credit hours', { exact: false }).waitFor();
    await page.getByRole('button', { name: '+ Add course', exact: true }).click();
    const blank = page.locator('.draft-course-row').first();
    const elective = blank.getByLabel('Course / Offering').locator(`option[value="${circuitsOffering._id}"]`);
    assert.equal(await elective.count(), 1);
    assert(await elective.evaluate(option => option.disabled));
    await page.locator('.mandatory-course-blockers li').filter({ hasText: 'CSEN202:' }).filter({ hasText: 'Offered in Spring, while the current term is Winter' }).waitFor();
    await page.getByRole('button', { name: 'Select mandatory course', exact: true }).click();
    await blank.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: '+ Add course', exact: true }).click();
    assert(await page.locator('.draft-course-row').last().getByLabel('Course / Offering').locator(`option[value="${circuitsOffering._id}"]`).evaluate(option => option.disabled));
    const output = path.resolve('../.cache/karim-course-options'); fs.mkdirSync(output, { recursive: true });
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'mandatory-blocker.png'), fullPage: true, animations: 'disabled' });
    assert.equal(writes.length, 0);
    // Simulate the response after a Coordinator approves the removal; no real request is sent.
    approvedRemoval = true; await page.reload(); await open();
    await page.getByRole('button', { name: 'Select mandatory course', exact: true }).click();
    await page.getByRole('button', { name: '+ Add course', exact: true }).click();
    const choose = page.locator('.draft-course-row').last().getByLabel('Course / Offering');
    assert.equal(await choose.locator(`option[value="${circuitsOffering._id}"]`).evaluate(option => option.disabled), false);
    await choose.selectOption(circuitsOffering._id);
    await page.getByRole('button', { name: 'Create draft', exact: true }).click();
    await page.getByText('Advising draft saved successfully.', { exact: true }).waitFor();
    assert.deepEqual(writes[0].courses.map(c => c.course), [math._id, circuits._id]); assert.deepEqual(errors, []);
    console.log('PASS: ELCT301 stays visible while mandatory courses block adding; Spring-course blocker is explained; selecting MATH103 alone does not bypass CSEN202; approval plus mandatory selection enables ELCT301 and allows saving. No live records changed.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
