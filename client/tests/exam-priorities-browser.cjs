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
    const calls = [], errors = [];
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
            status = 503; data = { message: 'qwen3:1.7b is not available in local Ollama. Use non-AI priorities.', canUseNonAi: true };
          } else if (staleNext || body.expectedRevision !== context.revision || body.expectedPeriodVersion !== context.periodVersion) {
            if (staleNext) { staleNext = false; context.periodVersion++; context.isCurrent = false; }
            status = 409; data = { message: 'The examination period or saved priorities changed. Reload priorities before continuing.' };
          } else {
            const mode = request.method() === 'POST' ? 'AI' : body.mode;
            const choices = mode === 'AI' ? { strategy: 'max_spacing', spacing: 'high', dailyWorkload: 'medium', compactness: 'low' }
              : mode === 'Fallback' ? { strategy: 'balanced', spacing: 'medium', dailyWorkload: 'medium', compactness: 'medium' }
                : Object.fromEntries(['strategy', 'spacing', 'dailyWorkload', 'compactness'].map(field => [field, body[field]]));
            context.revision++; context.periodVersion++; context.isCurrent = true;
            context.settings = { ...choices, instructions: body.instructions, revision: context.revision, mode,
              model: mode === 'AI' ? 'qwen3:1.7b' : null, attempts: mode === 'AI' ? 1 : 0,
              weights: Object.fromEntries(['spacing', 'dailyWorkload', 'compactness'].map(field => [field, { low: 1, medium: 3, high: 6 }[choices[field]]])),
              interpretedAt: '2026-12-08T10:00:00Z' };
            data = { ...context, message: mode === 'AI' ? 'Local AI scheduling priorities saved.' : mode === 'Fallback' ? 'Balanced defaults saved (non-AI).' : 'Manual scheduling priorities saved (non-AI).' };
          }
        }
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
    const tab = screen.getByRole('tab', { name: 'Scheduling priorities', exact: true });
    await tab.click();
    const panel = screen.getByRole('region', { name: 'Scheduling priorities', exact: true });
    const instructions = panel.getByRole('textbox', { name: 'Natural-language preferences', exact: true });
    const interpret = panel.getByRole('button', { name: 'Interpret with local AI', exact: true });
    await instructions.waitFor();
    assert(await interpret.isDisabled());
    await instructions.fill('Avoid consecutive exam days and spread daily workload.');
    await screen.getByRole('tab', { name: /^Courses/ }).click();
    await tab.click();
    assert.equal(await instructions.inputValue(), 'Avoid consecutive exam days and spread daily workload.', 'switching tabs preserves the period draft');
    hold = true;
    const pending = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/priorities/interpret'));
    await interpret.click(); await pending;
    assert(await interpret.isDisabled()); assert(await instructions.isDisabled());
    hold = false; release();
    await panel.getByText('Local AI · qwen3:1.7b', { exact: true }).waitFor();
    await panel.locator('.exam-priority-result').getByText('High', { exact: true }).waitFor();
    assert.equal(calls[0].body.expectedRevision, 0);
    assert.equal(calls[0].body.expectedPeriodVersion, 0);
    assert.equal(Object.hasOwn(calls[0].body, 'weights'), false);
    await page.screenshot({ path: path.join(output, 'ai-desktop.png'), animations: 'disabled' });

    await page.reload(); await tab.click();
    await panel.getByText('Local AI · qwen3:1.7b', { exact: true }).waitFor();
    assert.equal(await instructions.inputValue(), 'Avoid consecutive exam days and spread daily workload.');
    await instructions.fill('Favor a compact exam period with balanced daily workload.');
    unavailable = true;
    await interpret.click();
    await panel.getByRole('alert').filter({ hasText: 'not available' }).waitFor();
    assert.equal(contexts.get(periods[0].id).revision, 1, 'model failure does not save fake AI results');
    await panel.getByRole('button', { name: 'Use balanced defaults (non-AI)', exact: true }).click();
    await panel.getByText('Balanced defaults · non-AI', { exact: true }).waitFor();
    assert.equal(contexts.get(periods[0].id).settings.model, null);
    await panel.getByText('Set priorities manually (non-AI)', { exact: true }).click();
    await panel.getByRole('combobox', { name: 'Strategy', exact: true }).selectOption('compact');
    await panel.getByRole('combobox', { name: 'Preparation gaps', exact: true }).selectOption('low');
    await panel.getByRole('combobox', { name: 'Daily exam workload', exact: true }).selectOption('high');
    await panel.getByRole('combobox', { name: 'Compactness', exact: true }).selectOption('high');
    const manual = panel.getByRole('button', { name: 'Save manual priorities (non-AI)', exact: true });
    await manual.click();
    await panel.getByText('Manual · non-AI', { exact: true }).waitFor();
    assert.deepEqual(contexts.get(periods[0].id).settings.weights, { spacing: 1, dailyWorkload: 6, compactness: 6 });
    const postCount = calls.filter(call => call.method === 'POST').length;
    contexts.get(periods[0].id).isCurrent = false;
    await panel.getByRole('button', { name: 'Reload priorities', exact: true }).click();
    await panel.getByRole('status').filter({ hasText: 'registrations have changed' }).waitFor();
    assert.equal(calls.filter(call => call.method === 'POST').length, postCount, 'reload never invokes a model');
    staleNext = true;
    await manual.click();
    await panel.getByRole('alert').filter({ hasText: 'Reload priorities' }).waitFor();
    assert.equal(await panel.getByRole('combobox', { name: 'Compactness', exact: true }).inputValue(), 'high');
    await panel.getByRole('button', { name: 'Reload priorities', exact: true }).click();
    await manual.click();
    await panel.getByText('Manual scheduling priorities saved (non-AI).', { exact: true }).waitFor();
    await panel.getByText('Set priorities manually (non-AI)', { exact: true }).click();
    await page.screenshot({ path: path.join(output, 'non-ai-desktop.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(periods[1].id);
    await instructions.waitFor();
    assert.equal(await instructions.inputValue(), '');
    await instructions.fill('Prefer a compact examination period.');
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(periods[0].id);
    await panel.getByText('Manual · non-AI', { exact: true }).waitFor();
    assert.equal(await instructions.inputValue(), 'Favor a compact exam period with balanced daily workload.');
    assert.deepEqual(errors, []);
    console.log('Scheduling priority UI passed: draft preservation, mocked AI success, unavailable model, explicit fallback, manual edits, stale saves, reload, period scope and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
