// Isolated browser fixtures: no request reaches the live application database.
// NODE_PATH must point to the bundled runtime's node_modules.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ids = { source: '111111111111111111111111', target: '222222222222222222222222', course: '333333333333333333333333' };
const terms = [
  { _id: ids.target, year: 2028, season: 'Winter', termCode: 'TEST2028EDITED', termStart: '2028-01-01' },
  { _id: ids.source, year: 2026, season: 'Winter', termCode: 'W2026', termStart: '2026-09-01' },
  { _id: '999999999999999999999999', year: 2024, season: 'Summer', termCode: 'SU2024', termStart: '2024-07-01' }
];
const staff = { _id: '555555555555555555555555', fullName: 'Dr. Sarah Smith', email: 'sarah.smith@guc.edu.eg' };
const course = { _id: ids.course, courseCode: 'CSEN501', title: 'Database I', credits: 6 };
const structure = { _id: 'source-a', course, term: ids.source, instructors: [staff], eligibleGroups: [{ major: 'CS', semester: 5 }],
  slots: [{ slotId: 'lecture', type: 'Lecture', groupNumber: 1, maxCapacity: 30, assignedCount: 12,
    meetings: [{ day: 'Saturday', startTime: '08:00', endTime: '10:00', room: 'C7.301', instructor: staff }] }] };
const existing = { _id: 'existing-b', course: { _id: 'course-b', courseCode: 'CSEN502', title: 'Theory of Computation' },
  term: terms[0], isPublished: true, instructors: [staff], eligibleGroups: [{ major: 'CS', semester: 5 }], slots: [] };
const conflict = { type: 'Room', resource: 'C7.301', day: 'Saturday', startTime: '08:00', endTime: '10:00', group: 'Lecture 1', withCourse: 'CSEN502', withGroup: 'Lecture 1' };
const base = { source: terms[1], target: terms[0], previewToken: 'a'.repeat(64), message: 'Duplication preview ready. No drafts have been created.', summary: { total: 2, toCopy: 1, skipped: 1, withConflicts: 1 },
  rows: [{ sourceOfferingId: 'source-a', course, action: 'Copy', structure, conflicts: [conflict] },
    { sourceOfferingId: 'source-b', course: existing.course, action: 'Skip', existingOfferingId: existing._id, structure: existing, conflicts: [] }] };
