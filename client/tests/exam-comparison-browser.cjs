// API fixtures only: no MongoDB, local model or external service is contacted.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { calculateCandidateMetrics, METRIC_DEFINITIONS } = require('../../server/services/examCandidateMetrics');
const id = value => value.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const period = { id: id(2), term, type: 'Midterm', startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: 120, version: 1 };
const courses = [0, 1, 2, 3].map(index => ({ id: id(index + 10), courseCode: `CSEN${100 + index}`, title: `Examination course ${index + 1}` }));
const exam = (index, date = '2027-01-10', startTime = '09:00', endTime = '11:00') => ({ courseId: courses[index].id,
  courseCode: courses[index].courseCode, title: courses[index].title, date, startTime, endTime, duration: 120 });

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-comparison'); fs.mkdirSync(output, { recursive: true });
    const state = { extraStudents: 0, emptyRegistrations: false, invalid: false, noCandidates: false, writes: 0 };
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    function context() {
      const registrations = state.emptyRegistrations ? [] : [[0, 1, 2], [0, 1], [1, 2]].flatMap((enrollment, student) => enrollment.map(index => ({ studentId: id(student + 100), courseId: courses[index].id })));
      for (let student = 0; student < state.extraStudents; student++) for (const index of [0, 1]) registrations.push({ studentId: id(student + 200), courseId: courses[index].id });
      const data = { courses, registrations, configuration: { term: term.id, type: 'Midterm', startDate: period.startDate,
        endDate: period.endDate, defaultDuration: 120, allowedDays: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'],
        timeSlots: [{ startTime: '09:00', endTime: '11:00' }, { startTime: '12:00', endTime: '14:00' }] } };
      const candidates = [
        { candidateId: 'candidate-1', label: 'Balanced', entries: [exam(0), exam(1), exam(2), exam(3, '2027-01-11')] },
        { candidateId: 'candidate-2', label: 'Preparation gaps', entries: [exam(0), exam(1, '2027-01-11'), exam(2, '2027-01-13'), exam(3)] },
        { candidateId: 'candidate-3', label: 'Compact period', entries: [exam(0), exam(1, undefined, '11:00', '13:00')] }
      ].map(candidate => ({ ...candidate, status: 'Draft', localMoves: 0, searchLimitReached: false,
        ...calculateCandidateMetrics(data, candidate.entries) }));
      if (state.invalid) Object.assign(candidates[0], { metricsAvailable: false, metrics: null,
        metricsError: 'An examination has an invalid calendar date.', validation: { complete: false, zeroStudentClashes: false, validSlots: false },
        unresolvedClashes: [], unscheduledCourseIds: [], unscheduledCourses: [] });
      return { periodVersion: 1, priorityRevision: 1, generationRevision: 1, priorityMode: 'Manual', priorityModel: null,
        canGenerate: false, blockedReason: 'Review saved priorities before generating new candidates.', courseCount: courses.length,
        metricsInfo: { calculatedAt: '2026-12-08T10:00:00Z', timeZone: 'Africa/Cairo', definitions: METRIC_DEFINITIONS },
        generation: state.noCandidates ? null : { id: id(99), revision: 1, isCurrent: !state.extraStudents, createdAt: '2026-12-07T10:00:00Z',
          priorities: { mode: 'Manual', model: null }, availableSlots: 20, notice: 'Generated 3 distinct candidate timetables.',
          method: 'Weighted greedy graph coloring; no global optimality claim.', candidates } };
    }
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      if (request.method() !== 'GET') state.writes++;
      let data = {};
      if (endpoint === '/me') data = { profile: { id: 'coordinator', role: 'Coordinator', fullName: 'Test Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-preparation/periods') data = { periods: [period] };
      else if (endpoint.endsWith('/candidates')) data = context();
      else if (endpoint === `/exam-preparation/${period.id}`) data = { period, courses, conflictEdges: [],
        totals: { courses: 4, publishedCourses: 4, exemptCourses: 0, confirmedStudents: 3, studentsWithExams: 3,
          normalStudents: 2, advisingStudents: 1, registrations: 7, conflictPairs: 3 }, retrievedAt: '2026-12-08T10:00:00Z' };
      await route.fulfill({ json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation');
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    const steps = screen.getByRole('navigation', { name: 'Exam preparation steps' });
    const choose = steps.getByRole('button', { name: 'Choose a draft', exact: true });
    await choose.click();
    const panel = screen.getByRole('region', { name: 'Candidate timetables', exact: true });
    const comparison = panel.locator('.exam-candidate-comparison');
    const table = panel.getByRole('table', { name: 'Candidate scheduling metrics', exact: true });
    async function reload() {
      await steps.getByRole('button', { name: 'AI priorities', exact: true }).click();
      await choose.click();
    }
    async function openComparison() {
      await comparison.waitFor();
      if (await comparison.getAttribute('open') === null) await comparison.locator('summary').first().click();
      await table.waitFor();
    }
    const cells = async label => table.getByRole('row', { name: new RegExp('^' + label) }).getByRole('cell').allTextContents();
    await openComparison();
    assert.deepEqual(await cells('Scheduled / required courses'), ['4/4', '4/4', '2/4']);
    assert.deepEqual(await cells('Student-course-pair clashes'), ['5', '0', '0']);
    assert.deepEqual(await cells('Distinct affected students'), ['3', '0', '0']);
    assert.deepEqual(await cells('Average preparation gap'), ['0 days', '1.42 days', '0 days']);
    assert.deepEqual(await cells('Exam days'), ['2', '3', '1']);
    const spacing = table.getByRole('button', { name: /^Preparation gaps/ });
    await spacing.focus(); await spacing.press('Enter');
    await panel.getByRole('heading', { name: 'Preparation gaps preview', exact: true }).waitFor();
    assert.equal(await spacing.getAttribute('aria-pressed'), 'true');
    await comparison.getByText('How these metrics are calculated', { exact: true }).click();
    await comparison.getByText(METRIC_DEFINITIONS.studentClashes, { exact: true }).waitFor();
    await comparison.getByText(METRIC_DEFINITIONS.averagePreparationGapDays, { exact: true }).waitFor();
    await comparison.getByText('How these metrics are calculated', { exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'three-column comparison fits the mobile viewport');
    assert(await table.evaluate(element => [...element.querySelectorAll('th, td')].every(cell => cell.scrollWidth <= cell.clientWidth + 1)),
      'mobile metric labels and values stay inside their own cells');
    await comparison.screenshot({ path: path.join(output, 'mobile-comparison.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1440, height: 1000 });
    state.extraStudents = 2;
    await reload(); await openComparison();
    assert.deepEqual(await cells('Student-course-pair clashes'), ['7', '0', '0']);
    assert.deepEqual(await cells('Distinct affected students'), ['5', '0', '0']);
    await panel.getByRole('status').filter({ hasText: 'Generate fresh candidates' }).waitFor();
    state.extraStudents = 0; state.emptyRegistrations = true;
    await reload(); await openComparison();
    assert.deepEqual(await cells('Average preparation gap'), ['N/A', 'N/A', 'N/A']);
    assert.deepEqual(await cells('Student-course-pair clashes'), ['0', '0', '0']);
    assert.deepEqual(await cells('Scheduled / required courses'), ['4/4', '4/4', '2/4']);
    state.emptyRegistrations = false; state.invalid = true;
    await reload(); await openComparison();
    assert.deepEqual(await cells('Student-course-pair clashes'), ['Unavailable', '0', '0']);
    assert.deepEqual(await cells('Average preparation gap'), ['Unavailable', '1.42 days', '0 days']);
    await table.getByRole('button', { name: /^Balanced/ }).click();
    await panel.getByRole('alert').filter({ hasText: 'Metrics unavailable.' }).waitFor();
    assert.equal(await panel.getByRole('list', { name: 'Scheduled examinations', exact: true }).count(), 0);
    state.noCandidates = true;
    await reload(); await panel.getByText('Generate timetables from your scheduling priorities.', { exact: true }).waitFor();
    assert.equal(await table.count(), 0); assert.equal(state.writes, 0, 'comparison and selection are read-only');
    assert.deepEqual(errors, []);
    console.log('Candidate comparison UI passed: backend values, three alternatives, definitions, keyboard selection, current-data reload, N/A vs zero, unavailable metrics, empty state and responsive comparison without horizontal scrolling.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
