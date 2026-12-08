// API fixtures only. No actual Ollama request, model installation or database.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { calculateCandidateMetrics, METRIC_DEFINITIONS } = require('../../server/services/examCandidateMetrics');
const { validateRecommendation, evidenceFor, publicationStatus } = require('../../server/services/examRecommendationRules');
const id = value => value.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const periods = [2, 3].map(number => ({ id: id(number), term, type: 'Midterm', startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: 120, version: 1 }));
const courses = [0, 1, 2, 3].map(index => ({ id: id(index + 10), courseCode: `CSEN${100 + index}`, title: `Examination course ${index + 1}` }));
const entry = (index, date = '2027-01-10') => ({ courseId: courses[index].id, courseCode: courses[index].courseCode, title: courses[index].title,
  date, startTime: '09:00', endTime: '11:00', duration: 120, location: '' });
const data = { courses, registrations: [[0, 1, 2], [0, 1], [1, 2]].flatMap((items, student) => items.map(index => ({ studentId: id(student + 100), courseId: courses[index].id }))),
  configuration: { startDate: '2027-01-10', endDate: '2027-01-21', allowedDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
    timeSlots: [{ startTime: '09:00', endTime: '11:00' }] } };
const candidates = [
  { candidateId: 'candidate-1', label: 'Balanced', entries: [entry(0), entry(1), entry(2), entry(3)] },
  { candidateId: 'candidate-2', label: 'Preparation gaps', entries: [entry(0), entry(1, '2027-01-11'), entry(2, '2027-01-13'), entry(3)] }
].map(candidate => {
  const result = { ...candidate, ...calculateCandidateMetrics(data, candidate.entries), status: 'Draft', searchLimitReached: false };
  return { ...result, publication: publicationStatus(result) };
});

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-recommendation'); fs.mkdirSync(output, { recursive: true });
    const state = { recommendation: null, revision: 0, generation: 1, current: true, failure: 0, calls: [], hold: false, release: null,
      late: false, releaseLate: null, lateStarted: null };
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    function context(periodId) {
      const other = periodId === periods[1].id;
      return { periodVersion: 1, priorityRevision: 1, generationRevision: state.generation, recommendationRevision: state.revision,
        priorityMode: 'Manual', priorityModel: null, courseCount: 4, canGenerate: !other && state.current, canRecommend: !other && state.current,
        blockedReason: other ? 'Save scheduling priorities before generating candidate timetables.' : state.current ? '' : 'Review current priorities before regenerating.',
        metricsInfo: { calculatedAt: '2026-12-08T10:00:00Z', definitions: METRIC_DEFINITIONS },
        generation: other ? null : { id: id(90 + state.generation), revision: state.generation, isCurrent: state.current, priorities: { mode: 'Manual', model: null },
          notice: 'Generated 2 distinct candidate timetables.', availableSlots: 10, method: 'Weighted greedy graph coloring; no global optimality claim.',
          candidates, recommendation: state.recommendation } };
    }
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      const match = endpoint.match(/^\/exam-preparation\/([^/]+)\/candidates(\/recommendation)?$/);
      let response = {}, status = 200;
      if (endpoint === '/me') response = { profile: { id: 'coordinator', role: 'Coordinator', fullName: 'Test Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') response = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') response = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') response = { periods };
      else if (match) {
        if (request.method() === 'GET') response = context(match[1]);
        else if (match[2]) {
          state.calls.push(request.postDataJSON());
          if (state.hold) await new Promise(resolve => { state.release = resolve; });
          if (state.failure) { status = state.failure; response = { message: status === 409 ? 'The candidates changed. Reload candidates before requesting a recommendation.' : 'Local AI recommendation unavailable. Continue manually.', canUseNonAi: status !== 409 }; }
          else {
            const validated = validateRecommendation({ candidateId: 'candidate-2', reasons: ['lowest_clashes', 'complete_coverage', 'longest_preparation_gap'], evidence: evidenceFor(candidates[1]) }, candidates);
            state.revision++;
            state.recommendation = { ...validated, revision: state.revision, model: 'qwen3:1.7b', createdAt: '2026-12-08T10:00:00Z', attempts: 1,
              isCurrent: true, publication: candidates[1].publication };
            response = { ...context(match[1]), message: 'Validated local AI recommendation saved.' };
          }
          if (state.late) { state.late = false; state.lateStarted(); await new Promise(resolve => { state.releaseLate = resolve; }); }
        } else {
          state.generation++; state.recommendation = null;
          response = { ...context(match[1]), message: 'Candidate timetable drafts saved.' };
        }
      } else if (endpoint.startsWith('/exam-preparation/')) response = { period: periods.find(period => endpoint.endsWith(period.id)), courses, conflictEdges: [],
        totals: { courses: 4, publishedCourses: 4, exemptCourses: 0, confirmedStudents: 3, studentsWithExams: 3, normalStudents: 2, advisingStudents: 1, registrations: 7, conflictPairs: 3 },
        retrievedAt: '2026-12-08T10:00:00Z' };
      await route.fulfill({ status, json: response });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation');
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    const tab = screen.getByRole('tab', { name: 'Candidate timetables', exact: true });
    await tab.click();
    const panel = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    const recommend = panel.getByRole('button', { name: 'Get AI recommendation', exact: true });
    const reload = panel.getByRole('button', { name: 'Reload candidates', exact: true });
    const generate = panel.getByRole('button', { name: 'Generate candidates', exact: true });
    const saved = panel.getByRole('region', { name: 'Saved AI recommendation', exact: true });
    await panel.locator('.exam-candidate-card').first().waitFor();
    assert.equal(state.calls.length, 0, 'opening the tab never calls the model');
    assert.equal(await saved.count(), 0);
    state.hold = true;
    const sent = page.waitForRequest(request => request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/candidates/recommendation'));
    await recommend.click(); await sent;
    assert(await recommend.isDisabled()); assert(await generate.isDisabled()); assert(await reload.isDisabled());
    state.hold = false; state.release();
    await saved.getByRole('heading', { name: 'Saved AI recommendation · Preparation gaps', exact: true }).waitFor();
    assert.deepEqual(Object.keys(state.calls[0]).sort(), ['expectedGenerationRevision', 'expectedPeriodVersion', 'expectedPriorityRevision', 'expectedRecommendationRevision'].sort());
    await saved.getByText(/All 4 required courses/).waitFor();
    await saved.getByText(/Not publishable.*locations must be assigned/).waitFor();
    await panel.locator('.exam-candidate-ai-badge').getByText('AI recommendation', { exact: true }).waitFor();
    await saved.getByRole('button', { name: 'Preview recommended draft', exact: true }).click();
    await panel.getByRole('heading', { name: 'Preparation gaps · Draft preview', exact: true }).waitFor();
    await panel.locator('.exam-candidate-card').filter({ hasText: 'Balanced' }).click();
    await panel.getByRole('heading', { name: 'Balanced · Draft preview', exact: true }).waitFor();
    assert.equal(await saved.count(), 1, 'manual preview selection does not change the saved AI choice');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.reload(); await tab.click(); await saved.waitFor();
    assert.equal(state.calls.length, 1, 'reload restores a saved recommendation without an LLM call');
    state.failure = 503; await recommend.click();
    await panel.getByRole('alert').filter({ hasText: 'Local AI recommendation unavailable' }).waitFor();
    assert.equal(state.revision, 1); assert.equal(await saved.count(), 1);
    await panel.getByRole('button', { name: 'Continue manual review (non-AI)', exact: true }).click();
    await panel.getByRole('status').filter({ hasText: 'No new AI recommendation was saved' }).waitFor();
    state.failure = 409; await recommend.click();
    await panel.getByRole('alert').filter({ hasText: 'Reload candidates' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Continue manual review (non-AI)', exact: true }).count(), 0);
    state.current = false; state.recommendation = { candidateId: 'candidate-2', revision: 1, model: 'qwen3:1.7b', isCurrent: false };
    await reload.click(); await panel.getByRole('status').filter({ hasText: 'saved AI recommendation is out of date' }).waitFor();
    assert(await recommend.isDisabled()); assert.equal(await saved.count(), 0); assert.equal(await panel.locator('.exam-candidate-ai-badge').count(), 0);
    state.current = true; state.failure = 0; await reload.click();
    await panel.getByText(/4 eligible courses/).waitFor(); await generate.click();
    await panel.getByRole('status').filter({ hasText: 'Candidate timetable drafts saved' }).waitFor();
    assert.equal(await saved.count(), 0, 'new generations need their own explicit AI recommendation');
    await recommend.click(); await saved.waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await saved.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    state.late = true; const started = new Promise(resolve => { state.lateStarted = resolve; });
    await recommend.click(); await started;
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(periods[1].id);
    await panel.getByRole('heading', { name: 'No candidate timetables yet', exact: true }).waitFor();
    state.releaseLate(); assert.equal(await saved.count(), 0); assert(await recommend.isDisabled());
    assert.deepEqual(errors, []);
    console.log('AI recommendation UI passed: explicit request, busy state, verified rationale, publication labels, preview/manual choice, persistence, unavailable model, manual review, stale saves, new generations, period scope and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
