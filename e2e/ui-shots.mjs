/**
 * 部品の見本帳の写真（shots/ui2/、@2x）。目で見て確かめるためのもの（合否は出さない）。
 *   E2E_PORT=5341 node e2e/ui-shots.mjs [名前の一部…]
 * 引数があれば、その名前を含む写真だけを撮る。NOFONT=1 で Google Fonts を止める。
 */
import { mkdirSync } from 'node:fs';
import { chromium, withServer } from './lib.mjs';

const OUT = new URL('../shots/ui2/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const want = (n) => only.length === 0 || only.some((o) => n.includes(o));
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const errors = [];

async function open(base, hash, viewport, { nofont = false, mobile = false } = {}) {
  const context = await browser.newContext({ viewport, locale: 'ja-JP', deviceScaleFactor: 2, ignoreHTTPSErrors: true, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${hash}: ${m.text()}`));
  if (nofont || !proxy) await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(`${base}/demo/ui.html${hash}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1800);
  return page;
}

// E2E_BASE（共有の開発サーバー）があれば、自分でサーバーを立てない
const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE.replace(/\/$/, '')) : withServer;
await serve(5341, async (base) => {
  const full = [
    ['room-1280', '#room/member/funiki/try', { width: 1280, height: 720 }],
    ['room-1093', '#room/member/funiki/try', { width: 1093, height: 520 }],
    ['room-host-1280', '#room', { width: 1280, height: 720 }],
    ['room-narabe-1093', '#room/narabe', { width: 1093, height: 520 }],
    ['room-sushi-1280', '#room/member/sushi', { width: 1280, height: 720 }],
    ['room-lobby-host-1280', '#room/lobby', { width: 1280, height: 720 }],
    ['join-1280', '#join/picked', { width: 1280, height: 720 }],
    ['join-1280x600', '#join/picked', { width: 1280, height: 600 }],
    ['landing-1280', '#landing', { width: 1280, height: 720 }],
  ];
  for (const [name, hash, vp] of full) {
    if (!want(name)) continue;
    const page = await open(base, hash, vp);
    await page.screenshot({ path: `${OUT}${name}.png` });
    await page.context().close();
  }
  if (want('room-nofont')) {
    const page = await open(base, '#room/member/funiki/try', { width: 1280, height: 720 }, { nofont: true });
    await page.screenshot({ path: `${OUT}room-nofont-1280.png` });
    await page.context().close();
  }
  for (const [name, hash] of [
    ['phone-390', '#phone-home'],
    ['phone-adjust-390', '#phone-adjust'],
    ['phone-sent-390', '#phone-sent'],
    ['join-390', '#join/picked'],
  ]) {
    if (!want(name)) continue;
    const page = await open(base, hash, { width: 390, height: 844 }, { mobile: true });
    await page.screenshot({ path: `${OUT}${name}.png` });
    await page.context().close();
  }
  // 見本帳の部分
  const parts = [
    ['kit-1', '#kit-1'],
    ['kit-2', '#kit-2'],
    ['kit-3', '#kit-3'],
    ['kit-4', '#kit-4'],
    ['kit-5', '#kit-5'],
    ['kit-6-parts', '#parts'],
    ['guide-1', '#guide-1'],
    ['guide-2', '#guide-2'],
    ['guide-3', '#guide-3'],
    ['guide-4', '#guide-4'],
    ['guide-5', '#guide-5'],
    ['guide-6', '#guide-6'],
    ['guide-7', '#guide-7'],
    ['kit-0-tokens', '#tokens'],
    ['kit-0-sushi', '#sushi'],
    ['moments', '#moments'],
  ];
  if (parts.some(([n]) => want(n)) || want('dialog') || want('help') || want('host') || want('stepcard')) {
    const page = await open(base, '', { width: 1280, height: 900 });
    for (const [name, sel] of parts) {
      if (!want(name)) continue;
      const el = page.locator(sel);
      await el.scrollIntoViewIfNeeded();
      await page.waitForTimeout(700);
      await el.screenshot({ path: `${OUT}${name}.png` });
    }
    if (want('dialog')) {
      await page.getByRole('button', { name: '対話の窓' }).click();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}kit-dialog.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    if (want('help')) {
      await page.evaluate(() => window.__uiDemo.help(true));
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}guide-help.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    if (want('host')) {
      await page.getByRole('button', { name: 'ホストメニュー' }).first().click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${OUT}kit-host-drawer.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    if (want('stepcard')) {
      await page.evaluate(() => window.__uiDemo.stepCard(true));
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${OUT}guide-stepcard.png` });
    }
    await page.context().close();
  }
});
await browser.close();
console.log(errors.length ? `エラー ${errors.length}:\n${errors.slice(0, 8).join('\n')}` : 'エラー 0');
