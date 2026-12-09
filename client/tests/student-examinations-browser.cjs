// Built-client fixtures. No MongoDB, Ollama or external model is contacted.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { interval } = require('../../server/services/examCandidateMetrics');
const id = n => n.toString(16).padStart(24, '0');
const terms = [{ id: id(1), termCode: 'W2027', season: 'Winter', year: 2027 },
  { id: id(2), termCode: 'S2027', season: 'Spring', year: 2027 }, { id: id(3), termCode: 'W2026', season: 'Winter', year: 2026 }];
function entry(n, date, duration = 120, extra = {}) {
  const value = { courseId: id(n), courseCode: `CS${n}`, title: `Examination course ${n}`, date,
    startTime: '09:00', endTime: duration === 180 ? '12:00' : '11:00', duration, ...extra };
  const timing = interval(value, new Map());
  return { ...value, startsAt: new Date(timing.start).toISOString(), endsAt: new Date(timing.end).toISOString() };
}
const initial = [{ periodId: id(10), revision: 1, type: 'Midterm', publishedAt: '2026-12-08T10:00:00Z', entries:
  [7, 10, 11, 12, 13, 14, 17].map((day, index) => entry(100 + index, `2027-01-${day.toString().padStart(2, '0')}`)) },
{ periodId: id(11), revision: 2, type: 'Final', publishedAt: '2026-12-08T10:00:00Z', entries: [entry(100, '2027-07-11', 180), entry(101, '2027-07-12', 180)] }];

