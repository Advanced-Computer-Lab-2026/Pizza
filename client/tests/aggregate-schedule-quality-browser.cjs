// Isolated UI responses. Application results always come from real persisted
// assessments. Test grades are computed by the existing deterministic scorer.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { scoreSchedule } = require('../../server/services/qualityScoring');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const terms = [
      { _id: '222222222222222222222222', termCode: 'W2026', year: 2026, season: 'Winter' },
      { _id: '444444444444444444444444', termCode: 'S2027', year: 2027, season: 'Spring' }
    ];
    const policy = { version: 1, threshold: 80, publishedAt: '2026-11-01T10:00:00Z',
      weights: { preferenceSatisfaction: 0, idleGaps: 1, dailyWorkloadBalance: 0, campusDays: 0, compactness: 0 }, targets: { idleGaps: 120 } };
    const advisor = { id: '333333333333333333333333', fullName: 'Assigned Advisor', kind: 'Advisor' };
    const configurations = [
      { major: 'CS', advisor, gap: 60, sourceType: 'AdvisingDraft', sourceId: '777777777777777777777777', studentId: '64-12345' },
      { major: 'ME', advisor: { id: null, fullName: null, kind: 'Unassigned' }, gap: 0, sourceType: 'AdvisingDraft', sourceId: '888888888888888888888888', studentId: '64-12346' },
      { major: 'CS', advisor: { id: null, fullName: null, kind: 'NotApplicable' }, gap: 30, sourceType: 'NormalTemplate', sourceId: '999999999999999999999999', semester: 3, groupNumber: 1 }
    ];
    const assessments = configurations.map((configuration, index) => {
      const minute = 600 + configuration.gap, time = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
      return { _id: String(index + 1).padStart(24, '0'), sourceType: configuration.sourceType,
        scheduleVersion: configuration.sourceType === 'AdvisingDraft' ? 3 : undefined,
        sourceUpdatedAt: '2026-11-01T10:00:00Z', createdAt: '2026-11-01T11:00:00Z', scheduleRevision: String(index + 1).repeat(64), policyVersion: 1,
        ...scoreSchedule([{ id: 'first', type: 'Lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:00', room: 'A1' },
          { id: 'second', type: 'Lecture', groupNumber: 1, day: 'Monday', startTime: time(minute), endTime: time(minute + 60), room: 'A1' }], [], policy) };
    });
    const sources = configurations.map((configuration, index) => ({ ...configuration, assessment: assessments[index] }));
    function summary(rows, stale) {
      const scores = stale ? [] : rows.map(row => row.assessment.overallScore);
      return { sourceCount: rows.length, assessedCount: scores.length, unassessedCount: rows.length - scores.length,
        averageScore: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 100) / 100 : null,
        lowCount: scores.filter(score => score < policy.threshold).length, excludedSourceCount: 0 };
    }
    function groups(by, stale) {
      const values = new Map();
      for (const row of sources) {
        const key = by === 'major' ? row.major : by === 'advisor' ? row.advisor.id || row.advisor.kind : row.major + ':' + (row.advisor.id || row.advisor.kind);
        if (!values.has(key)) values.set(key, { key, major: by === 'advisor' ? null : row.major, advisor: by === 'major' ? null : row.advisor, rows: [] });
        values.get(key).rows.push(row);
      }
      return [...values.values()].map(({ rows, ...group }) => ({ ...group, ...summary(rows, stale) }));
    }
    function response(term, pageNumber, stale) {
      const low = stale ? [] : sources.filter(row => row.assessment.overallScore < policy.threshold);
      return { term: { ...term, id: term._id }, policy: { version: stale ? 2 : 1, threshold: policy.threshold, publishedAt: policy.publishedAt },
        summary: summary(sources, stale), groups: { major: groups('major', stale), advisor: groups('advisor', stale), majorAdvisor: groups('majorAdvisor', stale) },
        lowScoring: low.slice(pageNumber - 1, pageNumber).map(row => ({ ...row, currentVersion: row.sourceType === 'AdvisingDraft' ? 4 : undefined,
          currentUpdatedAt: '2026-11-02T10:00:00Z', assessment: { id: row.assessment._id, score: row.assessment.overallScore,
            policyVersion: 1, scheduleRevision: row.assessment.scheduleRevision, scheduleVersion: row.assessment.scheduleVersion,
            sourceUpdatedAt: row.assessment.sourceUpdatedAt, assessedAt: row.assessment.createdAt, issueCount: row.assessment.issues.length } })),
        page: pageNumber, hasMore: low.length > pageNumber, generatedAt: new Date().toISOString() };
    }
    let failTerms = true, failResults = true, failDetail = true, stale = false, role = 'Coordinator';
    const reads = [], writes = [], errors = [], unexpected = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url()), endpoint = url.pathname.replace('/api', '');
      if (request.method() !== 'GET') writes.push({ endpoint, method: request.method() });
      let data;
      if (endpoint === '/me') data = { profile: { id: advisor.id, role, fullName: role, email: role === 'Student' ? 'student@student.guc.edu.eg' : 'staff@guc.edu.eg',
        ...(role === 'Student' ? { student: { studentType: 'Normal', studentId: '64-12345' } } : {}) } };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/students/filter-options') data = {};
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/pending-work-dashboard') data = { term: terms[0], totals: { students: 0, requests: 0 }, studentGroups: [], requestGroups: [] };
      else if (endpoint === '/submitted-graduation-plans') data = { plans: [], hasMore: false };
      else if (endpoint === '/schedules/me') data = { term: terms[0], student: { fullName: 'Student', studentId: '64-12345', studentType: 'Normal' }, schedule: null, message: 'Schedule unavailable.' };
      else if (endpoint === '/schedule-templates/terms') {
        if (failTerms) return route.fulfill({ status: 500, json: { message: 'Quality terms temporarily unavailable.' } });
        data = { terms };
      } else if (endpoint === '/quality-results') {
        reads.push(url.searchParams);
        if (failResults) return route.fulfill({ status: 500, json: { message: 'Aggregate results temporarily unavailable.' } });
        if (url.searchParams.get('term') === terms[1]._id) return route.fulfill({ status: 409, json: { message: 'Publish a quality policy for this academic term before viewing aggregate results.' } });
        data = response(terms[0], Number(url.searchParams.get('page')), stale);
      } else if (endpoint.includes('/quality-assessments/') && endpoint.includes('/assessments/')) {
        if (failDetail) return route.fulfill({ status: 500, json: { message: 'Recorded assessment temporarily unavailable.' } });
        data = { assessment: assessments.find(record => record._id === endpoint.split('/').at(-1)) };
      } else { unexpected.push(endpoint); return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } }); }
      return route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:5181');
    await page.getByText('Aggregate schedule quality', { exact: true }).click();
    await page.getByText('Quality terms temporarily unavailable.', { exact: true }).waitFor();
    failTerms = false;
    await page.getByRole('button', { name: 'Retry quality terms', exact: true }).click();
    await page.getByLabel('Quality results academic term').selectOption(terms[0]._id);
    await page.getByText('Aggregate results temporarily unavailable.', { exact: true }).waitFor();
    failResults = false;
    await page.getByRole('button', { name: 'Refresh quality results', exact: true }).click();
    const grouped = page.getByRole('region', { name: 'Grouped quality results', exact: true });
    await grouped.waitFor();
    assert.equal(await grouped.getByRole('row').count(), 4);
    assert.ok((await grouped.innerText()).includes('Not applicable (template)'));
    const beforeGroupingReads = reads.length;
    await page.getByLabel('Group quality results by').selectOption('major');
    assert.equal(await grouped.getByRole('row').count(), 3);
    const cs = groups('major', false).find(row => row.major === 'CS');
    assert.ok((await grouped.getByRole('row').filter({ has: page.getByRole('cell', { name: 'CS', exact: true }) }).innerText()).includes(`${cs.averageScore}/100`));
    await page.getByLabel('Group quality results by').selectOption('advisor');
    assert.equal(await grouped.getByRole('columnheader', { name: 'Major', exact: true }).count(), 0);
    assert.ok((await grouped.innerText()).includes('Unassigned'));
    assert.equal(reads.length, beforeGroupingReads);
    const low = page.getByRole('region', { name: 'Low-scoring schedule results', exact: true });
    await low.getByRole('button', { name: 'Inspect assessment', exact: true }).click();
    await page.getByText('Recorded assessment temporarily unavailable.', { exact: true }).waitFor();
    failDetail = false;
    await page.getByRole('button', { name: 'Retry assessment details', exact: true }).click();
    await page.getByRole('region', { name: 'Assessment details', exact: true }).getByRole('heading', { name: `Overall quality score: ${assessments[0].overallScore}/100`, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Next quality results', exact: true }).click();
    await low.getByRole('row').filter({ hasText: 'Normal template · Semester 3 · Group 1' }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Low-scoring assessment details', exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Previous quality results', exact: true }).click();
    await low.getByRole('row').filter({ hasText: 'Advising student 64-12345' }).waitFor();
    assert.equal(await page.getByRole('region', { name: 'Low-scoring assessment details', exact: true }).count(), 0);
    const output = path.resolve('../.cache/requirement-172'); fs.mkdirSync(output, { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await grouped.evaluate(element => { element.scrollLeft = element.scrollWidth; return element.scrollLeft > 0; }));
    assert.ok(await low.evaluate(element => { element.scrollLeft = element.scrollWidth; return element.scrollLeft > 0; }));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    await page.getByLabel('Quality results academic term').selectOption(terms[1]._id);
    await page.getByText('Publish a quality policy for this academic term before viewing aggregate results.', { exact: true }).waitFor();
    assert.equal(await grouped.count(), 0);
    await page.getByLabel('Quality results academic term').selectOption(terms[0]._id);
    await grouped.waitFor();
    stale = true;
    await page.getByRole('button', { name: 'Refresh quality results', exact: true }).click();
    await page.getByText('No current assessments are available to identify low-scoring schedules.', { exact: true }).waitFor();
    assert.ok((await grouped.innerText()).includes('Not assessed'));
    assert.equal(await low.count(), 0);
    role = 'Student';
    await page.reload();
    await page.getByRole('region', { name: 'Today’s schedule', exact: true }).waitFor();
    assert.equal(await page.getByText('Aggregate schedule quality', { exact: true }).count(), 0);
    assert.deepEqual(writes, []); assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
    console.log('Aggregate UI passed: term/policy handling, grouping, low schedules, pagination, inspection, retries, refresh invalidation, mobile scrolling and Coordinator-only visibility. No writes.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
