import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

// Run from apps/salary after building. A path argument tests the portable HTML.
const preview = process.argv[2];
const server = preview
  ? null
  : spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', 'dist'], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
let browser;
try {
  const base = preview
    ? pathToFileURL(preview).href
    : 'http://127.0.0.1:' + /port (\d+)/.exec(String((await once(server.stdout, 'data'))[0]))[1] + '/';
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.setDefaultTimeout(4000);
  const el = (selector) => page.locator(selector);
  const rowCount = () => el('#rows li:visible').count();
  const fits = async () =>
    assert.ok(
      await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open]')].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
      ),
    );
  for (const width of [320, 390, 768, 961, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(base);
    const count = await rowCount();
    assert.ok(count >= 20);
    await fits();
    await el('#q').fill('４３０７');
    assert.equal(await rowCount(), 1);
    await el('.row:visible a').click();
    assert.match(await el('#detail').innerText(), /野村総合研究所/);
    assert.match(await el('#detail .source').first().getAttribute('href'), /#page=\d+$/);
    await el('#addCurrent').click();
    await el('#q').fill('NO-MATCH-XXXX');
    assert.equal(await rowCount(), 0);
    await el('#retry').click();
    assert.equal(await rowCount(), count);
    await el('#sector').selectOption('ゲーム');
    await el('#period').selectOption('2026-03-31');
    assert.ok((await rowCount()) >= 3);
    await el('#sort').selectOption('change');
    await el('.row:visible .add').nth(0).click();
    await el('.row:visible .add').nth(1).click();
    assert.ok(await el('.row:visible .add').nth(2).isDisabled());
    await el('#show').click();
    assert.equal(await el('#compareContent thead th').count(), 4);
    await fits();
    await el('#resetList').click();
    assert.equal(await el('#badge').textContent(), '0');
    await page.keyboard.press('Escape');
    await el('#clear').click();
    await el('.bin').first().click();
    assert.equal(await el('#band').inputValue(), '0');
    await el('#clear').click();
    await el('#q').fill('パーソルクロステクノロジー');
    await el('.row:visible a').click();
    assert.match(await el('#detail').innerText(), /パーソルクロステクノロジー/);
    await fits();
    if (!preview) {
      await el('#detail .permalink').click();
      await el('.standalone').waitFor();
      await el('#help').click();
      await el('#guide[open]').waitFor();
      await fits();
    }
    console.log('OK', width + 'px');
  }
  assert.deepEqual(errors, []);
} finally {
  server?.kill();
  await browser?.close();
}
