import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createCloudMock, launchBrowser, poll, withAppUrl } from './lib/browser-harness.mjs';

await mkdir('artifacts', { recursive: true });
let delayUpload;
const cloud = createCloudMock({ beforeProgressUpsert: batch => delayUpload?.(batch) });

async function device(browser, appUrl) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 950 }, serviceWorkers: 'block' });
  await cloud.installRoutes(context, { blockPwa: false });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(appUrl, { waitUntil: 'networkidle' });
  await page.locator('#account-chip').click();
  return { context, page, errors };
}

async function earn(page, key) {
  await page.evaluate(k => {
    const m = structuredClone(window.__DUOJAZZ__.getMastery());
    m.lessons['master-lick'].passedKeys.push(k);
    window.__DUOJAZZ__.setMastery(m);
  }, key);
}

async function whilePassIsUploading(page, accountId, key, action) {
  const held = Promise.withResolvers();
  let started = false;
  delayUpload = batch => {
    if (batch.some(row => row.user_id === accountId && row.key_id === key)) {
      started = true;
      return held.promise;
    }
  };
  try {
    await earn(page, key);
    await poll(() => started);
    await action();
  } finally {
    delayUpload = undefined;
    held.resolve();
  }
}

const findings = [];
await withAppUrl(async (appUrl) => {
  const browser = await launchBrowser();
  try {
    const a = await device(browser, appUrl);
    await a.page.locator('#start-key').selectOption('D');
    await poll(() => cloud.rows.get('test-account-a:startKeyId')?.value === 'D');
    await a.page.waitForFunction(() => document.querySelector('#start-key').value === 'D');
    const fresh = await device(browser, appUrl);
    await fresh.page.waitForFunction(() => document.querySelector('#start-key').value === 'D');
    findings.push('PASS: D stays D after account sync and fresh-device restore');
    await fresh.page.locator('#settings-close').click();
    const lesson = 'tones-major7-learn';
    const register = `test-account-a:lesson:${lesson}:melodyRegister`;
    await fresh.page.getByTestId(`lesson-${lesson}`).click();
    await fresh.page.getByRole('button', { name: 'Octave up (8va)' }).click();
    await poll(() => cloud.rows.get(register)?.value === 1);
    await fresh.page.getByRole('button', { name: 'Octave down (8vb)' }).click();
    await poll(() => cloud.rows.get(register)?.value === 0);
    await fresh.context.close();
    const restored = await device(browser, appUrl);
    await restored.page.locator('#settings-close').click();
    await restored.page.getByTestId(`lesson-${lesson}`).click();
    assert.equal(await restored.page.evaluate(() => window.__DUOJAZZ__.getSession().melodyRegister), 0);
    assert.deepEqual(restored.errors, []);
    await restored.context.close();
    findings.push('PASS: resetting a lesson octave survives on a fresh device');
    await new Promise(r => setTimeout(r, 300));
    cloud.setFail(true);
    cloud.resetProgressRequests();
    await earn(a.page, 'C');
    await a.page.waitForFunction(() => document.querySelector('#account-error').textContent.includes('haven’t reached'));
    await poll(() => cloud.progress.size === 1);
    findings.push('PASS: earned progress uploads while the settings endpoint fails');
    cloud.setFail(false);
    await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const b = await a.context.newPage();
    await b.goto(appUrl, { waitUntil: 'networkidle' });
    await earn(b, 'G');
    await poll(() => cloud.progress.size === 2);
    await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await a.page.waitForFunction(() => window.__DUOJAZZ__.getMastery().lessons['master-lick'].passedKeys.length === 2);
    await new Promise(r => setTimeout(r, 300));
    await a.page.evaluate(() => window.testEnableStorage());
    await b.evaluate(() => window.testEnableStorage());
    cloud.resetProgressRequests();
    await b.evaluate(() => window.dispatchEvent(new Event('focus')));
    await new Promise(r => setTimeout(r, 2000));
    const initial = cloud.getProgressRequests();
    await new Promise(r => setTimeout(r, 2000));
    assert.equal(cloud.getProgressRequests() - initial, 0);
    findings.push('PASS: two tabs converge without repeated progress requests');
    await a.page.locator('#settings-close').click();
    await a.page.locator('#lesson-list .module-banner').click();
    await a.page.locator('[data-library-tab=charts]').click();
    await a.page.locator('#library-browse').click();
    await a.page.locator('#library-search').fill('Autumn Leaves');
    await a.page.getByRole('button', { name: 'Add Autumn Leaves', exact: true }).click();
    await poll(() => cloud.rows.get('test-account-a:chart:autumn-leaves')?.value === true);
    const c = await device(browser, appUrl);
    await c.page.locator('#settings-close').click();
    await c.page.locator('#lesson-list .module-banner').click();
    await c.page.locator('[data-library-tab=charts]').click();
    await c.page.getByTestId('quick-view-chart-autumn-leaves').press('ArrowLeft');
    await c.page.screenshot({ path: 'artifacts/fixed-account-favorites.png' });
    await c.page.getByRole('button', { name: 'Remove Autumn Leaves', exact: true }).click();
    await poll(() => cloud.rows.get('test-account-a:chart:autumn-leaves')?.value === false);
    findings.push('PASS: rotation additions and removals persist through the account');
    // Hold the first user's response until the second user earns the same key.
    const race = await device(browser, appUrl);
    await whilePassIsUploading(race.page, 'test-account-a', 'F', async () => {
      await race.page.evaluate(() => window.testSwitchAccount('test-account-b'));
      await race.page.waitForFunction(() => document.querySelector('#account-name').textContent === 'test-account-b');
      await earn(race.page, 'F');
    });
    await poll(() => cloud.progress.has('test-account-b:master-lick:F:passedKeys'));
    findings.push('PASS: an outstanding upload cannot suppress the next account’s pass');
    await race.page.waitForLoadState('networkidle');
    // With browser storage full, the next pass lives only in memory until its upload.
    await race.page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('duojazz-mastery-v1:')) throw new DOMException('Full', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    });
    await whilePassIsUploading(race.page, 'test-account-b', 'Ab', () => earn(race.page, 'Db'));
    await race.page.waitForFunction(() => document.querySelector('#account-error').textContent.includes('offline copy'));
    assert.deepEqual(await race.page.evaluate(() => window.__DUOJAZZ__.getMastery().lessons['master-lick'].passedKeys), ['Ab', 'Db', 'F']);
    await poll(() => cloud.progress.has('test-account-b:master-lick:Db:passedKeys'));
    assert.ok(cloud.progress.has('test-account-b:master-lick:Ab:passedKeys'));
    findings.push('PASS: a second pass survives a delayed upload and reaches the account when browser storage is full');
    assert.deepEqual(race.errors, []);
    await race.context.close();
    assert.deepEqual(a.errors, []);
    assert.deepEqual(c.errors, []);
    console.log(JSON.stringify(findings, null, 2));
  } finally {
    await browser.close();
  }
});
