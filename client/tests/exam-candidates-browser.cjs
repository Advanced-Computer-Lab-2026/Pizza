// Built-client workflow against API fixtures. No MongoDB or Ollama is contacted.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { generateCandidates } = require('../../server/services/examTimetableEngine');
const id = number => number.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const periods = [10, 11].map((number, index) => ({ id: id(number), term, type: index ? 'Final' : 'Midterm',
  startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: index ? 180 : 120, version: 1 }));
const courses = Array.from({ length: 7 }, (_, index) => ({ id: id(100 + index), courseCode: `CSEN${100 + index}`,
  title: index === 6 ? 'Course with no registrations' : `Examination course ${index + 1}`, registrations: 2,
  normalRegistrations: 1, advisingRegistrations: 1 }));
function construct(period, oneSlot) {
  return generateCandidates({ courses, registrations: [0, 1, 2, 3, 4].flatMap(index => [index, index + 1].map(course =>
    ({ studentId: id(index + 1000), courseId: courses[course].id }))),
  configuration: { term: term.id, type: period.type, startDate: period.startDate, endDate: oneSlot ? period.startDate : period.endDate,
    allowedDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], defaultDuration: period.defaultDuration,
    timeSlots: [{ startTime: '09:00', endTime: period.type === 'Final' ? '12:00' : '11:00' }] }
  }, { strategy: 'balanced', spacing: 'medium', dailyWorkload: 'medium', compactness: 'medium' });
}

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-candidates'); fs.mkdirSync(output, { recursive: true });
    const contexts = new Map(periods.map(period => [period.id, { periodVersion: 1, priorityRevision: 0, generationRevision: 0, settings: null,
      priorityMode: 'AI', priorityModel: 'qwen3:1.7b', courseCount: courses.length, canGenerate: false,
      blockedReason: 'Save scheduling priorities before generating candidate timetables.', generation: null }]));
    let hold = false, release, oneSlot = false;
    const writes = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      const match = endpoint.match(/^\/exam-preparation\/([^/]+)\/candidates$/);
      let data = {}, status = 200;
      if (endpoint === '/me') data = { profile: { id: 'coordinator', fullName: 'Test Coordinator', role: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') data = { periods };
      else if (match) {
        const context = contexts.get(match[1]);
        if (request.method() === 'GET') {
          data = structuredClone(context);
        } else {
          writes.push(request.postDataJSON());
          if (hold) await new Promise(resolve => { release = resolve; });
          {
            const period = periods.find(item => item.id === match[1]), result = construct(period, oneSlot);
            context.generationRevision++;
            context.generation = { id: id(900 + context.generationRevision), revision: context.generationRevision, isCurrent: true,
              priorities: { mode: context.priorityMode, model: context.priorityModel }, createdAt: '2026-12-08T10:00:00Z',
              ...result, candidates: result.candidates.map((candidate, index) => ({ ...candidate, id: id(10000 + index), status: 'Draft' })) };
            data = { ...context, message: 'Candidate timetable drafts saved.' };
          }
        }
      } else if (/\/priorities(\/interpret)?$/.test(endpoint)) {
        const context = contexts.get(endpoint.split('/')[2]);
        if (request.method() === 'POST') {
          context.periodVersion++; context.priorityRevision++; context.canGenerate = true;
          context.settings = { mode: 'AI', instructions: request.postDataJSON().instructions };
        }
        data = { periodVersion: context.periodVersion, revision: context.priorityRevision, settings: context.settings, courseCount: courses.length };
      }
      else if (endpoint.startsWith('/exam-preparation/')) {
        const period = periods.find(item => endpoint.endsWith(item.id));
        data = { period, courses, conflictEdges: [], totals: { courses: courses.length, publishedCourses: courses.length,
          exemptCourses: 0, confirmedStudents: 5, studentsWithExams: 5, normalStudents: 3, advisingStudents: 2,
          registrations: 10, conflictPairs: 0 }, retrievedAt: '2026-12-08T10:00:00Z' };
      }
      await route.fulfill({ status, json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation');
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    const steps = screen.getByRole('navigation', { name: 'Exam preparation steps' });
    const choose = steps.getByRole('button', { name: 'Choose a draft', exact: true });
    const priorities = steps.getByRole('button', { name: 'AI priorities', exact: true });
    const panel = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    const generate = screen.getByRole('button', { name: 'Generate timetables', exact: true });
    await choose.click();
    await panel.getByText('Generate timetables from your scheduling priorities.').waitFor();
    await panel.getByRole('button', { name: 'Set AI priorities', exact: true }).click();
    assert.equal(await priorities.getAttribute('aria-current'), 'step');
    await screen.getByRole('textbox', { name: 'Natural-language preferences' }).fill('Use balanced scheduling priorities.');
    hold = true;
    const sent = page.waitForRequest(request => request.method() === 'POST' && /\/candidates$/.test(new URL(request.url()).pathname));
    await generate.click(); await sent;
    assert(await screen.getByRole('button', { name: 'Building candidate timetables…', exact: true }).isDisabled());
    hold = false; release();
    const cards = panel.locator('.exam-candidate-card');
    await cards.first().waitFor();
    assert.deepEqual(writes[0], { expectedPeriodVersion: 2, expectedPriorityRevision: 1, expectedGenerationRevision: 0 });
    assert(await cards.count() >= 2 && await cards.count() <= 3);
    const titles = await cards.locator('.exam-candidate-name strong').allTextContents();
    assert.equal(new Set(titles).size, titles.length);
    await cards.nth(1).click();
    assert.equal(await cards.nth(1).getAttribute('aria-pressed'), 'true');
    const entries = panel.getByRole('list', { name: 'Scheduled examinations', exact: true });
    assert.equal(await entries.getByRole('listitem').count(), 5);
    await panel.getByRole('navigation', { name: 'Candidate examination pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await entries.getByRole('listitem').count(), 2);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), animations: 'disabled', fullPage: true });

    await page.reload(); await choose.click(); await cards.first().waitFor();
    assert.equal(writes.length, 1, 'reload restores saved drafts without generating');
    contexts.get(periods[0].id).generation.isCurrent = false;
    await priorities.click(); await choose.click();
    await panel.getByRole('status').filter({ hasText: 'Generate fresh candidates' }).waitFor();
    assert(await panel.getByRole('button', { name: 'Edit selected draft', exact: true }).isDisabled());

    oneSlot = true;
    await priorities.click(); await generate.click();
    await panel.getByText('One distinct draft was generated.').waitFor();
    assert.equal(await cards.count(), 1);
    await panel.getByText('Unscheduled courses and clashes', { exact: true }).click();
    await panel.locator('.exam-draft-issues').getByText(/shared/).first().waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled', fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'mobile has no horizontal overflow');
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(periods[1].id);
    await choose.click();
    await panel.getByText('Generate timetables from your scheduling priorities.').waitFor();
    assert.equal(await cards.count(), 0, 'saved candidates belong to their period');
    assert.deepEqual(errors, []);
    console.log('Candidate workflow passed: automatic generation, alternatives, pagination, persisted drafts, stale drafts, clashes, period scope and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
