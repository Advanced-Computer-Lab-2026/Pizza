// Isolated browser responses only. Production reads the authenticated student's
// persisted assessments; test scores come from the real deterministic scorer.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scoreSchedule } = require('../../server/services/qualityScoring');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
  try {
    for (const type of ['Normal', 'Advising']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const term = { termCode: 'W2026', season: 'Winter', year: 2026 };
      const events = [{ id: 'meeting-1', courseCode: 'CS101', courseName: 'Course', type: 'Lecture', groupNumber: 1, room: 'A1', day: 'Monday', startTime: '09:00', endTime: '10:00' },
        { id: 'meeting-2', courseCode: 'CS101', courseName: 'Course', type: 'Lecture', groupNumber: 1, room: 'A1', day: 'Monday', startTime: '11:00', endTime: '12:00' }];
      const policy = { version: 1, threshold: 70,
        weights: { preferenceSatisfaction: 4, idleGaps: 1, dailyWorkloadBalance: 1, campusDays: 1, compactness: 1 },
        targets: { preferenceSatisfaction: 100, idleGaps: 120, dailyWorkloadBalance: 60, campusDays: 1, compactness: 100 } };
      const preferences = type === 'Advising' ? [{ type: 'PreferredDay', day: 'Monday' }] : [];
      const calculated = scoreSchedule(events, preferences, policy);
      const assessment = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', sourceType: type === 'Normal' ? 'NormalTemplate' : 'AdvisingDraft',
        ...(type === 'Advising' ? { scheduleVersion: 3 } : {}), scheduleRevision: 'b'.repeat(64),
        sourceUpdatedAt: '2026-11-03T10:00:00.000Z', createdAt: '2026-11-03T11:00:00.000Z', policyVersion: 1,
        overallScore: calculated.overallScore, issues: calculated.issues,
        metrics: calculated.metrics.filter(metric => metric.applicable),
        excludedMetrics: calculated.metrics.filter(metric => !metric.applicable).map(({ key, label, explanation }) => ({ key, label, explanation })) };
      let version = 4, updatedAt = '2026-11-04T10:00:00.000Z', mode = 'Current', firstRead = true;
      const reads = [], writes = [], unexpected = [], errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/api/**', async route => {
        const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.replace('/api', '');
        if (request.method() !== 'GET') writes.push({ endpoint, method: request.method() });
        let data;
        if (endpoint === '/me') data = { profile: { id: '333333333333333333333333', role: 'Student', fullName: `${type} Student`, email: 'student@student.guc.edu.eg',
          student: { studentType: type, studentId: '64-12345', currentSemester: 3 } } };
        else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
        else if (endpoint === '/calendar/google/status') data = { connected: false };
        else if (endpoint === '/schedules/me') data = { student: { fullName: `${type} Student`, studentId: '64-12345', studentType: type }, term,
          schedule: { status: 'Processed', version, updatedAt, isFinal: true, groupNumber: 1, events, issues: [], daysOff: ['Friday'], registeredCourses: { courses: [], totalCreditHours: 0 } } };
        else if (endpoint === '/my-schedule-quality') {
          reads.push(url.searchParams);
          assert.equal(url.searchParams.get('expectedVersion'), String(version));
          assert.equal(url.searchParams.get('expectedUpdatedAt'), updatedAt);
          assert.equal(url.searchParams.has('student'), false);
          if (firstRead) { firstRead = false; return route.fulfill({ status: 500, json: { message: 'Your quality assessment could not be loaded.' } }); }
          if (mode === 'Changed') {
            version = 5; updatedAt = '2026-11-05T10:00:00.000Z'; mode = 'Current';
            return route.fulfill({ status: 409, json: { message: 'Your schedule changed. Refresh your schedule before viewing its quality assessment.' } });
          }
          data = { state: mode, term, schedule: { version, updatedAt, status: 'Processed' }, publishedPolicyVersion: mode === 'HistoricalPolicy' ? 2 : 1,
            message: mode === 'HistoricalPolicy' ? 'This assessment matches your timetable but uses an earlier published policy. A new assessment is needed for the current policy.'
              : mode === 'NotAssessed' ? 'No quality assessment has been recorded for your current final timetable and preferences.'
                : 'The recorded assessment matches your final timetable and the current published quality policy.',
            certification: { supported: false, status: null, message: 'Certification status is not available in the portal yet. Contact your Coordinator for confirmation.' },
            assessment: mode === 'NotAssessed' ? null : assessment };
        } else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
        return route.fulfill({ json: data });
      });
      const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5180';
      await page.goto(base);
      const heading = page.getByRole('heading', { name: 'Schedule quality and certification', exact: true });
      await heading.waitFor();
      assert.equal(reads.length, 0);
      await heading.click();
      await page.getByText('Your quality assessment could not be loaded.', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Retry quality assessment', exact: true }).click();
      const quality = page.getByRole('region', { name: 'My quality assessment', exact: true });
      await quality.getByRole('heading', { name: `Overall quality score: ${calculated.overallScore}/100`, exact: true }).waitFor();
      await page.getByText('Certification status: Unavailable', { exact: true }).waitFor();
      assert.equal(await quality.getByRole('cell', { name: 'Preference satisfaction', exact: true }).count(), type === 'Advising' ? 1 : 0);
      assert.equal(await page.getByRole('button', { name: /Generate quality assessment|Publish policy|Compare assessments/ }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Schedule quality policy', exact: true }).count(), 0);
      mode = 'HistoricalPolicy';
      await page.getByRole('button', { name: 'Refresh quality assessment', exact: true }).click();
      await page.getByText('This assessment matches your timetable but uses an earlier published policy. A new assessment is needed for the current policy.', { exact: true }).waitFor();
      await page.getByText('Your final schedule version 4 · Published policy version 2', { exact: true }).waitFor();
      assert.ok((await quality.innerText()).includes('Policy version 1'));
      mode = 'NotAssessed';
      await page.getByRole('button', { name: 'Refresh quality assessment', exact: true }).click();
      await page.getByText('No quality assessment has been recorded for your current final timetable and preferences.', { exact: true }).waitFor();
      assert.equal(await quality.count(), 0);
      mode = 'Changed';
      await page.getByRole('button', { name: 'Refresh quality assessment', exact: true }).click();
      await page.getByRole('button', { name: 'Refresh schedule', exact: true }).click();
      await heading.waitFor();
      await heading.click();
      await quality.getByRole('heading', { name: `Overall quality score: ${calculated.overallScore}/100`, exact: true }).waitFor();
      await page.getByText('Your final schedule version 5 · Published policy version 1', { exact: true }).waitFor();
      const output = path.resolve('../.cache/requirement-171');
      fs.mkdirSync(output, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(output, `${type}-desktop.png`), fullPage: true, animations: 'disabled' });
      await page.setViewportSize({ width: 390, height: 844 });
      const table = quality.getByRole('region', { name: 'Quality metric scores', exact: true });
      assert.ok(await table.evaluate(element => { element.scrollLeft = element.scrollWidth; return element.scrollLeft > 0; }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(output, `${type}-mobile.png`), fullPage: true, animations: 'disabled' });
      if (type === 'Advising') {
        await page.goto(base + '/?page=weeklySchedule');
        await heading.click();
        await quality.getByRole('heading', { name: `Overall quality score: ${calculated.overallScore}/100`, exact: true }).waitFor();
      }
      assert.deepEqual(writes, []);
      assert.deepEqual(unexpected, []);
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('Both student roles passed: own read-only assessment, applicable metrics, policy history, honest certification availability, retries, schedule refresh and mobile tables. Advising weekly view passed. No writes.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
