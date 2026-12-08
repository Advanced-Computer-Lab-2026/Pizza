// Mocked portal workflow. All saved schedules and seat groups are local fixtures.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const studentId = '111111111111111111111111';
const term = { _id: 'term', year: 2099, season: 'Spring', termCode: 'S2099', advisingDeadline: '2099-12-31' };
const student = { id: studentId, _id: studentId, studentId: '64-12345', fullName: 'Test Student', studentType: 'Advising',
  email: 'test@student.guc.edu.eg', major: 'CS', currentSemester: 3, pendingRequests: [], workflowStatus: 'Draft' };
const course = { _id: 'course', courseCode: 'CSEN301', title: 'Data Structures', credits: 6, courseType: 'Core' };
const group = (slotId, type, groupNumber, day, startTime, endTime) => ({
  slotId, type, groupNumber, maxCapacity: 3, assignedCount: 0,
  meetings: [{ day, startTime, endTime, room: 'C7' }]
});
const offering = { _id: 'offering', course, slots: [
  group('L1', 'Lecture', 1, 'Monday', '08:00', '10:00'),
  group('L2', 'Lecture', 2, 'Wednesday', '10:00', '12:00'),
  group('L3', 'Lecture', 3, 'Thursday', '12:00', '14:00'),
  group('T1', 'Tutorial', 1, 'Sunday', '10:00', '12:00'),
  group('B1', 'Lab', 1, 'Tuesday', '12:00', '14:00')
] };
const rules = { allowed: 34, approvedHours: 0, reasons: [], workflowStatus: 'Draft', bachelorEligible: false,
  mandatory: [], mandatoryCourses: [] };
const entry = lectureSlotId => ({ course: course._id, offering: offering._id, lectureSlotId, tutorialSlotId: 'T1', labSlotId: 'B1' });
const options = [1, 2].map(rank => ({ rank, courses: [entry(`L${rank}`)], credits: 6,
  daysOff: ['Friday'], gapMinutes: 0, preferenceMatch: 80,
  rationale: `Reason for option ${rank}.`, tradeOffs: [] }));

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const writes = [];
    const errors = [];
    let schedule = { _id: 'draft', status: 'Draft', version: 4, courses: [] };
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      let data = {};
      if (path === '/api/me') data = { profile: { id: 'advisor', role: 'Advisor', fullName: 'Test Advisor', email: 'advisor@guc.edu.eg' } };
      else if (path === '/api/advising-students/filters') data = { advisors: [], majors: [], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] };
      else if (path === '/api/advising-students') data = { students: [student], term };
      else if (path === `/api/advising-students/${studentId}`) data = { student, term };
      else if (path.endsWith('/advising-summary')) data = rules;
      else if (path.endsWith('/draft-options')) data = { offerings: [offering] };
      else if (path.endsWith('/draft/ai/generate')) data = { runId: 'run', notice: '', options };
      else if (path.endsWith('/draft/ai/apply-edited')) {
        const body = request.postDataJSON();
        writes.push(body);
        schedule = { ...schedule, version: schedule.version + 1, courses: body.edits.courses };
        data = { version: schedule.version, message: `Edited AI draft saved as version ${schedule.version}.` };
      } else if (path.endsWith('/draft')) {
        if (request.method() !== 'GET') writes.push(request.postDataJSON());
        data = { student, term, schedule, preferences: { items: [] } };
      }
      await route.fulfill({ json: data });
    });

    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5179');
    await page.getByRole('button', { name: 'Advising students', exact: true }).first().click();
    await page.getByRole('button', { name: 'Open advising details for Test Student (64-12345)' }).click();
    await page.getByRole('button', { name: 'Edit draft schedule', exact: true }).click();
    const timetable = page.getByRole('region', { name: 'Weekly timetable', exact: true }).first();
    await timetable.getByRole('button', { name: 'Generate AI draft', exact: true }).click();
    await timetable.getByRole('button', { name: /^Option 1/ }).click();
    const editor = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Draft courses' }) });
    await editor.getByLabel('Course / Offering').waitFor();
    assert.equal(await editor.getByLabel('Course / Offering').inputValue(), offering._id);
    await timetable.getByRole('article', { name: /CSEN301.*Lecture, 08:00 to 10:00/ }).waitFor();
    await timetable.getByRole('button', { name: /^Option 2/ }).click();
    await timetable.getByRole('article', { name: /CSEN301.*Lecture, 10:00 to 12:00/ }).waitFor();
    assert.equal(await timetable.getByRole('article', { name: /CSEN301.*Lecture, 08:00 to 10:00/ }).count(), 0);
    assert.equal(await editor.getByLabel('Lecture group').inputValue(), 'L2');
    assert.equal(await editor.getByLabel('Tutorial group').inputValue(), 'T1');
    assert.equal(await editor.getByLabel('Lab group').inputValue(), 'B1');
    assert.deepEqual(writes, []);

    await editor.getByLabel('Lecture group').selectOption('L3');
    await timetable.getByRole('article', { name: /CSEN301.*Lecture, 12:00 to 14:00/ }).waitFor();
    assert.deepEqual(writes, []);
    await editor.getByRole('button', { name: 'Save edited draft', exact: true }).click();
    await page.getByText('Edited AI draft saved as version 5.', { exact: true }).waitFor();
    assert.deepEqual(writes, [{ runId: 'run', rank: 2, edits: { courses: [entry('L3')], bachelorSeason: null } }]);
    assert.equal(await editor.getByLabel('Lecture group').inputValue(), 'L3');
    await timetable.getByRole('article', { name: /CSEN301.*Lecture, 12:00 to 14:00/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log('AI choices preview and update in the manual timetable, and edited groups are saved only on submit.');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
