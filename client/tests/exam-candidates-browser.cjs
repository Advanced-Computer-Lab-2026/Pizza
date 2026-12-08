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
    const contexts = new Map(periods.map(period => [period.id, { periodVersion: 1, priorityRevision: 1, generationRevision: 0,
      priorityMode: 'Manual', priorityModel: null, courseCount: courses.length, canGenerate: false,
      blockedReason: 'Save scheduling priorities before generating candidate timetables.', generation: null }]));
    let hold = false, release, conflict = false, oneSlot = false, late = false, releaseLate, lateStarted;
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
          if (late && match[1] === periods[0].id) { late = false; lateStarted(); await new Promise(resolve => { releaseLate = resolve; }); }
        } else {
          writes.push(request.postDataJSON());
          if (hold) await new Promise(resolve => { release = resolve; });
          if (conflict) { conflict = false; context.periodVersion++; status = 409; data = { message: 'The examination period, priorities or candidates changed. Reload candidates before generating again.' }; }
          else {
            const period = periods.find(item => item.id === match[1]), result = construct(period, oneSlot);
            context.generationRevision++;
            context.generation = { id: id(900 + context.generationRevision), revision: context.generationRevision, isCurrent: true,
              priorities: { mode: context.priorityMode, model: context.priorityModel }, createdAt: '2026-12-08T10:00:00Z',
              ...result, candidates: result.candidates.map(candidate => ({ ...candidate, status: 'Draft' })) };
            data = { ...context, message: 'Candidate timetable drafts saved.' };
          }
        }
      } else if (/\/priorities$/.test(endpoint)) data = { periodVersion: 1, revision: 0, settings: null, courseCount: courses.length };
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
    const tab = screen.getByRole('tab', { name: 'Candidate timetables', exact: true });
    await tab.click();
    const panel = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    const generate = panel.getByRole('button', { name: 'Generate candidates', exact: true });
    const reload = panel.getByRole('button', { name: 'Reload candidates', exact: true });
    await panel.getByRole('status').filter({ hasText: 'Save scheduling priorities' }).waitFor();
    assert(await generate.isDisabled());
    await panel.getByRole('button', { name: 'Review scheduling priorities', exact: true }).click();
    assert.equal(await screen.getByRole('tab', { name: 'Scheduling priorities', exact: true }).getAttribute('aria-selected'), 'true');
    contexts.get(periods[0].id).canGenerate = true; contexts.get(periods[0].id).blockedReason = '';
    await tab.click(); await panel.getByText(/7 eligible courses/).waitFor();
    hold = true;
    const sent = page.waitForRequest(request => request.method() === 'POST' && /\/candidates$/.test(new URL(request.url()).pathname));
    await generate.click(); await sent;
    assert(await generate.isDisabled()); assert(await reload.isDisabled());
    hold = false; release();
    await panel.getByText('Candidate timetable drafts saved.', { exact: true }).waitFor();
    assert(Object.keys(writes[0]).every(key => ['expectedPeriodVersion', 'expectedPriorityRevision', 'expectedGenerationRevision'].includes(key)));
    const cards = panel.locator('.exam-candidate-card');
    assert(await cards.count() >= 2 && await cards.count() <= 3);
    const titles = await cards.locator('.exam-candidate-card-title').allTextContents();
    assert.equal(new Set(titles).size, titles.length, 'alternatives have distinct labels');
    await cards.nth(1).click(); assert.equal(await cards.nth(1).getAttribute('aria-pressed'), 'true');
    const entries = panel.getByRole('list', { name: 'Scheduled examinations', exact: true });
    assert.equal(await entries.getByRole('listitem').count(), 5);
    await panel.getByRole('navigation', { name: 'Candidate examination pages', exact: true }).getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await entries.getByRole('listitem').count(), 2);
    await panel.getByRole('navigation', { name: 'Candidate examination pages', exact: true }).getByRole('button', { name: 'Previous', exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), animations: 'disabled', fullPage: true });
    await page.reload(); await tab.click(); await panel.locator('.exam-candidate-card').first().waitFor();
    assert.equal(writes.length, 1, 'reloading restores saved drafts without regenerating');
    conflict = true; await generate.click();
    await panel.getByRole('alert').filter({ hasText: 'Reload candidates' }).waitFor();
    assert.equal(await cards.count(), contexts.get(periods[0].id).generation.candidates.length, 'failed generation preserves the prior drafts');
    await reload.click(); await panel.getByText(/7 eligible courses/).waitFor();
    contexts.get(periods[0].id).priorityMode = 'AI'; contexts.get(periods[0].id).priorityModel = 'qwen3:1.7b';
    await reload.click(); await panel.getByText(/Saved AI priorities · qwen3:1.7b/).waitFor();
    await generate.click(); await panel.getByText('Candidate timetable drafts saved.', { exact: true }).waitFor();
    contexts.get(periods[0].id).generation.isCurrent = false;
    contexts.get(periods[0].id).canGenerate = false;
    contexts.get(periods[0].id).blockedReason = 'Period settings or registrations changed. Review and save scheduling priorities again.';
    await reload.click(); await panel.getByRole('status').filter({ hasText: 'These drafts use older' }).waitFor();
    assert(await generate.isDisabled());
    contexts.get(periods[0].id).canGenerate = true; contexts.get(periods[0].id).blockedReason = '';
    oneSlot = true;
    await reload.click(); await panel.getByText(/7 eligible courses/).waitFor(); await generate.click();
    await panel.getByRole('alert').filter({ hasText: 'No complete, clash-free candidate' }).waitFor();
    await panel.getByText(/shared student.*overlapping examinations/).first().waitFor();
    assert.equal(await cards.count(), 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'unresolved-desktop.png'), animations: 'disabled', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled', fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'mobile has no horizontal overflow');
    await page.setViewportSize({ width: 1440, height: 1000 });
    late = true;
    const started = new Promise(resolve => { lateStarted = resolve; });
    await reload.click(); await started;
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(periods[1].id);
    await panel.getByRole('heading', { name: 'No candidate timetables yet', exact: true }).waitFor();
    releaseLate();
    await panel.getByRole('button', { name: 'Review scheduling priorities', exact: true }).waitFor();
    assert.equal(await cards.count(), 0, 'late results from another period cannot appear in the current period');
    assert.deepEqual(errors, []);
    console.log('Candidate timetable UI passed: priority prerequisite, generation, preview/pagination, persistence, stale saves, provenance, unresolved clashes, period scope, late responses and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
