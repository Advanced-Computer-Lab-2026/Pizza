// API fixtures only: this test never contacts Ollama or an installed model.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const id = number => number.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const periods = [10, 11].map((number, index) => ({ id: id(number), term, type: index ? 'Final' : 'Midterm',
  startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: index ? 180 : 120, version: 0 }));
const mandatory = { zeroStudentClashes: true, completeCourseCoverage: true, publishedTermCoursesOnly: true,
  respectConfiguredDatesAndSlots: true, respectExemptions: true };

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-priorities');
    fs.mkdirSync(output, { recursive: true });
    const contexts = new Map(periods.map(period => [period.id, { periodVersion: 0, revision: 0, settings: null,
      isCurrent: false, courseCount: 2, mandatoryConstraints: mandatory }]));
    const calls = [], generations = new Map(periods.map(period => [period.id, 0])), errors = [];
    let unavailable = false, staleNext = false, hold = false, release;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      const priority = endpoint.match(/^\/exam-preparation\/([^/]+)\/priorities(\/interpret)?$/);
      let status = 200, data = {};
      if (endpoint === '/me') data = { profile: { id: 'coordinator', fullName: 'Test Coordinator', role: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') data = { periods };
      else if (priority) {
        const context = contexts.get(priority[1]);
        if (request.method() === 'GET') data = context;
        else {
          const body = request.postDataJSON(); calls.push({ endpoint, method: request.method(), body });
          if (hold) await new Promise(resolve => { release = resolve; });
          if (unavailable && request.method() === 'POST') {
            status = 503; data = { message: 'Load qwen3:1.7b in Ollama and try again.' };
          } else if (staleNext || body.expectedRevision !== context.revision || body.expectedPeriodVersion !== context.periodVersion) {
            if (staleNext) { staleNext = false; context.periodVersion++; context.isCurrent = false; }
            status = 409; data = { message: 'The examination period or saved priorities changed. Reload priorities before continuing.' };
          } else {
            assert.equal(request.method(), 'POST');
            const choices = { strategy: 'max_spacing', spacing: 'high', dailyWorkload: 'medium', compactness: 'low' };
            context.revision++; context.periodVersion++; context.isCurrent = true;
            context.settings = { ...choices, instructions: body.instructions, revision: context.revision, mode: 'AI',
              model: 'qwen3:1.7b', attempts: 1,
              weights: Object.fromEntries(['spacing', 'dailyWorkload', 'compactness'].map(field => [field, { low: 1, medium: 3, high: 6 }[choices[field]]])),
              interpretedAt: '2026-12-08T10:00:00Z' };
            data = { ...context, message: 'AI priorities saved.' };
          }
        }
      } else if (endpoint.endsWith('/candidates')) {
        const periodId = endpoint.split('/')[2];
        const context = contexts.get(periodId);
        if (request.method() === 'POST') {
          const body = request.postDataJSON();
          calls.push({ endpoint, method: request.method(), body });
          assert.deepEqual(body, { expectedPeriodVersion: context.periodVersion, expectedPriorityRevision: context.revision,
            expectedGenerationRevision: generations.get(periodId) });
          generations.set(periodId, generations.get(periodId) + 1);
        }
        data = { generationRevision: generations.get(periodId), generation: null };
      } else if (endpoint.startsWith('/exam-preparation/')) {
        const period = periods.find(item => endpoint.endsWith(item.id));
        data = { period, courses: [{ id: id(100), courseCode: 'CSEN101', title: 'Computing', registrations: 2, normalRegistrations: 1, advisingRegistrations: 1 }],
          conflictEdges: [], totals: { courses: 1, publishedCourses: 1, exemptCourses: 0, confirmedStudents: 2, studentsWithExams: 2,
            normalStudents: 1, advisingStudents: 1, registrations: 2, conflictPairs: 0 }, retrievedAt: '2026-12-08T10:00:00Z' };
      }
      await route.fulfill({ status, json: data });
    });
    const url = (process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation';
    await page.goto(url);
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    const steps = screen.getByRole('navigation', { name: 'Exam preparation steps' });
    const priorities = steps.getByRole('button', { name: 'AI priorities', exact: true });
    const choose = steps.getByRole('button', { name: 'Choose a draft', exact: true });
    const panel = screen.getByRole('region', { name: 'Scheduling priorities', exact: true });
    const picker = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    const instructions = panel.getByRole('textbox', { name: 'Natural-language preferences', exact: true });
    const generate = panel.getByRole('button', { name: 'Generate timetables', exact: true });
    const termPeriod = screen.getByRole('combobox', { name: 'Examination period', exact: true });
    await instructions.fill('Make room for longer preparation gaps.');
    await choose.click();
    await priorities.click();
    assert.equal(await instructions.inputValue(), 'Make room for longer preparation gaps.');

    hold = true;
    const pending = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/priorities/interpret'));
    await generate.click(); await pending;
    assert(await termPeriod.isDisabled());
    assert(await choose.isDisabled());
    await page.screenshot({ path: path.join(output, 'desktop.png'), animations: 'disabled' });
    hold = false; release();
    await picker.waitFor();
    assert.equal(calls.length, 2);
    assert(calls[0].endpoint.endsWith('/priorities/interpret'));
    assert(calls[1].endpoint.endsWith('/candidates'));
    assert.equal(calls[0].body.instructions, 'Make room for longer preparation gaps.');

    await priorities.click();
    await instructions.fill('Avoid back-to-back exams.');
    unavailable = true; await generate.click();
    await panel.getByRole('alert').filter({ hasText: 'Load qwen3:1.7b' }).waitFor();
    assert.equal(await instructions.inputValue(), 'Avoid back-to-back exams.');
    assert.equal(generations.get(periods[0].id), 1);
    unavailable = false; staleNext = true; await generate.click();
    await panel.getByRole('alert').filter({ hasText: 'Reload priorities' }).waitFor();
    await generate.click(); await picker.waitFor();
    assert.equal(generations.get(periods[0].id), 2);

    await termPeriod.selectOption(periods[1].id);
    await instructions.waitFor();
    assert.equal(await instructions.inputValue(), '');
    await termPeriod.selectOption(periods[0].id);
    await instructions.waitFor();
    assert.equal(await instructions.inputValue(), 'Avoid back-to-back exams.');
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled', fullPage: true });
    assert.deepEqual(errors, []);
    console.log('AI priorities UI passed: automatic generation, model failure, stale update, preserved input, period scope and mobile layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
