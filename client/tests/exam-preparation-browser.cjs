// Coordinator workflow against API fixtures, without MongoDB or a local LLM.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const id = number => number.toString(16).padStart(24, '0');
const term = { id: id(1), termCode: 'W2026', season: 'Winter', year: 2026 };
const otherTerm = { id: id(2), termCode: 'S2027', season: 'Summer', year: 2027 };
const period = (number, type, academicTerm = term) => ({ id: id(number), term: academicTerm, type,
  startDate: '2027-01-10', endDate: '2027-01-21', defaultDuration: type === 'Final' ? 180 : 120, version: 0 });
const midterm = period(10, 'Midterm'), final = period(11, 'Final'), summer = period(12, 'Midterm', otherTerm);
const courses = [3, 5, 0, 1, 2, 0, 1].map((registrations, index) => ({ id: id(100 + index), courseCode: `CSEN${100 + index}`,
  title: index === 2 ? 'Course with no enrolled students' : `Examination course ${index + 1}`,
  registrations, normalRegistrations: [2, 3, 0, 0, 1, 0, 1][index], advisingRegistrations: registrations - [2, 3, 0, 0, 1, 0, 1][index],
  conflictDegree: 0, sharedStudentWeight: 0 }));
const snapshot = (selected, rows, edges, totals = {}) => ({ period: selected, courses: rows, conflictEdges: edges,
  totals: { courses: rows.length, publishedCourses: rows.length + 1, exemptCourses: 1, confirmedStudents: 10,
    studentsWithExams: 8, normalStudents: 5, advisingStudents: 3, registrations: rows.reduce((sum, row) => sum + row.registrations, 0),
    conflictPairs: edges.length, ...totals }, retrievedAt: '2026-12-08T10:00:00.000Z' });

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const output = path.resolve(__dirname, '../../.cache/exam-preparation');
    fs.mkdirSync(output, { recursive: true });
    let role = 'Coordinator', periods = [midterm, final, summer], refreshed = false, failSnapshot = false, holdFinal = false, releaseFinal;
    let dataReads = 0, configurationReads = 0;
    const errors = [], writes = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data = {}, status = 200;
      if (request.method() !== 'GET') writes.push(endpoint);
      if (endpoint === '/me') data = { profile: { id: 'viewer', role, fullName: 'Test Coordinator', email: 'viewer@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/courses') data = { courses: [] };
      else if (endpoint === '/academic-terms') data = { terms: [{ ...term, _id: term.id }] };
      else if (endpoint === '/pending-work-dashboard') data = { totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/exam-periods') { configurationReads++; status = 403; data = { message: 'Administrator only.' }; }
      else if (endpoint === '/exam-preparation/periods') data = { periods };
      else if (endpoint.startsWith('/exam-preparation/')) {
        dataReads++;
        if (failSnapshot) { status = 409; data = { message: 'An administrator must review unavailable course exemptions before examination preparation can continue.' }; }
        else if (endpoint.endsWith(midterm.id)) {
          const rows = courses.map(row => ({ ...row }));
          if (refreshed) for (const row of rows.slice(0, 2)) { row.registrations += 2; row.normalRegistrations += 2; }
          data = snapshot(midterm, rows, [
            { courseA: courses[0].id, courseB: courses[1].id, weight: refreshed ? 5 : 3 },
            { courseA: courses[0].id, courseB: courses[3].id, weight: 1 },
            { courseA: courses[1].id, courseB: courses[4].id, weight: 2 }
          ]);
        } else if (endpoint.endsWith(final.id)) {
          if (holdFinal) await new Promise(resolve => { releaseFinal = resolve; });
          data = snapshot(final, [{ ...courses[0], id: id(300), courseCode: 'FINAL201', title: 'Final period course' }], []);
        } else data = snapshot(summer, [{ ...courses[2], id: id(301), courseCode: 'SUMMER101', title: 'Summer course' }], [],
          { studentsWithExams: 0, normalStudents: 0, advisingStudents: 0 });
      }
      await route.fulfill({ status, json: data });
    });
    const url = (process.env.TEST_BASE_URL || 'http://127.0.0.1:5189') + '/?page=examPreparation';
    await page.goto(url);
    const screen = page.getByRole('region', { name: 'Examination preparation', exact: true });
    const courseTab = () => screen.getByRole('button', { name: /^Courses/ });
    const registrationSection = screen.locator('.exam-registrations');
    async function openRegistrations() {
      await registrationSection.waitFor();
      if (!await registrationSection.evaluate(node => node.open)) await registrationSection.locator('summary').click();
    }
    await openRegistrations();
    const pairTab = () => screen.getByRole('button', { name: /^Shared students/ });
    const row = code => screen.getByRole('listitem').filter({ hasText: code });
    await row('CSEN100').waitFor();
    assert.equal(await screen.getByRole('listitem').count(), 5);
    await row('CSEN102').getByText('0 confirmed', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Examination periods', exact: true }).count(), 0);
    await screen.getByRole('button', { name: 'Next', exact: true }).click();
    await row('CSEN106').waitFor();
    await screen.getByRole('searchbox', { name: 'Search examination courses', exact: true }).fill('CSEN102');
    assert.equal(await screen.getByRole('listitem').count(), 1);
    await row('CSEN102').getByText('0 confirmed', { exact: true }).waitFor();
    await screen.getByRole('searchbox', { name: 'Search examination courses', exact: true }).fill('');
    await page.screenshot({ path: path.join(output, 'courses-desktop.png'), animations: 'disabled' });
    await pairTab().click();
    await row('CSEN100 ↔ CSEN101').getByText('3 shared', { exact: true }).waitFor();
    await screen.getByRole('searchbox', { name: 'Search course pairs', exact: true }).fill('CSEN100');
    assert.equal(await screen.getByRole('listitem').count(), 2);
    await screen.getByRole('searchbox', { name: 'Search course pairs', exact: true }).fill('');
    await page.screenshot({ path: path.join(output, 'pairs-desktop.png'), animations: 'disabled' });
    refreshed = true;
    await screen.getByRole('button', { name: 'Refresh registrations', exact: true }).click();
    await row('CSEN100 ↔ CSEN101').getByText('5 shared', { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(output, 'mobile.png'), animations: 'disabled' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({ width: 1440, height: 1000 });

    holdFinal = true;
    const finalRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(final.id));
    await screen.getByRole('combobox', { name: 'Examination period', exact: true }).selectOption(final.id);
    await finalRequest;
    await screen.getByRole('combobox', { name: 'Academic term', exact: true }).selectOption(otherTerm.id);
    await openRegistrations();
    await courseTab().click();
    await row('SUMMER101').waitFor();
    const finalResponse = page.waitForResponse(response => new URL(response.url()).pathname.endsWith(final.id));
    releaseFinal();
    await finalResponse;
    await row('SUMMER101').waitFor();
    assert.equal(await row('FINAL201').count(), 0, 'late responses cannot overwrite the selected term');
    await pairTab().click();
    await screen.getByText('No courses share students', { exact: true }).waitFor();
    failSnapshot = true;
    await screen.getByRole('button', { name: 'Refresh registrations', exact: true }).click();
    await screen.getByRole('alert').filter({ hasText: 'administrator must review' }).waitFor();
    assert.equal(await screen.getByRole('listitem').count(), 0);
    failSnapshot = false;
    await screen.getByRole('button', { name: 'Retry', exact: true }).click();
    await openRegistrations();
    await pairTab().click();
    await screen.getByText('No courses share students', { exact: true }).waitFor();

    const before = dataReads;
    role = 'Administrator';
    await page.goto(url);
    await page.getByRole('heading', { name: /Welcome, Test/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Exam preparation', exact: true }).count(), 0);
    assert.equal(dataReads, before);
    role = 'Coordinator'; periods = [];
    await page.goto(url);
    await screen.getByText('Ask an Administrator to configure an examination period.', { exact: true }).waitFor();
    assert.equal(dataReads, before);
    assert.equal(configurationReads, 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log('Exam preparation UI passed: Coordinator navigation, term/period selection, zero-enrollment courses, pagination, search, shared counts, refresh, late responses, empty/error states and responsive layout.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
