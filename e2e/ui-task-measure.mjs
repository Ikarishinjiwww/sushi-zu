/**
 * 「いまやること」の高さを、ルームのパネルに入れた形で測る（合否は出さない。数と絵を出すだけ）。
 *   E2E_BASE=http://127.0.0.1:5300/ node e2e/ui-task-measure.mjs
 * 1280×720 と 1093×520、メンバー・ホスト、6 つのステップ。あわせて、見本帳の guide-7 の絵と、たたむ動きの確かめ。
 */
import { mkdirSync } from 'node:fs';
import { chromium, withServer } from './lib.mjs';

const OUT = new URL('../shots/ui2/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});
const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE.replace(/\/$/, '')) : withServer;
const errors = [];

async function open(base, hash, viewport) {
  const context = await browser.newContext({ viewport, locale: 'ja-JP', deviceScaleFactor: 2, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${hash}: ${e.message}`));
  if (!proxy) await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto(`${base}/demo/ui.html${hash}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  return page;
}

await serve(5341, async (base) => {
  for (const vp of [{ width: 1280, height: 720 }, { width: 1093, height: 520 }]) {
    for (const who of ['member', 'host']) {
      for (const step of ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage']) {
        const hash = who === 'host' ? `#room/${step}` : `#room/member/${step}`;
        const page = await open(base, hash, vp);
        const r = await page.evaluate(() => {
          const card = document.querySelector('[data-testid=task-card]');
          if (!card) return null;
          const rows = [...card.querySelectorAll('li')];
          const vis = rows.filter((li) => li.getBoundingClientRect().height > 0);
          return {
            h: Math.round(card.getBoundingClientRect().height),
            shown: vis.map((li) => `${li.dataset.state}${li.dataset.next ? '*' : ''}`).join(','),
            collapsed: rows.filter((li) => li.dataset.collapsed === 'true').length,
            progress: card.querySelector('[data-testid=task-progress]')?.textContent ?? '-',
          };
        });
        console.log(`${vp.width}x${vp.height} ${who.padEnd(6)} ${step.padEnd(7)} ${JSON.stringify(r)}`);
        if (vp.width === 1280 && step === 'funiki') await page.screenshot({ path: `${OUT}task-room-${who}-funiki-1280.png` });
        await page.context().close();
      }
    }
  }
  // 見本帳: 6 つのステップ × はじめ／途中／全部できた
  {
    const page = await open(base, '', { width: 1280, height: 900 });
    const blk = page.locator('#guide-7');
    await blk.scrollIntoViewIfNeeded();
    await blk.screenshot({ path: `${OUT}guide-7-task-states.png` });
    const hs = await page.evaluate(() => [...document.querySelectorAll('[data-task-demo]')].map((el) => `${el.dataset.taskDemo}:${Math.round(el.querySelector('[data-testid=task-card]').getBoundingClientRect().height)}`));
    console.log('見本帳の高さ', hs.join(' '));
    // たたむ動き: 押す → 1.2 秒は見える → そのあとたたまれる
    const st = page.getByTestId('task-stepper');
    const row0 = () => st.evaluate((el) => {
      const li = el.querySelector('li[data-state=done]');
      return li ? { collapsed: li.dataset.collapsed ?? null, h: Math.round(li.getBoundingClientRect().height) } : null;
    });
    await page.getByTestId('task-step-next').click();
    await page.waitForTimeout(500);
    const during = await row0();
    await page.waitForTimeout(1300);
    const after = await row0();
    console.log('たたむ動き', JSON.stringify({ during, after }));
    await page.context().close();
  }
});
await browser.close();
console.log(errors.length ? `エラー ${errors.length}\n${errors.join('\n')}` : 'エラー 0');
