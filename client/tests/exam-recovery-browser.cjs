// Full recovery workflow against API fixtures, without Ollama or MongoDB.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { calculateCandidateMetrics, METRIC_DEFINITIONS } = require('../../server/services/examCandidateMetrics');
const { nonAiSelection, publicationStatus, eligibleIds } = require('../../server/services/examRecommendationRules');
const id = value => value.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const period = { id: id(2), term, type: 'Midterm', startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: 120, version: 0 };
const courses = [0, 1, 2, 3].map(index => ({ id: id(index + 10), courseCode: `CSEN${100 + index}`, title: `Examination course ${index + 1}` }));
const configuration = { startDate: period.startDate, endDate: period.endDate, allowedDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], timeSlots: [{ startTime: '09:00', endTime: '11:00' }, { startTime: '12:00', endTime: '14:00' }] };
const data = { courses, configuration, registrations: [[0, 1, 2], [0, 1], [1, 2]].flatMap((items, student) => items.map(index => ({ studentId: id(student + 100), courseId: courses[index].id }))) };
const exam = (index, date = '2027-01-10', startTime = '09:00') => ({ courseId: courses[index].id, courseCode: courses[index].courseCode,
  title: courses[index].title, date, startTime, endTime: startTime === '09:00' ? '11:00' : '14:00', duration: 120, location: '' });
