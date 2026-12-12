// Isolated test responses only. Production reads persisted Requirement 169 records.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scoreSchedule } = require('../../server/services/qualityScoring');
const { comparisonOf } = require('../../server/services/qualityAssessmentHistory');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const sourceId = '777777777777777777777777', advisorId = '333333333333333333333333', studentId = '444444444444444444444444';
    const term = { _id: '222222222222222222222222', year: 2026, season: 'Winter', termCode: 'W2026' };
    const course = { _id: '111111111111111111111111', courseCode: 'CS101', title: 'Course', credits: 3 };
    const events = [{ day: 'Monday', startTime: '09:00', endTime: '10:00', groupNumber: 1 }, { day: 'Monday', startTime: '11:00', endTime: '12:00', groupNumber: 1 }];
    const policy = { version: 1, threshold: 80,
      weights: { preferenceSatisfaction: 1, idleGaps: 1, dailyWorkloadBalance: 1, campusDays: 1, compactness: 1 },
      targets: { preferenceSatisfaction: 100, idleGaps: 120, dailyWorkloadBalance: 60, campusDays: 1, compactness: 100 } };
    const records = [1, 2, 3].map(index => ({
      _id: String(index).padStart(24, '0'), template: sourceId, term: term._id, sourceType: 'NormalTemplate',
      scheduleRevision: String(index).repeat(64), policy: '666666666666666666666666', policyVersion: index === 3 ? 2 : 1,
      sourceUpdatedAt: `2026-11-0${index}T09:00:00.000Z`, createdAt: `2026-11-0${index}T10:00:00.000Z`,
      ...scoreSchedule(index === 2 ? [events[0], { ...events[1], startTime: '10:00', endTime: '11:00' }] : events, [], policy)
    }));
    const original = JSON.stringify(records), writes = [], errors = [], unexpected = [];
    const offering = { _id: '555555555555555555555555', isPublished: true, course,
      slots: [{ slotId: 'L1', type: 'Lecture', groupNumber: 1, assignedCount: 1, maxCapacity: 20, meetings: events.map(event => ({ ...event, room: 'A1' })) }] };
    const template = { _id: sourceId, term: term._id, major: 'CS', semester: 3, groupNumber: 1, status: 'Draft', updatedAt: records[2].sourceUpdatedAt,
      courses: [{ course: course._id, offering: offering._id, lectureSlotId: 'L1' }] };
    let failList = true, failDetail = true, failCompare = true;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.replace('/api', '');
      if (request.method() !== 'GET') writes.push({ endpoint, method: request.method() });
      let data;
      if (endpoint === '/me') data = { profile: { id: advisorId, role: 'Coordinator', fullName: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/students/filter-options') data = {};
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/schedule-templates/terms') data = { terms: [term] };
      else if (endpoint === '/schedule-templates/published-offerings') data = { offerings: [offering] };
      else if (endpoint === '/schedule-templates') data = { templates: [template] };
      else if (endpoint === '/quality-assessments/templates/' + sourceId) {
        if (failList) { failList = false; return route.fulfill({ status: 500, json: { message: 'History temporarily unavailable.' } }); }
        const pageNumber = Number(url.searchParams.get('page'));
        data = { assessments: pageNumber === 1 ? [records[2], records[1]] : [records[0]], page: pageNumber, hasMore: pageNumber === 1 };
      } else if (endpoint.includes('/assessments/')) {
        if (failDetail) { failDetail = false; return route.fulfill({ status: 500, json: { message: 'Details temporarily unavailable.' } }); }
        data = { assessment: records.find(row => row._id === endpoint.split('/').at(-1)) };
      } else if (endpoint.endsWith('/compare')) {
        if (failCompare) { failCompare = false; return route.fulfill({ status: 500, json: { message: 'Comparison temporarily unavailable.' } }); }
        data = { comparison: comparisonOf(records.find(row => row._id === url.searchParams.get('before')), records.find(row => row._id === url.searchParams.get('after'))) };
      } else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
      return route.fulfill({ json: data });
    });
    const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5179';
    await page.goto(base + '/?page=standardSchedules');
    await page.getByLabel('Academic year and term').selectOption(term._id);
    await page.getByRole('combobox', { name: /^Schedule template/ }).selectOption(sourceId);
    await page.getByText('Schedule quality assessment', { exact: true }).click();
    await page.getByText('Assessment history and comparison', { exact: true }).click();
    await page.getByText('History temporarily unavailable.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Refresh assessment history', exact: true }).click();
    const table = page.getByRole('region', { name: 'Recorded assessment history', exact: true });
    const inspect = () => table.getByRole('button', { name: /^Inspect assessment/ });
    await inspect().nth(1).click();
    await page.getByText('Details temporarily unavailable.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Retry assessment details', exact: true }).click();
    const detail = page.getByRole('region', { name: 'Historical assessment details', exact: true });
    await detail.getByRole('heading', { name: 'Overall quality score: ' + records[1].overallScore + '/100', exact: true }).waitFor();
    await detail.getByText('No quality issues were identified for the weighted metrics.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Next assessments', exact: true }).click();
    const useBefore = table.getByRole('button', { name: /^Use as before:/ });
    await useBefore.click();
    assert.equal(await useBefore.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Previous assessments', exact: true }).click();
    await table.getByRole('button', { name: /^Use as after:/ }).nth(1).click();
    const compareButton = page.getByRole('button', { name: 'Compare assessments', exact: true });
    await compareButton.click();
    await page.getByText('Comparison temporarily unavailable.', { exact: true }).waitFor();
    await compareButton.click();
    const comparison = page.getByRole('region', { name: 'Assessment comparison', exact: true });
    const compareTable = comparison.getByRole('region', { name: 'Quality score comparison', exact: true });
    const expected = comparisonOf(records[0], records[1]);
    await compareTable.getByRole('row').filter({ hasText: 'Overall quality' }).getByText(`+${expected.overall.delta} points · Improved`, { exact: true }).waitFor();
    assert.ok((await compareTable.innerText()).includes('Unavailable (excluded in one or both assessments)'));
    await comparison.getByText('Before assessment explanations and concerns', { exact: true }).click();
    await page.getByRole('region', { name: 'Before assessment details', exact: true }).getByText(records[0].metrics[1].explanation, { exact: true }).waitFor();
    // Inspection and comparison remain usable while current schedule edits are unsaved.
    await page.getByLabel('Major', { exact: true }).fill('MET');
    assert.ok(await page.getByRole('button', { name: 'Generate quality assessment', exact: true }).isDisabled());
    assert.equal(await comparison.count(), 1);
    await page.getByLabel('Major', { exact: true }).fill('CS');
    // Keep the previous selected after assessment as the new before; compare the decrease.
    await table.getByRole('button', { name: /^Use as before:/ }).nth(1).click();
    await table.getByRole('button', { name: /^Use as after:/ }).nth(0).click();
    await compareButton.click();
    await comparison.getByText('Policy versions differ. Score changes may reflect different policy settings as well as schedule edits.', { exact: true }).waitFor();
    const decrease = comparisonOf(records[1], records[2]);
    await compareTable.getByRole('row').filter({ hasText: 'Overall quality' }).getByText(`${decrease.overall.delta} points · Decreased`, { exact: true }).waitFor();
    const scoreFill = comparison.locator('.quality-comparison-totals .quality-meter > span').first();
    const scoreAnimation = () => scoreFill.evaluate(element => getComputedStyle(element).animationName);
    assert.equal(await scoreAnimation(), 'quality-score-fill');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await scoreAnimation(), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const output = path.resolve('../.cache/requirement-170');
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await compareTable.evaluate(element => { element.scrollLeft = element.scrollWidth; return element.scrollLeft > 0; }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    // A browser reload still retrieves the original persisted history.
    await page.reload();
    await page.getByLabel('Academic year and term').selectOption(term._id);
    await page.getByRole('combobox', { name: /^Schedule template/ }).selectOption(sourceId);
    await page.getByText('Schedule quality assessment', { exact: true }).click();
    await page.getByText('Assessment history and comparison', { exact: true }).click();
    await table.getByRole('button', { name: /^Inspect assessment/ }).nth(1).waitFor();
    assert.equal(JSON.stringify(records), original);
    assert.deepEqual(writes, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);

    const advisor = await browser.newPage();
    let assigned = true;
    advisor.on('pageerror', error => errors.push(error.message));
    await advisor.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      if (request.method() !== 'GET') writes.push({ endpoint, method: request.method() });
      let data;
      if (endpoint === '/me') data = { profile: { id: advisorId, role: 'Advisor', fullName: 'Advisor', email: 'advisor@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/advising-chat/unread-count') data = { unreadCount: 0 };
      else if (endpoint.endsWith('/advising-summary')) data = { allowed: 34, approvedHours: 0, reasons: [], workflowStatus: 'Processed', bachelorEligible: false, mandatory: [], mandatoryCourses: [] };
      else if (endpoint.endsWith('/draft-options')) data = { offerings: [offering] };
      else if (endpoint.endsWith('/draft')) data = { student: { _id: studentId, studentId: '64-12345', major: 'CS', currentSemester: 3, assignedAdvisor: { _id: assigned ? advisorId : course._id } }, term, preferences: { items: [] },
        schedule: { _id: sourceId, status: 'Processed', version: 10, courses: [{ course, offering, lectureSlotId: 'L1' }] } };
      else if (endpoint === '/quality-assessments/advising/' + sourceId) data = { assessments: records.map((row, index) => ({ ...row, scheduleVersion: index + 1 })), page: 1, hasMore: false };
      else if (endpoint.includes('/assessments/')) data = { assessment: { ...records[0], scheduleVersion: 1 } };
      else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
      return route.fulfill({ json: data });
    });
    await advisor.goto(base + '/?page=advisingDraft&student=' + studentId);
    await advisor.getByText('Schedule quality assessment', { exact: true }).click();
    assert.ok(await advisor.getByRole('button', { name: 'Generate quality assessment', exact: true }).isDisabled());
    await advisor.getByText('Assessment history and comparison', { exact: true }).click();
    await advisor.getByRole('button', { name: /^Inspect assessment/ }).nth(0).click();
    const advisorReport = advisor.getByRole('region', { name: 'Historical assessment details', exact: true });
    await advisorReport.getByText('Saved schedule version 1', { exact: true }).waitFor();
    await advisorReport.getByText('Policy version 1', { exact: true }).waitFor();
    assigned = false;
    await advisor.reload();
    await advisor.getByRole('heading', { name: 'Draft courses', exact: true }).waitFor();
    assert.equal(await advisor.getByText('Schedule quality assessment', { exact: true }).count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('History UI passed: inspection, pagination, retries, comparison increases/decreases/exclusions, policy versions, reload, unsaved edits, processed Advisor history and mobile scrolling. No writes.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
