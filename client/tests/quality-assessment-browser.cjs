// Isolated UI test only. Application scores always come from the real backend;
// this test derives its responses using the same deterministic scoring service.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { scoreSchedule } = require('../../server/services/qualityScoring');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const term = { _id: '222222222222222222222222', year: 2026, season: 'Winter', termCode: 'W2026' };
    const course = { _id: '111111111111111111111111', courseCode: 'CS101', title: 'Course', credits: 3 };
    const updatedAt = '2026-11-01T10:00:00.000Z';
    const events = [{ day: 'Monday', startTime: '09:00', endTime: '10:00', groupNumber: 1 }, { day: 'Monday', startTime: '11:00', endTime: '12:00', groupNumber: 1 }];
    const offering = { _id: '555555555555555555555555', isPublished: true, course,
      slots: [{ slotId: 'L1', type: 'Lecture', groupNumber: 1, meetings: events.map(event => ({ ...event, room: 'A1' })) }] };
    const template = { _id: '777777777777777777777777', term: term._id, major: 'CS', semester: 3, groupNumber: 1, status: 'Draft', updatedAt,
      courses: [{ course: course._id, offering: offering._id, lectureSlotId: 'L1' }] };
    const policy = { version: 2, threshold: 80,
      weights: { preferenceSatisfaction: 4, idleGaps: 1, dailyWorkloadBalance: 1, campusDays: 1, compactness: 1 },
      targets: { preferenceSatisfaction: 100, idleGaps: 120, dailyWorkloadBalance: 60, campusDays: 1, compactness: 100 } };
    const score = scoreSchedule(events, [], policy);
    const writes = [], unexpected = [], errors = [];
    let fail = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data;
      if (endpoint === '/me') data = { profile: { id: '333333333333333333333333', role: 'Coordinator', fullName: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/students/filter-options') data = {};
      else if (endpoint === '/students') data = { students: [] };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/schedule-templates/terms') data = { terms: [term] };
      else if (endpoint === '/schedule-templates/published-offerings') data = { offerings: [offering] };
      else if (endpoint === '/schedule-templates') data = { templates: [template] };
      else if (endpoint === '/quality-assessments/templates/' + template._id && request.method() === 'POST') {
        writes.push({ endpoint, body: request.postDataJSON() });
        if (fail) return route.fulfill({ status: 409, json: { message: 'Complete the saved schedule and resolve validation issues before assessing it.', errors: ['Assigned meetings overlap.'] } });
        data = { message: 'Schedule quality assessment generated and saved.', assessment: {
          ...score, sourceType: 'NormalTemplate', sourceUpdatedAt: updatedAt, policyVersion: policy.version, createdAt: new Date().toISOString()
        } };
      } else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
      return route.fulfill({ json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5178') + '/?page=standardSchedules');
    await page.getByLabel('Academic year and term').selectOption(term._id);
    await page.getByRole('combobox', { name: /^Schedule template/ }).selectOption(template._id);
    await page.getByText('Schedule quality assessment', { exact: true }).click();
    const generate = page.getByRole('button', { name: 'Generate quality assessment', exact: true });
    await generate.click();
    await page.getByRole('heading', { name: `Overall quality score: ${score.overallScore}/100`, exact: true }).waitFor();
    assert.deepEqual(writes[0].body, { expectedUpdatedAt: updatedAt });
    const scores = page.getByRole('region', { name: 'Quality metric scores', exact: true });
    assert.equal(await scores.getByText('Excluded', { exact: true }).count(), 1);
    assert.equal(await scores.getByRole('meter').count(), 4);
    const idle = score.metrics.find(metric => metric.key === 'idleGaps');
    assert.equal(await scores.getByRole('meter', { name: 'Idle gaps score', exact: true }).getAttribute('aria-valuenow'), String(idle.score));
    await page.getByText('Saved template from', { exact: false }).waitFor();
    await page.getByLabel('Major', { exact: true }).fill('MET');
    assert.ok(await generate.isDisabled());
    assert.equal(await page.getByRole('region', { name: 'Generated quality assessment', exact: true }).count(), 0);
    await page.getByLabel('Major', { exact: true }).fill('CS');
    assert.ok(await generate.isEnabled());
    const output = path.resolve('../.cache/requirement-169');
    fs.mkdirSync(output, { recursive: true });
    const dismiss = page.getByRole('button', { name: 'Dismiss message', exact: true });
    while (await dismiss.count()) await dismiss.first().click();
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await scores.evaluate(element => element.scrollWidth <= element.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    fail = true;
    await generate.click();
    await page.getByRole('listitem').filter({ hasText: 'Assigned meetings overlap.' }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Generated quality assessment', exact: true }).count(), 0);
    assert.equal(writes.length, 2);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    const advisorPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const studentId = '444444444444444444444444', advisorId = '333333333333333333333333';
    let assigned = true;
    const advisorWrites = [];
    advisorPage.on('pageerror', error => errors.push(error.message));
    const preferences = [{ type: 'DesiredDayOff', day: 'Monday' }];
    const advisorScore = scoreSchedule(events, preferences, policy);
    await advisorPage.route('**/api/**', async route => {
      const request = route.request(), endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data;
      if (endpoint === '/me') data = { profile: { id: advisorId, role: 'Advisor', fullName: 'Advisor', email: 'advisor@guc.edu.eg' } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/advising-chat/unread-count') data = { unreadCount: 0 };
      else if (endpoint.endsWith('/advising-summary')) data = { allowed: 34, approvedHours: 0, reasons: [], workflowStatus: 'Draft', bachelorEligible: false, mandatory: [], mandatoryCourses: [] };
      else if (endpoint.endsWith('/extra-hours/options')) data = { courses: [], probation: true };
      else if (endpoint.endsWith('/draft-options')) data = { offerings: [{ ...offering, slots: offering.slots.map(slot => ({ ...slot, assignedCount: 1, maxCapacity: 20 })) }] };
      else if (endpoint.endsWith('/draft')) data = {
        student: { _id: studentId, studentId: '64-12345', major: 'CS', currentSemester: 3, assignedAdvisor: { _id: assigned ? advisorId : course._id } },
        term, preferences: { items: preferences },
        schedule: { _id: template._id, status: 'Draft', version: 3, courses: [{ course, offering, lectureSlotId: 'L1' }] }
      };
      else if (endpoint === '/quality-assessments/advising/' + template._id && request.method() === 'POST') {
        advisorWrites.push(request.postDataJSON());
        data = { message: 'Schedule quality assessment generated and saved.', assessment: { ...advisorScore, scheduleVersion: 3, policyVersion: 2, createdAt: new Date().toISOString() } };
      } else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
      return route.fulfill({ json: data });
    });
    const advisorUrl = (process.env.TEST_BASE_URL || 'http://127.0.0.1:5178') + '/?page=advisingDraft&student=' + studentId;
    await advisorPage.goto(advisorUrl);
    await advisorPage.getByText('Schedule quality assessment', { exact: true }).click();
    await advisorPage.getByRole('button', { name: 'Generate quality assessment', exact: true }).click();
    await advisorPage.getByRole('heading', { name: `Overall quality score: ${advisorScore.overallScore}/100`, exact: true }).waitFor();
    assert.deepEqual(advisorWrites, [{ expectedVersion: 3 }]);
    const advisorReport = advisorPage.getByRole('region', { name: 'Generated quality assessment', exact: true });
    await advisorReport.getByText('Saved schedule version 3', { exact: true }).waitFor();
    await advisorReport.getByText('Policy version 2', { exact: true }).waitFor();
    await advisorPage.screenshot({ path: path.join(output, 'advising.png'), fullPage: true, animations: 'disabled' });
    assigned = false;
    await advisorPage.reload();
    await advisorPage.getByRole('heading', { name: 'Draft courses', exact: true }).waitFor();
    assert.equal(await advisorPage.getByText('Schedule quality assessment', { exact: true }).count(), 0);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    console.log('Assessment UI passed: templates, assigned Advisor drafts, saved revisions, scores, exclusions, unsaved edits, validation errors, mobile scrolling and no scheduling writes.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
