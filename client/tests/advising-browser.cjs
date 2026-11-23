// Browser smoke test against the Vite development server, using isolated API fixtures.
// Run with Playwright available on NODE_PATH: node tests/advising-browser.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const studentId = '111111111111111111111111';
const course = { _id: '222222222222222222222222', courseCode: 'CS101', title: 'Computer Science', credits: 4, courseType: 'Core' };
const offering = { _id: '333333333333333333333333', course, slots: [{ slotId: 'L1', type: 'Lecture', groupNumber: 1, maxCapacity: 30, assignedCount: 0, meetings: [{ day: 'Monday', startTime: '10:00', endTime: '12:00', room: 'C1' }] }] };
const student = { id: studentId, _id: studentId, studentId: '64-12345', fullName: 'Test Student', email: 'test@student.guc.edu.eg', major: 'CS', currentSemester: 5, studentType: 'Advising', advisingReasons: ['UnattendedCourses'], pendingRequests: [], workflowStatus: 'Not Started', assignedAdvisor: null };
const rules = { allowed: 30, approvedHours: 0, reasons: ['UnattendedCourses'], workflowStatus: 'Not Started', bachelorEligible: false, bachelorExplanation: 'Complete all English including RPW.', mandatory: [course._id], mandatoryCourses: [{ ...course, removalCases: ['FirstMakeup'] }] };
const project = { _id: '555555555555555555555555', course: { _id: '666666666666666666666666', courseCode: 'BPR', title: 'Bachelor Project', credits: 20 }, slots: [] };
const user = { id: 'student-user', fullName: student.fullName, email: student.email, role: 'Student', accountStatus: 'Active' };
const term = { _id: '444444444444444444444444', termCode: 'WIN2026', season: 'Winter' };
async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = []; const writes = []; let schedule = null; let role = 'Advisor'; let decision = null;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const url = new URL(request.url()); const path = url.pathname.replace('/api', ''); let data = {};
      if (path.endsWith('/decision')) { decision = request.postDataJSON(); data = { message: 'Decision saved.' }; }
      else if (path === '/me') data = { profile: { id: 'advisor', role, fullName: 'Dr Test Advisor', email: 'advisor@guc.edu.eg' } };
      else if (path === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (path === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (path === '/students') data = { students: [{ ...student, user }], term };
      else if (path === `/students/${studentId}`) data = { student, user };
      else if (path === '/advising-students/filters') data = { advisors: [], majors: ['CS'], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] };
      else if (path === '/advising-students') data = { students: [student], term };
      else if (path === `/advising-students/${studentId}`) data = { student, term };
      else if (path === `/schedules/students/${student.studentId}`) data = {
        student, term, schedule: { status: 'Processed', isFinal: true, issues: [], daysOff: [], events: [] }
      };
      else if (path.endsWith('/advising-summary')) data = { ...rules, workflowStatus: schedule ? 'Draft' : 'Not Started' };
      else if (path.endsWith('/draft-options')) data = { offerings: [offering, ...(rules.bachelorEligible ? [project] : [])] };
      else if (path.endsWith('/draft')) {
        if (request.method() === 'PUT') { const body = request.postDataJSON(); writes.push(body); schedule = { ...body, status: 'Draft', version: 1 }; }
        data = { student, term, schedule, preferences: { items: [] } };
      } else if (path === '/schedules/advising-requests') data = { requests: [{ _id: 'request', student, course, submittedBy: { fullName: 'Dr Test Advisor', email: 'advisor@guc.edu.eg' }, submittedAt: '2026-11-01T12:00:00Z', status: 'Pending', reason: 'First makeup available' }], advisors: [], hasMore: false };
      await route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://localhost:5173');
    const sidebar = page.getByRole('navigation', { name: 'Workspace pages' });
    await sidebar.getByRole('button', { name: 'Advising students', exact: true }).waitFor();
    assert.equal(await sidebar.getByRole('button', { name: 'Weekly schedules', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Advising students', exact: true }).first().click();
    await page.getByRole('button', { name: 'Open advising details for Test Student (64-12345)' }).click();
    const advisorProfile = page.getByRole('article', { name: 'Test Student' });
    await advisorProfile.getByRole('heading', { name: 'Test Student', level: 1 }).waitFor();
    await advisorProfile.getByRole('heading', { name: 'Academic details' }).waitFor();
    await advisorProfile.getByRole('heading', { name: 'Scheduling' }).waitFor();
    await advisorProfile.getByRole('button', { name: 'View weekly schedule', exact: true }).click();
    await page.getByRole('region', { name: 'Today’s schedule', exact: true }).waitFor();
    await page.getByRole('region', { name: 'Weekly timetable', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Back to student details' }).click();
    await advisorProfile.getByRole('heading', { name: 'Test Student', level: 1 }).waitFor();
    await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
    await page.getByRole('button', { name: 'Select mandatory course', exact: true }).click();
    await page.getByRole('button', { name: 'Create draft', exact: true }).click();
    await page.getByText('Advising draft saved successfully.').waitFor();
    assert.equal(writes.length, 1); assert.equal(writes[0].courses[0].course, course._id); assert.equal(writes[0].courses[0].lectureSlotId, undefined);
    fs.mkdirSync('tmp', { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: 'tmp/advising-draft-desktop.png', fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(300, 20);
    await page.waitForFunction(() => document.querySelector('.account-layout > aside').getBoundingClientRect().width <= 65);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: 'tmp/advising-draft-mobile.png', fullPage: true, animations: 'disabled' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 391), 'Mobile page should not overflow');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('button', { name: 'Advising requests', exact: true }).click();
    await page.getByRole('button', { name: 'Course removals', exact: true }).click();
    await page.getByRole('button', { name: 'Open request', exact: true }).click();
    await page.getByRole('heading', { name: 'Request details' }).waitFor();
    await page.getByRole('button', { name: 'Back to results' }).click();
    await page.getByLabel('Search', { exact: true }).fill('64-12345');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await page.getByRole('button', { name: 'Open request', exact: true }).waitFor();
    await page.screenshot({ path: 'tmp/advising-requests-desktop.png', fullPage: true, animations: 'disabled' });
    role = 'Coordinator';
    await page.reload();
    await page.getByRole('button', { name: 'Advising requests', exact: true }).click();
    await page.getByRole('button', { name: 'Course removals', exact: true }).click();
    await page.getByRole('button', { name: 'Open request', exact: true }).click();
    await page.getByLabel('Response note').fill('First makeup eligibility confirmed.');
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm action', exact: true }).click();
    await page.getByRole('button', { name: 'Open request', exact: true }).waitFor();
    assert.deepEqual(decision, { status: 'Approved', responseNote: 'First makeup eligibility confirmed.' });
    await page.getByRole('button', { name: 'Students', exact: true }).first().click();
    await page.getByRole('button', { name: 'Open details for Test Student (64-12345)' }).click();
    await page.getByRole('heading', { name: 'Academic eligibility' }).waitFor();
    rules.bachelorEligible = true;
    await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
    await page.getByText('Eligible non-mandatory courses', { exact: true }).click();
    await page.getByText('BPR · Bachelor Project · 20 credit hours', { exact: true }).waitFor();
    assert.equal(await page.getByText('Request mandatory-course removal', { exact: true }).count(), 0);
    await page.getByRole('button', { name: '+ Add course', exact: true }).click();
    await page.locator('.draft-course-row').last().getByRole('combobox').first().selectOption(project._id);
    await page.getByLabel(/^Bachelor project season/).selectOption('Spring');
    await page.getByRole('button', { name: 'Save draft changes', exact: true }).click();
    await page.getByText('Advising draft saved successfully.').waitFor();
    assert.equal(writes.at(-1).bachelorSeason, 'Spring');
    assert.ok(writes.at(-1).courses.some(c => c.course === project.course._id));
    role = 'Administrator';
    await page.reload();
    await page.getByRole('button', { name: 'Students', exact: true }).first().click();
    await page.getByRole('button', { name: 'Open details for Test Student (64-12345)' }).click();
    await page.getByRole('heading', { name: 'Academic eligibility' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Advising requests', exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS: student details, incomplete mandatory draft save, mobile overflow, request details, reversible navigation, filters and coordinator decision confirmation.');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