const unavailableRow = { sourceOfferingId: 'deleted-course-offering', course: { _id: null, courseCode: 'Unavailable catalogue course', title: 'Source offering requires attention' },
  action: 'Unavailable', structure: { ...structure, course: null }, conflicts: [], issue: 'The source offering refers to a catalogue course that no longer exists. This offering will not be copied.' };

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  const output = path.resolve('../.cache/req24'); fs.mkdirSync(output, { recursive: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    const errors = []; const writes = []; let mode = 'normal'; let copied = false; let lastPreview = base;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); const url = new URL(request.url()); const endpoint = url.pathname.replace('/api', ''); let data = {};
      if (endpoint === '/me') data = { profile: { id: 'admin', fullName: 'Admin User', role: 'Administrator', email: 'admin@guc.edu.eg' } };
      else if (endpoint === '/academic-terms') data = { terms };
      else if (endpoint === '/courses') data = { courses: [course] };
      else if (endpoint === '/course-offerings/duplicate/preview') {
        assert.deepEqual(request.postDataJSON(), { sourceTerm: ids.source, targetTerm: ids.target });
        data = mode === 'empty' ? { ...base, rows: [], summary: { total: 0, toCopy: 0, skipped: 0, withConflicts: 0 } }
          : mode === 'skip' ? { ...base, rows: [base.rows[1]], summary: { total: 1, toCopy: 0, skipped: 1, withConflicts: 0 } }
          : mode === 'unavailable' ? { ...base, rows: [...base.rows, unavailableRow], summary: { ...base.summary, total: 3, unavailable: 1 } }
          : mode === 'allUnavailable' ? { ...base, rows: [unavailableRow], summary: { total: 1, toCopy: 0, skipped: 0, withConflicts: 0, unavailable: 1 } } : base;
        lastPreview = data;
      } else if (endpoint === '/course-offerings/duplicate') {
        assert.deepEqual(request.postDataJSON(), { sourceTerm: ids.source, targetTerm: ids.target, previewToken: base.previewToken });
        writes.push(request.postDataJSON());
        if (mode === 'stale') return route.fulfill({ status: 409, json: { message: 'The source or target changed since the preview. Refresh the preview before duplicating.' } });
        await new Promise(resolve => setTimeout(resolve, 250)); copied = true;
        data = { ...lastPreview, summary: { ...lastPreview.summary, copied: 1 }, message: 'Offerings duplicated as unpublished drafts. Review conflicts and publish each offering before scheduling.' };
      } else if (endpoint === '/course-offerings') data = { offerings: copied ? [existing, { ...structure, _id: 'copied-a', term: terms[0], isPublished: false }] : [existing] };
      else if (endpoint.startsWith('/course-offerings/copied-a')) data = { offering: { ...structure, _id: 'copied-a', term: terms[0], isPublished: false } };
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      await route.fulfill({ json: data });
    });
    await page.goto(process.env.TEST_BASE_URL || 'http://localhost:5174');
    await page.getByRole('button', { name: 'Course catalogue', exact: true }).first().click();
    await page.getByRole('button', { name: 'View course offerings', exact: true }).click();
    await page.getByLabel('Academic year and term').selectOption(ids.target);
    await page.getByRole('button', { name: 'Duplicate course offerings', exact: true }).click();
    await page.getByRole('heading', { name: 'Duplicate course offerings', exact: true }).waitFor();
    assert(await page.getByRole('button', { name: 'Preview duplication', exact: true }).isDisabled());
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await page.getByLabel('Academic year and term').inputValue(), ids.target);
    assert.equal(writes.length, 0);
    await page.getByRole('button', { name: 'Duplicate course offerings', exact: true }).click();
    await page.getByLabel('Source academic year').selectOption('2026');
    await page.getByLabel('Source season').selectOption('Winter');
    await page.getByText('Selected source:').filter({ hasText: '2026 Winter (W2026)' }).waitFor();
    const preview = async () => { await page.getByRole('button', { name: /Preview duplication|Refresh preview/ }).click(); await page.getByRole('heading', { name: 'Review the duplication preview' }).waitFor(); };
    mode = 'empty'; await preview(); assert(await page.getByRole('button', { name: 'Create 0 unpublished drafts' }).isDisabled());
    await page.getByText('The source term has no course offerings. Choose another source.').waitFor();
    mode = 'skip'; await preview(); assert(await page.getByRole('button', { name: 'Create 0 unpublished drafts' }).isDisabled());
    mode = 'allUnavailable'; await preview(); assert(await page.getByRole('button', { name: 'Create 0 unpublished drafts' }).isDisabled());
    await page.getByText('No source offerings are available to copy.', { exact: false }).waitFor();
    mode = 'unavailable'; await preview(); await page.getByText('Room conflict:', { exact: false }).waitFor();
    await page.getByText('Unavailable · excluded', { exact: true }).waitFor();
    await page.getByText('Source offering ID:', { exact: false }).waitFor();
    assert(await page.getByRole('button', { name: 'Create 1 unpublished draft' }).isEnabled());
    await page.getByText('Review groups and copied capacities', { exact: true }).click();
    const row = page.getByRole('region', { name: 'CSEN501 group details' }).getByRole('row').nth(1);
    assert.deepEqual((await row.getByRole('cell').allTextContents()).slice(-3), ['30', '0', '30']);
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    await page.screenshot({ path: path.join(output, 'desktop-preview.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(300, 20);
    await page.waitForFunction(() => document.querySelector('#workspace-navigation').getBoundingClientRect().width <= 65);
    await page.screenshot({ path: path.join(output, 'mobile-preview.png'), animations: 'disabled' });
    await page.locator('.duplication-report').screenshot({ path: path.join(output, 'mobile-report.png'), animations: 'disabled' });
    const overflow = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth,
      elements: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 2 && getComputedStyle(e).position !== 'fixed').slice(0, 12).map(e => ({ tag: e.tagName, class: e.className, right: e.getBoundingClientRect().right })) }));
    assert(overflow.width <= overflow.viewport, 'Mobile page must not overflow horizontally: ' + JSON.stringify(overflow));
    assert(await page.locator('.offering-duplicate').evaluate(e => e.getBoundingClientRect().width >= 270), 'Mobile content must retain a readable width');
    await page.setViewportSize({ width: 1440, height: 1050 });
    mode = 'stale'; await page.getByRole('button', { name: 'Create 1 unpublished draft' }).click();
    await page.getByRole('alert').filter({ hasText: 'changed since the preview' }).first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Create 1 unpublished draft' }).count(), 0);
    mode = 'unavailable'; await preview();
    await page.getByRole('button', { name: 'Create 1 unpublished draft' }).click();
    assert(await page.getByRole('button', { name: 'Create 1 unpublished draft' }).isDisabled());
    await page.getByRole('heading', { name: 'Drafts created', exact: true }).waitFor();
    await page.getByText('Only valid offerings were copied.', { exact: false }).waitFor();
    assert.equal(writes.length, 2); // One rejected stale attempt, one successful submission.
    await page.screenshot({ path: path.join(output, 'desktop-result.png'), fullPage: true });
    await page.getByRole('button', { name: 'Review target offerings', exact: true }).click();
    assert.equal(await page.getByLabel('Academic year and term').inputValue(), ids.target);
    await page.getByRole('button', { name: 'View details for CSEN501' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: desktop/mobile layout, cancellation, validation, empty/all-skipped previews, conflicts, zeroed capacities, stale preview recovery, single submission and target review navigation.');
    console.log('Screenshots: ' + output);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