const candidates = [
  { candidateId: 'candidate-1', label: 'Balanced', entries: [exam(0), exam(1), exam(2), exam(3)] },
  { candidateId: 'candidate-2', label: 'Preparation gaps', entries: [exam(0), exam(1, '2027-01-11'), exam(2, '2027-01-13'), exam(3)] },
  { candidateId: 'candidate-3', label: 'Compact', entries: [exam(0), exam(1, '2027-01-11'), exam(2, '2027-01-11', '12:00'), exam(3)] }
].map(candidate => { const result = { ...candidate, ...calculateCandidateMetrics(data, candidate.entries), status: 'Draft', searchLimitReached: false };
  return { ...result, publication: publicationStatus(result) }; });

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-recovery'); fs.mkdirSync(output, { recursive: true });
    const state = { periodVersion: 0, settings: null, generation: 0, selection: null, revision: 0, current: true,
      writes: [], attempts: 0, conflict: false, configurationFailure: false, hold: false, release: null };
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const priorities = () => ({ periodVersion: state.periodVersion, revision: state.settings?.revision || 0, settings: state.settings, courseCount: 4, isCurrent: true });
    const context = () => ({ periodVersion: state.periodVersion, priorityRevision: state.settings?.revision || 0, generationRevision: state.generation,
      recommendationRevision: state.revision, canGenerate: Boolean(state.settings && state.current), canRecommend: Boolean(state.generation && state.current),
      canSelectNonAi: Boolean(state.generation && state.current), nonAiSelectionIds: state.current ? eligibleIds(candidates) : [],
      priorityMode: state.settings?.mode, priorityModel: null, courseCount: 4, blockedReason: state.current ? '' : 'Review changed period settings and priorities.',
      metricsInfo: { calculatedAt: '2026-12-08T10:00:00Z', definitions: METRIC_DEFINITIONS },
      generation: state.generation ? { id: id(90), revision: state.generation, isCurrent: state.current, priorities: state.settings,
        candidates, recommendation: state.selection, availableSlots: 20, notice: 'Generated 3 distinct candidate timetables.', method: 'Weighted greedy; no global optimality claim.' } : null });
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      let response = {}, status = 200;
      if (request.method() !== 'GET') state.writes.push({ endpoint, body: request.postDataJSON() });
      if (endpoint === '/me') response = { profile: { role: 'Coordinator', id: 'coordinator', fullName: 'Test Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') response = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') response = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') response = { periods: [period] };
      else if (endpoint.endsWith('/priorities/interpret') || endpoint.endsWith('/candidates/recommendation')) {
        const stage = endpoint.endsWith('/interpret') ? 'priorities' : 'recommendation', attempts = state.configurationFailure ? 0 : 2;
        state.attempts += attempts; status = state.configurationFailure ? 503 : 502;
        response = { message: 'The local AI call failed. Choose an explicit non-AI recovery option.', canUseNonAi: true,
          recovery: { stage, attempts, maxAttempts: 2 } };
      } else if (endpoint.endsWith('/priorities')) {
        if (request.method() === 'GET') response = priorities();
        else {
          const body = request.postDataJSON(); state.periodVersion++;
          const values = body.mode === 'Fallback' ? { strategy: 'balanced', spacing: 'medium', dailyWorkload: 'medium', compactness: 'medium' }
            : Object.fromEntries(['strategy', 'spacing', 'dailyWorkload', 'compactness'].map(field => [field, body[field]]));
          state.settings = { ...values, instructions: body.instructions, mode: body.mode, model: null, attempts: 0, revision: (state.settings?.revision || 0) + 1,
            weights: Object.fromEntries(['spacing', 'dailyWorkload', 'compactness'].map(field => [field, { low: 1, medium: 3, high: 6 }[values[field]]])) };
          response = { ...priorities(), message: 'Balanced defaults saved (non-AI).' };
        }
      } else if (endpoint.endsWith('/candidates/selection')) {
        const body = request.postDataJSON();
        if (state.hold) await new Promise(resolve => { state.release = resolve; });
        if (state.conflict) {
          state.conflict = false; state.current = false; state.periodVersion++;
          if (state.selection) state.selection = { ...state.selection, isCurrent: false, rationale: undefined };
          status = 409; response = { message: 'The period or saved selection changed. Reload candidates before saving another selection.' };
        } else {
          const selected = nonAiSelection(candidates, state.settings, body.mode, body.candidateId); state.revision++;
          state.selection = { ...selected, mode: body.mode, model: null, attempts: 0, revision: state.revision, isCurrent: true,
            publication: candidates.find(candidate => candidate.candidateId === selected.candidateId).publication, createdAt: '2026-12-08T10:00:00Z' };
          response = { ...context(), message: body.mode === 'Fallback' ? 'Deterministic fallback selection saved (non-AI).' : 'Manual draft selection saved (non-AI).' };
        }
      } else if (endpoint.endsWith('/candidates')) {
        if (request.method() !== 'GET') state.generation++;
        response = { ...context(), ...(request.method() !== 'GET' ? { message: 'Non-AI candidate timetable drafts saved.' } : {}) };
      } else if (endpoint === `/exam-preparation/${period.id}`) response = { period, courses, conflictEdges: [], retrievedAt: '2026-12-08T10:00:00Z',
        totals: { courses: 4, publishedCourses: 4, exemptCourses: 0, confirmedStudents: 3, studentsWithExams: 3, normalStudents: 2, advisingStudents: 1, registrations: 7, conflictPairs: 3 } };
      await route.fulfill({ status, json: response });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation');
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    await screen.getByRole('tab', { name: 'Scheduling priorities', exact: true }).click();
    const prioritiesPanel = screen.getByRole('region', { name: 'Scheduling priorities', exact: true });
    const instructions = prioritiesPanel.getByRole('textbox', { name: 'Natural-language preferences', exact: true });
    await instructions.fill('Avoid consecutive exam days and spread daily workload.');
    await prioritiesPanel.getByRole('button', { name: 'Interpret with local AI', exact: true }).click();
    await prioritiesPanel.getByRole('status').filter({ hasText: 'failed after 2 attempts' }).waitFor();
    assert.equal(state.settings, null); assert.equal(state.writes.length, 1, 'failure never automatically invokes a fallback');
    await prioritiesPanel.getByRole('button', { name: 'Choose manual priorities (non-AI)', exact: true }).click();
    assert.equal(await prioritiesPanel.getByRole('combobox', { name: 'Strategy', exact: true }).isVisible(), true);
    assert.equal(await instructions.inputValue(), 'Avoid consecutive exam days and spread daily workload.');
    await prioritiesPanel.getByRole('button', { name: 'Use balanced defaults (non-AI)', exact: true }).click();
    await prioritiesPanel.getByText('Balanced defaults · non-AI', { exact: true }).waitFor();
    await prioritiesPanel.getByRole('button', { name: 'Open candidate generation (non-AI)', exact: true }).click();
    const panel = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    await panel.getByText(/4 eligible courses/).waitFor();
    await panel.getByRole('button', { name: 'Generate candidates', exact: true }).click();
    await panel.getByRole('status').filter({ hasText: 'Non-AI candidate timetable drafts saved' }).waitFor();
    const recommend = panel.getByRole('button', { name: 'Get AI recommendation', exact: true });
    await recommend.click(); await panel.getByRole('status').filter({ hasText: 'AI recommendation failed after 2 attempts' }).waitFor();
    const fallback = panel.getByRole('button', { name: 'Use deterministic choice (non-AI)', exact: true });
    const manual = panel.getByRole('button', { name: 'Save selected draft (non-AI)', exact: true });
    assert(await fallback.isVisible()); assert(await manual.isDisabled(), 'a higher-clash preview cannot be saved as the chosen draft');
    const attempts = state.attempts; await fallback.click();
    const saved = panel.getByRole('region', { name: 'Saved non-AI selection', exact: true });
    await saved.getByText('Fallback · non-AI', { exact: true }).waitFor();
    assert.equal(state.selection.model, null); assert.equal(state.selection.attempts, 0); assert.equal(state.attempts, attempts);
    assert.equal(await panel.getByRole('region', { name: 'Saved AI recommendation', exact: true }).count(), 0);
    assert.equal(await panel.locator('.exam-candidate-ai-badge').count(), 0);
    await panel.locator('.exam-candidate-card').filter({ hasText: 'Compact' }).click();
    state.hold = true; const pending = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/candidates/selection'));
    await manual.click(); await pending;
    await panel.getByRole('status').filter({ hasText: 'Validating and saving the non-AI selection' }).waitFor();
    assert(await manual.isDisabled()); state.hold = false; state.release();
    await saved.getByText('Manual · non-AI', { exact: true }).waitFor();
    assert.equal(state.selection.candidateId, 'candidate-3'); assert.equal(state.attempts, attempts);
    await page.reload(); await screen.getByRole('tab', { name: 'Candidate timetables', exact: true }).click();
    await saved.getByText('Manual · non-AI', { exact: true }).waitFor();
    await panel.getByRole('heading', { name: 'Compact · Draft preview', exact: true }).waitFor();
    await saved.getByRole('button', { name: 'Preview selected draft', exact: true }).waitFor();
    state.configurationFailure = true; await recommend.click();
    await panel.getByRole('status').filter({ hasText: 'AI recommendation could not start' }).waitFor();
    assert.equal(state.attempts, attempts); assert.equal(await saved.count(), 1, 'a failed model retry preserves the saved non-AI choice');
    await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await saved.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    state.conflict = true; await fallback.click();
    await panel.getByRole('alert').filter({ hasText: 'Reload candidates' }).waitFor();
    await panel.getByRole('button', { name: 'Reload candidates', exact: true }).click();
    await panel.getByRole('status').filter({ hasText: 'saved non-AI selection is out of date' }).waitFor();
    await panel.getByText('Choose a draft without AI (non-AI)', { exact: true }).click();
    assert(await fallback.isDisabled()); assert(await manual.isDisabled()); assert.equal(await saved.count(), 0);
    assert.deepEqual(errors, []);
    console.log('AI recovery UI passed: explicit fallback/manual options, preserved input, non-AI generation, persisted choices, no fake AI badges, model-free saves, busy state, zero-attempt configuration errors, stale guards, reload and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
