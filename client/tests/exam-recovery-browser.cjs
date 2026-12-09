// Built-client recovery checks with API fixtures. No MongoDB or Ollama is used.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const term = { id: 'term', termCode: 'W2027', season: 'Winter', year: 2027 };
const period = { id: 'period', term, type: 'Midterm', startDate: '2027-01-10', endDate: '2027-01-21' };
const root = '/exam-preparation/' + period.id;

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    const writes = [];
    const course = { id: 'course', courseCode: 'CS101', title: 'Computing' };
    const candidate = { id: 'draft-1', candidateId: 'candidate-1', label: 'Balanced',
      metrics: { scheduledCourses: 1, requiredCourses: 1, studentClashes: 0, examDays: 1 },
      validation: { complete: true, zeroStudentClashes: true, validSlots: true },
      entries: [{ courseId: course.id, courseCode: course.courseCode, title: course.title, date: '2027-01-10', startTime: '09:00', endTime: '11:00', duration: 120 }],
      unscheduledCourses: [], unresolvedClashes: [] };
    let offline = true;
    let failGeneration = true;
    let generation = null;
    let priorities = { revision: 0, periodVersion: 0, settings: null };
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.slice(4);
      const method = request.method();
      let json = {}, status = 200;
      if (method !== 'GET') writes.push(endpoint);
      if (endpoint === '/me') json = { profile: { id: 'coordinator', role: 'Coordinator', fullName: 'Test Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') json = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') json = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') json = { periods: [period] };
      else if (endpoint === root) json = { period, courses: [course], conflictEdges: [], totals: { courses: 1, conflictPairs: 0 } };
      else if (endpoint === root + '/priorities') json = priorities;
      else if (endpoint === root + '/priorities/interpret') {
        if (offline) {
          status = 503; json = { message: 'Start local Ollama with qwen3:1.7b and try again.', recovery: { stage: 'priorities', attempts: 2, maxAttempts: 2 } };
        } else {
          priorities = { revision: 1, periodVersion: 1, settings: { mode: 'AI', model: 'qwen3:1.7b', instructions: request.postDataJSON().instructions } };
          json = priorities;
        }
      } else if (endpoint === root + '/candidates') {
        if (method === 'POST') {
          if (failGeneration) {
            status = 500; json = { message: 'Generation was interrupted.' };
            return route.fulfill({ status, json });
          }
          assert.deepEqual(request.postDataJSON(), { expectedPeriodVersion: 1, expectedPriorityRevision: 1, expectedGenerationRevision: 0 });
          generation = { isCurrent: true, candidates: [candidate] };
        }
        json = { periodVersion: 1, priorityRevision: 1, generationRevision: generation ? 1 : 0, recommendationRevision: 0, canRecommend: !!generation, generation };
      } else if (endpoint === root + '/candidates/recommendation') {
        status = 503; json = { message: 'Ollama could not complete the recommendation.' };
      }
      return route.fulfill({ status, json });
    });
    const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5189';
    await page.goto(base + '/?page=examPreparation');
    const screen = page.getByRole('region', { name: 'Examination preparation' });
    const prompt = screen.getByRole('textbox', { name: 'Natural-language preferences' });
    const generate = screen.getByRole('button', { name: 'Generate timetables', exact: true });
    await prompt.fill('Prioritize preparation gaps.');
    await generate.click();
    await screen.getByRole('alert').filter({ hasText: 'Start local Ollama' }).waitFor();
    assert.equal(await prompt.inputValue(), 'Prioritize preparation gaps.');
    assert.deepEqual(writes, [root + '/priorities/interpret']);
    assert.equal(await screen.getByText(/non-AI/).count(), 0);

    offline = false;
    await generate.click();
    await screen.getByRole('alert').filter({ hasText: 'Generation was interrupted.' }).waitFor();
    failGeneration = false;
    await screen.getByRole('button', { name: 'Retry generation', exact: true }).click();
    await screen.getByRole('heading', { name: 'Balanced preview', exact: true }).waitFor();
    assert.deepEqual(writes, [root + '/priorities/interpret', root + '/priorities/interpret', root + '/candidates', root + '/candidates']);
    await screen.getByRole('button', { name: 'AI recommendation', exact: true }).click();
    await screen.getByRole('alert').filter({ hasText: 'could not complete the recommendation' }).waitFor();
    assert(await screen.getByRole('button', { name: 'Edit selected draft', exact: true }).isEnabled());
    assert.equal(await screen.getByText(/non-AI/).count(), 0);
    console.log('AI recovery passed: input preservation, retry after model failure, generation-only retry and candidate access after recommendation failure.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
