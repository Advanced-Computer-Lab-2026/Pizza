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
    const versions = [{ version: 1, threshold: 80, publishedAt: new Date().toISOString(),
      weights: { preferenceSatisfaction: 30, idleGaps: 25, dailyWorkloadBalance: 15, campusDays: 15, compactness: 15 },
      targets: { preferenceSatisfaction: 90, idleGaps: 300, dailyWorkloadBalance: 120, campusDays: 4, compactness: 85 } }];
    const writes = [], errors = [], unexpected = [];
    let conflict = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const endpoint = new URL(request.url()).pathname.replace('/api', '');
      let data;
      if (endpoint === '/me') data = { profile: { id: '333333333333333333333333', role: 'Coordinator', fullName: 'Coordinator', email: 'staff@guc.edu.eg' } };
      else if (endpoint === '/advisors') data = { advisors: [] };
      else if (endpoint === '/students/filter-options') data = {};
      else if (endpoint === '/notifications') data = { notifications: [], unreadCount: 0 };
      else if (endpoint === '/quality-policies') {
        if (request.method() === 'POST') {
          const body = request.postDataJSON();
          writes.push(body);
          if (conflict) return route.fulfill({ status: 409, json: { message: 'The policy has changed. Reload it before saving again.' } });
          assert.equal(body.expectedVersion, versions.length);
          const { expectedVersion, ...settings } = body;
          versions.push({ ...settings, version: expectedVersion + 1, publishedBy: '333333333333333333333333', publishedAt: new Date().toISOString() });
          data = { version: versions.length, versions, message: `Schedule quality policy version ${versions.length} saved.` };
        } else data = { metrics, version: versions.length, versions };
      } else {
        unexpected.push(endpoint);
        return route.fulfill({ status: 404, json: { message: 'Unexpected test request' } });
      }
      return route.fulfill({ json: data });
    });
    await page.goto((process.env.TEST_BASE_URL || 'http://127.0.0.1:5176') + '/?page=qualityPolicies');
    await page.getByRole('heading', { name: 'Schedule Quality Policy', exact: true }).waitFor();
    const save = page.getByRole('button', { name: 'Save changes', exact: true });
    const threshold = page.getByLabel('Certification threshold (0–100)');
    await save.waitFor();
    assert.equal(await page.getByLabel('Academic year and term').count(), 0);
    assert.equal(await threshold.inputValue(), '80');
    assert.equal(await page.getByLabel('Idle gap tolerance (minutes)', { exact: true }).inputValue(), '300');
    assert.ok(await save.isDisabled());
    const distribution = page.getByRole('region', { name: 'Weight distribution', exact: true });
    const idleShare = distribution.getByRole('listitem').filter({ hasText: 'Idle gaps' });
    assert.match(await idleShare.innerText(), /25%/);
    const idleWeight = page.getByLabel('Idle gaps weight', { exact: true });
    await idleWeight.fill('0');
    assert.match(await idleShare.innerText(), /0%/);
    assert.equal(await distribution.locator('.quality-weight-bar span').count(), 4);
    await idleWeight.fill('25');
    await threshold.fill('80.0');
    assert.ok(await save.isDisabled());
    await threshold.fill('101');
    assert.ok(await save.isDisabled());
    await threshold.fill('85');
    assert.equal(await page.getByRole('meter', { name: 'Minimum certification score' }).getAttribute('aria-valuenow'), '85');
    assert.ok(await save.isEnabled());
    await save.click();
    await page.getByRole('dialog', { name: 'Save quality policy' }).getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(writes.length, 0);
    async function confirmSave() {
      await save.click();
      await page.getByRole('dialog', { name: 'Save quality policy' }).getByRole('button', { name: 'Save policy', exact: true }).click();
    }
    await confirmSave();
    await page.getByText('Current version 2', { exact: true }).waitFor();
    assert.equal(writes[0].expectedVersion, 1);
    assert.equal(writes[0].threshold, 85);
    assert.ok(await save.isDisabled());
    await page.locator('summary').filter({ hasText: 'Version 1' }).click();
    await page.getByText('Certification threshold: 80/100', { exact: true }).waitFor();
    await page.reload();
    await page.getByText('Current version 2', { exact: true }).waitFor();
    assert.equal(await threshold.inputValue(), '85');
    conflict = true;
    await threshold.fill('90');
    await confirmSave();
    await page.getByRole('button', { name: 'Reload policy' }).waitFor();
    assert.ok(await save.isDisabled());
    assert.equal(await threshold.inputValue(), '90');
    await page.getByRole('button', { name: 'Reload policy' }).click();
    await page.getByRole('dialog', { name: 'Reload quality policy' }).getByRole('button', { name: 'Reload policy', exact: true }).click();
    await page.getByText('Current version 2', { exact: true }).waitFor();
    assert.equal(await threshold.inputValue(), '85');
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
    console.log('Policy browser checks passed: defaults, validation, cancellation, saving, history, conflict recovery and mobile overflow.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
