// Drives the app in Chromium. Run: node tests/smoke.cjs [screenshot folder]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const PORT = 8099, shots = process.argv[2];

(async () => {
  const server = spawn('python3', ['-m', 'http.server', PORT, '--directory', path.join(__dirname, '../web')], { stdio: 'ignore' });
  let browser;
  try {
    await new Promise((r) => setTimeout(r, 700));
    browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    const errors = [];
    const open = async (options) => {
      const page = await (await browser.newContext(options)).newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text() + m.location().url) && errors.push(m.text()));
      await page.goto(`http://localhost:${PORT}/`);
      await page.waitForSelector('body[data-ready]', { timeout: 60000 });
      return page;
    };
    const shot = (page, name) => shots && page.screenshot({ path: path.join(shots, `${name}.png`) });
    const text = (page, id) => page.textContent(`#${id}`);

    const desktop = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 }, colorScheme: 'light' });
      const count = +(await text(page, 't-count'));
      assert.ok(count > 10);
      await shot(page, 'desktop');

      await page.click('#list li:nth-child(1) button');
      await page.waitForTimeout(2500);
      assert.match(await text(page, 'detail'), /Assumed cost/);
      await shot(page, 'project');

      await page.fill('#search', '6450 telford');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(2500);
      assert.match(await text(page, 'detail'), /6450 Telford Av[\s\S]*Mains downstream/);
      await shot(page, 'trace');

      await page.locator('#year').fill('2035');
      await page.waitForTimeout(500);
      const soon = +(await text(page, 't-count'));
      assert.ok(soon > 0 && soon < count, `${soon} needed by 2035, ${count} by 2050`);
      await page.click('#close');
      await page.waitForTimeout(500);
      await shot(page, 'timeline');
      await page.locator('#year').fill('2050');

      await page.fill('#search', 'rez 25-12');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(2000);
      assert.match(await text(page, 'detail'), /6470 and 6508 Silver[\s\S]*784[\s\S]*Move-in after queueing/);
      await shot(page, 'application');

      // Addresses with a city, a second address on a lot, one with no lot, and no match
      await page.fill('#search', '6450 Telford Avenue, Burnaby, BC');
      await page.click('#matches [role=option]');
      assert.match(await page.textContent('#detail h2'), /6450 Telford Av/);
      await page.fill('#search', '7020 kingsway');
      await page.press('#search', 'Enter');
      assert.match(await page.textContent('#detail'), /7010 Kingsway.*7020 Kingsway is on this lot/);
      await shot(page, 'second-address');
      await page.fill('#search', '4700 kingsway');
      await page.press('#search', 'Enter');
      assert.match(await page.textContent('#detail'), /4700 Kingsway.*no ground lot/);
      await shot(page, 'no-lot');
      await page.fill('#search', 'zzz road');
      assert.match(await page.textContent('#matches'), /No Burnaby address/);
      await page.press('#search', 'Escape');

      await page.click('#tab-growth');
      assert.match(await text(page, 'application-summary'), /applications with/);
      await page.locator('#application-inputs').scrollIntoViewIfNeeded();
      await shot(page, 'applications');
      const withApps = await text(page, 'list');
      await page.uncheck('#applications-use');
      await page.waitForTimeout(400);
      assert.notEqual(await text(page, 'list'), withApps);
      await page.check('#applications-use');
      await page.waitForTimeout(400);
      await page.click('text=Half the growth');
      await page.waitForTimeout(400);
      assert.equal(await page.inputValue('#growth-percent'), '28');
      assert.ok(+(await text(page, 't-count')) < count, 'less growth means fewer projects');
      await shot(page, 'growth');
      await page.click('text=City plan pace');
      await page.waitForTimeout(300);

      await page.click('#tab-scoring');
      await page.locator('#cutoffs-before').fill('1960');
      await page.waitForTimeout(400);
      const fewer = +(await text(page, 't-count'));
      assert.ok(fewer < count, `${fewer} < ${count}`);
      await shot(page, 'scoring');
      await page.reload();
      await page.waitForSelector('body[data-ready]');
      assert.equal(+(await text(page, 't-count')), fewer, 'settings are remembered');

      await page.click('#tab-costs');
      const before = await text(page, 't-cost');
      await page.fill('#costs-sewerSmall', '9000');
      await page.waitForTimeout(400);
      assert.notEqual(await text(page, 't-cost'), before);

      await page.click('#tab-projects');
      for (const [button, name] of [['#csv', 'renewal-projects.csv'], ['#geojson', 'renewal-projects.geojson']]) {
        const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
        assert.equal(d.suggestedFilename(), name);
      }
      await page.selectOption('#colour', 'capacity');
      await page.check('#show-water');
      await page.click('#close').catch(() => {});
      await page.waitForTimeout(800);
      await shot(page, 'capacity');
    };
    const dark = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 }, colorScheme: 'dark' });
      await shot(page, 'dark');
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await page.waitForTimeout(1500);
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)');
    };
    const phone = async () => {
      const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
      await page.tap('#list li:nth-child(1) button');
      await page.waitForTimeout(2500);
      await shot(page, 'phone');
      await page.evaluate(() => scrollTo(0, 500));
      await shot(page, 'phone-list');
    };
    await Promise.all([desktop(), dark(), phone()]);
    assert.deepEqual(errors, []);
    console.log('smoke test passed');
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
