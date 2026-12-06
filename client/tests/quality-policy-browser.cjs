// Isolated UI regression coverage. These responses exist only inside this test;
// the application always uses authenticated APIs and persisted policy versions.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { metrics } = require('../../server/services/qualityPolicy');

async function main() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const terms = [
      { _id: '222222222222222222222222', year: 2026, season: 'Winter', termCode: 'W2026' },
      { _id: '444444444444444444444444', year: 2027, season: 'Spring', termCode: 'S2027' }
    ];
    const policies = new Map(terms.map(term => [term._id, []]));
    const writes = [], errors = [], unexpected = [];
    let conflict = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data;
      if (endpoint === '/me') data = { profile: { id: '333333333333333333333333', role: 'Coordinator', fullName: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/schedule-templates/terms') data = { terms };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/students/filter-options') data = {};
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint.startsWith('/quality-policies/')) {
        const termId = endpoint.split('/')[2];
        const versions = policies.get(termId);
        if (request.method() === 'POST') {
          const body = request.postDataJSON();
          writes.push({ termId, body });
          if (conflict) return route.fulfill({ status: 409, json: { message: 'The policy has changed. Reload the term policy before publishing again.' } });
          assert.equal(body.expectedVersion, versions.length);
          const { expectedVersion, ...settings } = body;
          versions.push({ ...settings, version: expectedVersion + 1, publishedBy: '333333333333333333333333', publishedAt: new Date().toISOString() });
          data = { version: versions.length, versions, message: `Schedule quality policy version ${versions.length} published.` };
        } else data = { term: terms.find(term => term._id === termId), metrics, version: versions.length, versions };
      } else {
        unexpected.push(endpoint);
        return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } });
      }
      return route.fulfill({ json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5176') + '/?page=qualityPolicies');
    await page.getByRole('heading', { name: 'Schedule Quality Policy', exact: true }).waitFor();
    await page.getByLabel('Academic year and term').selectOption(terms[0]._id);
    const publish = page.getByRole('button', { name: 'Publish policy', exact: true });
    await publish.waitFor();
    assert.ok(await publish.isDisabled());
    await page.getByLabel('Certification threshold (0–100)').fill('80');
    await page.getByLabel('Preference satisfaction weight', { exact: true }).fill('1');
    await page.getByLabel('Target satisfaction (%)', { exact: true }).fill('100');
    assert.ok(await publish.isDisabled());
    await page.getByLabel('Idle gaps weight', { exact: true }).fill('2');
    assert.ok(await publish.isDisabled());
    await page.getByLabel('Idle gap tolerance (minutes)', { exact: true }).fill('120');
    assert.ok(await publish.isEnabled());
    await publish.click();
    await page.getByRole('dialog', { name: 'Publish quality policy' }).getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, 0);
    async function confirmPublication() {
      await publish.click();
      await page.getByRole('dialog', { name: 'Publish quality policy' }).getByRole('button', { name: 'Publish policy', exact: true }).click();
    }
    await confirmPublication();
    await page.getByText('Published version 1', { exact: true }).waitFor();
    assert.equal(writes[0].body.weights.idleGaps, 2);
    assert.equal(writes[0].body.targets.idleGaps, 120);
    assert.equal(writes[0].body.threshold, 80);
    assert.ok(await publish.isDisabled());
    await page.getByLabel('Certification threshold (0–100)').fill('85');
    await confirmPublication();
    await page.getByText('Published version 2', { exact: true }).waitFor();
    await page.locator('summary').filter({ hasText: 'Version 1' }).click();
    await page.getByText('Certification threshold: 80/100', { exact: true }).waitFor();
    await page.getByLabel('Academic year and term').selectOption(terms[1]._id);
    await page.getByText('No published policy', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Certification threshold (0–100)').inputValue(), '');
    await page.getByLabel('Academic year and term').selectOption(terms[0]._id);
    await page.getByText('Published version 2', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Certification threshold (0–100)').inputValue(), '85');
    conflict = true;
    await page.getByLabel('Certification threshold (0–100)').fill('90');
    await confirmPublication();
    await page.getByRole('button', { name: 'Reload term policy' }).waitFor();
    assert.ok(await publish.isDisabled());
    assert.equal(await page.getByLabel('Certification threshold (0–100)').inputValue(), '90');
    await page.getByRole('button', { name: 'Reload term policy' }).click();
    await page.getByRole('dialog', { name: 'Reload quality policy' }).getByRole('button', { name: 'Reload policy', exact: true }).click();
    await page.getByText('Published version 2', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Certification threshold (0–100)').inputValue(), '85');
    const output = path.resolve('../.cache/requirement-168');
    fs.mkdirSync(output, { recursive: true });
    const dismiss = page.getByRole('button', { name: 'Dismiss message', exact: true });
    while (await dismiss.count()) await dismiss.first().click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'desktop.png'), fullPage: true, animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('summary').filter({ hasText: 'Version 2' }).click();
    const history = page.getByRole('region', { name: 'Policy version 2 metrics' });
    assert.ok(await history.evaluate(element => {
      element.scrollLeft = element.scrollWidth;
      const scrollable = element.scrollLeft > 0;
      element.scrollLeft = 0;
      return scrollable;
    }));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true, animations: 'disabled' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('Policy browser checks passed: validation, cancellation, publishing, versions, terms, conflict recovery and mobile overflow.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
