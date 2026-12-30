// Drives the app in Chromium. Run: node tests/smoke.cjs [screenshot folder]
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const PORT = 8097, shots = process.argv[2];

(async () => {
  const server = spawn('python3', ['-m', 'http.server', PORT, '--directory', path.join(__dirname, '../web')], { stdio: 'ignore' });
  let browser;
  try {
    await new Promise((r) => setTimeout(r, 700));
    browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    const errors = [];
    const open = async (options) => {
      const page = await (await browser.newContext({ reducedMotion: 'reduce', ...options })).newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && !/fonts\.g|ERR_/.test(m.text() + m.location().url) && errors.push(m.text()));
      await page.goto(`http://localhost:${PORT}/`);
      await page.waitForSelector('body[data-ready]', { timeout: 60000 });
      if (!options.city) { await page.click('[data-view=site]'); await page.waitForTimeout(300); }
      return page;
    };
    const shot = async (page, name) => { if (shots) { await page.waitForTimeout(1800); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };
    const count = async (page) => { await page.waitForTimeout(250); return +(await page.textContent('#count')).replace(/\D/g, ''); };

    const list = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 } });
      const n = await count(page);
      assert.ok(n > 100);
      await shot(page, 'city');
      await page.click('[data-h="30"]');
      assert.ok(await count(page) < n);
      await page.click('#list button');
      assert.match(await page.textContent('#detail'), /planned for (30|40\+) storeys/);
      await shot(page, 'site');
      const [card, zoom] = await Promise.all(['#detail', '.maplibregl-ctrl-top-right .maplibregl-ctrl-group'].map((s) => page.locator(s).boundingBox()));
      assert.ok(card.y >= zoom.y + zoom.height, 'the card must not sit under the zoom buttons');
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
      assert.match(file.suggestedFilename(), /transit-sites/);
      const name = await page.textContent('#detail h2');
      await page.reload();
      await page.waitForSelector('body[data-ready]', { timeout: 60000 });
      assert.equal(await page.textContent('#detail h2'), name);
    };
    const build = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 }, colorScheme: 'dark' });
      await page.locator('#lots').fill('4');
      await count(page);
      await page.selectOption('#sort', 'near');
      await count(page);
      await page.locator('#list button', { hasText: '3 lots' }).first().click();
      await page.waitForTimeout(800);
      const lots = async () => +(await page.textContent('#detail summary')).replace(/\D/g, '');
      const before = await lots();
      await page.click('#edit');
      await page.waitForTimeout(800);
      const map = await page.locator('#map').boundingBox();
      await page.mouse.click(map.x + (270 + map.width - 400) / 2, map.y + (190 + map.height - 130) / 2); // where the site is framed
      await page.waitForTimeout(300);
      assert.notEqual(await lots(), before);
      await shot(page, 'edit');
      const homes = await page.textContent('#detail dd');
      await page.click('summary:has-text("home estimate")');
      await page.locator('#home').fill('100');
      await page.waitForTimeout(250);
      assert.notEqual(await page.textContent('#detail dd'), homes);
    };
    const phone = async () => {
      const page = await open({ viewport: { width: 360, height: 780 }, hasTouch: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
      await shot(page, 'phone-top');
      await page.fill('#search', '6841 palm ave');
      await page.locator('#matches [role=option]').first().tap();
      assert.match(await page.textContent('#detail h2'), /Palm/);
      await shot(page, 'phone');
    };
    const search = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 } });
      await page.locator('#search').pressSequentially('zzz road');
      assert.match(await page.textContent('#matches'), /No Burnaby address/);
      await page.fill('#search', '4949 Canada Way, Burnaby, BC');
      await shot(page, 'search');
      await page.press('#search', 'Enter');
      assert.match(await page.textContent('#detail'), /4949 Canada Way.*no estimate here/);
      assert.equal(await page.locator('.maplibregl-marker svg').count(), 1);
      await page.fill('#search', '5685 Halley Avenue');
      await page.press('#search', 'Enter');
      assert.match(await page.textContent('#detail'), /New building, finished.*own land titles.*looks empty/s);
      assert.equal(await page.locator('#detail table').count(), 0);
      await shot(page, 'finished');
      await page.fill('#search', '7435 mark cres');
      await page.click('#matches [role=option]');
      assert.match(await page.textContent('#detail h3'), /Breaks even at \$/);
      const before = await page.textContent('#detail table'), pays = await page.textContent('#pay');
      await page.click('summary:has-text("prices and costs")');
      await page.locator('#price').fill('950');
      await page.waitForTimeout(250);
      assert.notEqual(await page.textContent('#detail table'), before);
      assert.notEqual(await page.textContent('#pay'), pays);
      await shot(page, 'money');
    };
    const city = async () => {
      const page = await open({ viewport: { width: 1360, height: 850 }, city: true });
      const read = async () => { await page.waitForTimeout(300); return page.locator('#split td:nth-child(2)').allTextContents(); };
      const today = await read();
      assert.match(await page.textContent('#headline'), /^\d+ of [\d,]+ available lots/);
      assert.doesNotMatch(await page.locator('body').innerText(), /\$|assessed|profit|break-even/i); // no money in this view
      await shot(page, 'city-view');
      await page.locator('#gap-tall').fill('15');
      await page.locator('#gap-mid').fill('9');
      assert.notDeepEqual(await read(), today);
      assert.ok(await page.isVisible('#versus'));
      assert.match(await page.textContent('#moved'), /more alone.*fewer that cannot/);
      await shot(page, 'city-rules');
      await page.locator('#outcome').scrollIntoViewIfNeeded();
      await page.locator('#stations').evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await shot(page, 'city-stations');
      await page.click('#today');
      assert.deepEqual(await read(), today);
      await page.click('#stations button');
      assert.notDeepEqual(await read(), today);
      await page.fill('#search', '7435 mark cres');
      await page.press('#search', 'Enter');
      assert.match(await page.textContent('#detail h3'), /reach/i);
      assert.doesNotMatch(await page.innerText('#detail'), /\$|assessed/);
      await shot(page, 'city-lot');
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#csv-city')]);
      assert.match(file.suggestedFilename(), /by-station/);
      const small = await open({ viewport: { width: 360, height: 780 }, hasTouch: true, colorScheme: 'dark', city: true });
      assert.equal(await small.evaluate(() => document.documentElement.scrollWidth), 360);
      await shot(small, 'city-phone');
    };
    await Promise.all([city(), list(), build(), phone(), search()]);
    assert.deepEqual(errors, []);
    console.log('smoke test passed');
  } finally { await browser?.close(); server.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