async function main() {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'America/Los_Angeles' });
    const page = await context.newPage(), errors = [], reads = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { window.printCalls = 0; window.print = () => { window.printCalls++; }; });
    const output = path.resolve(__dirname, '../../.cache/student-examinations'); fs.mkdirSync(output, { recursive: true });
    let studentType = 'Normal', publications = structuredClone(initial), fail = false, holdEmpty = false, releaseEmpty;
    const notices = [{ _id: id(400), type: 'ExamTimetableChanged', title: 'Midterm examination changed: CS101',
      message: 'W2027 - Updated: CS101 (Examination course 101), 2027-01-10, 09:30-11:30 Cairo time, 120 minutes. Open My examinations to view your current published timetable.',
      isRead: false, createdAt: '2027-01-10T05:00:00Z' }];
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url()), endpoint = url.pathname.replace('/api', '');
      let data = {}, status = 200;
      if (endpoint === '/me') data = { profile: { id: 'student', fullName: 'Test Student', role: 'Student', email: 'me@student.guc.edu.eg', student: { studentType, studentId: '64-12345' } } };
      else if (endpoint === '/notifications') data = { notifications: notices, unreadCount: 1 };
      else if (endpoint === '/my-examinations') {
        assert.equal(route.request().method(), 'GET'); reads.push(url.search);
        assert([...url.searchParams.keys()].every(key => key === 'term'), 'no student/revision selector sent');
        const termId = url.searchParams.get('term') || terms[0].id;
        const own = termId === terms[1].id ? [] : termId === terms[2].id ? [{ ...initial[0], entries: [entry(900, '2026-11-01')] }] : structuredClone(publications);
        data = { terms, selectedTermId: termId, publications: own, timeZone: 'Africa/Cairo', serverTime: '2027-01-10T06:00:00.000Z' };
        if (holdEmpty && termId === terms[1].id) { holdEmpty = false; await new Promise(resolve => { releaseEmpty = resolve; }); }
        if (fail) { status = 409; data = { message: 'The current published timetable is unavailable. Please contact a Coordinator.' }; }
      }
      await route.fulfill({ status, json: data });
    });
    const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5189';
    await page.goto(base + '/?page=myExaminations');
    const panel = page.getByRole('region', { name: 'My examinations', exact: true });
    await panel.getByRole('list', { name: 'Published examination timeline', exact: true }).waitFor();
    assert(await page.getByRole('button', { name: 'My examinations', exact: true }).count());
    const timeline = panel.getByRole('list', { name: 'Published examination timeline' });
    assert.equal(await timeline.getByRole('listitem').count(), 5);
    const progress = panel.locator('[aria-label="Examination progress"]');
    assert.match(await progress.innerText(), /9\s+Published examinations.*1\s+Elapsed examinations.*8\s+Remaining examinations/s);
    const countdown = panel.getByLabel('Next exam countdown', { exact: true }), first = await countdown.innerText();
    await page.waitForFunction(previous => document.querySelector('[aria-label="Next exam countdown"]')?.textContent !== previous, first, { timeout: 10000 });
    assert.match(await panel.locator('[aria-label="Next examination"]').innerText(), /CS101.*10 Jan 2027.*09:00/s);
    assert.match(await timeline.innerText(), /Elapsed/); assert.match(await timeline.innerText(), /after the previous examination ends/);
    await panel.getByRole('button', { name: 'Print / save PDF', exact: true }).click();
    assert.equal(await page.evaluate(() => window.printCalls), 1);
    await panel.getByRole('navigation', { name: 'Examination timeline pages' }).getByRole('button', { name: 'Next', exact: true }).click();
    assert.equal(await timeline.getByRole('listitem').count(), 4);
    assert.match(await timeline.innerText(), /Final/);
    // All own exams print, including those outside the visible timeline page.
    await page.emulateMedia({ media: 'print' });
    const print = panel.getByLabel('Printable examination timetable', { exact: true });
    assert(await print.isVisible()); assert.equal(await print.locator('tbody tr').count(), 9);
    assert(!await timeline.isVisible()); assert(!await page.locator('.topbar').isVisible());
    assert.match(await print.innerText(), /Test Student.*W2027/s);
    assert(!/Location|Private draft|Other Student|Old publication/.test(await print.innerText()));
    await page.pdf({ path: path.join(output, 'my-examinations.pdf'), printBackground: true, preferCSSPageSize: true });
    await page.emulateMedia({ media: 'screen' });
    const termSelect = panel.getByLabel('Academic term', { exact: true });
    await termSelect.selectOption(terms[1].id);
    await panel.getByText('No published examinations', { exact: true }).waitFor();
    assert(await panel.getByRole('button', { name: 'Print / save PDF', exact: true }).isDisabled());
    await termSelect.selectOption(terms[2].id, { timeout: 5000 });
    await panel.getByText('No upcoming examinations', { exact: true }).waitFor();
    assert.match(await progress.innerText(), /1\s+Elapsed examinations.*0\s+Remaining examinations/s);
    await termSelect.selectOption(terms[0].id);
    await timeline.waitFor();
    publications[0].revision = 3;
    publications[0].entries[1] = entry(101, '2027-01-10', 120, { startTime: '09:30', endTime: '11:30' });
    await panel.getByRole('button', { name: 'Refresh examinations', exact: true }).click();
    await timeline.getByText(/09:30–11:30/).waitFor();
    assert.match(await timeline.innerText(), /Published revision 3/);
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    holdEmpty = true;
    const held = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/my-examinations') && new URL(request.url()).searchParams.get('term') === terms[1].id);
    await termSelect.selectOption(terms[1].id); await held;
    await termSelect.selectOption(terms[2].id);
    await panel.getByText('No upcoming examinations', { exact: true }).waitFor();
    releaseEmpty();
    assert.equal(await termSelect.inputValue(), terms[2].id);
    assert.equal(await panel.getByText('No published examinations', { exact: true }).count(), 0, 'late previous-term response is ignored');
    studentType = 'Advising'; await page.reload(); await timeline.waitFor();
    assert(await page.getByRole('button', { name: 'My examinations', exact: true }).count());
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal page scrollbar on mobile');
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    // Existing notification center renders the exam details without another student's records.
    await page.goto(base + '/?page=notifications');
    await page.getByText('Midterm examination changed: CS101', { exact: true }).waitFor();
    assert.match(await page.getByRole('region', { name: 'Notification inbox' }).innerText(), /2027-01-10.*09:30-11:30.*120 minutes/s);
    await page.goto(base + '/?page=myExaminations'); await timeline.waitFor();
    fail = true; await panel.getByRole('button', { name: 'Refresh examinations', exact: true }).click();
    await panel.getByRole('alert').filter({ hasText: 'current published timetable is unavailable' }).waitFor();
    assert.equal(await timeline.count(), 0); assert(await panel.getByRole('button', { name: 'Print / save PDF', exact: true }).isDisabled());
    assert.deepEqual(errors, []); assert(reads.length > 5);
    console.log('Student exams UI passed: both student types, timeline/countdown/gaps, term scope and late responses, revision refresh, empty/elapsed states, notifications, complete print/PDF, errors and mobile layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
