// Drives the app in Chromium. Run: node tests/smoke.cjs [screenshot folder]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const PORT = 8098, shots = process.argv[2];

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
    const shot = async (page, name) => { if (shots) { await page.waitForTimeout(1500); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
    const count = async (page) => +(await page.textContent('#count')).replace(/\D/g, '');
    const slide = async (page, id, v) => { await page.locator(id).fill(String(v)); await page.waitForTimeout(250); };

    const rain = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 } });
      const start = await count(page);
      assert.ok(start > 100);
      await slide(page, '#drains', 0);
      assert.ok(await count(page) > start);
      await slide(page, '#drains', 50);
      await page.click('#l-pipes');
      await page.waitForTimeout(250);
      assert.match(await page.textContent('#list-note'), /over capacity/);
      assert.ok(await page.isChecked('#show-pipes'));
      await page.click('#list button');
      assert.match(await page.textContent('#detail'), /over capacity/);
      await shot(page, 'pipes');
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
      assert.match(file.suggestedFilename(), /storm-pipes/);
      await page.reload();
      await page.waitForSelector('body[data-ready]', { timeout: 60000 });
      assert.equal(await count(page), start);
    };
    const address = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 }, colorScheme: 'dark' });
      await page.fill('#search', '7487 meadow avenue');
      await page.press('#search', 'Enter');
      const text = await page.textContent('#detail');
      assert.match(text, /7487 Meadow Av/);
      for (const part of ['Heavy rain', 'Storm pipe', 'Creeks', 'Fraser River']) assert.ok(text.includes(part));
      await shot(page, 'address');
      await page.click('#s-creek');
      await page.waitForTimeout(250);
      const low = await count(page);
      await slide(page, '#rise', 5);
      assert.ok(await count(page) > low);
      await page.click('#close');
      await shot(page, 'creeks');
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
    };
    const phone = async () => {
      const page = await open({ viewport: { width: 360, height: 780 }, hasTouch: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
      await page.click('#s-river');
      await page.waitForTimeout(250);
      const open4 = await count(page);
      await page.check('#dikes');
      await page.waitForTimeout(250);
      assert.ok(await count(page) <= open4);
      await page.click('#list button');
      await shot(page, 'phone');
    };
    await Promise.all([rain(), address(), phone()]);
    assert.deepEqual(errors, []);
    console.log('smoke test passed');
  } finally { await browser?.close(); server.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
