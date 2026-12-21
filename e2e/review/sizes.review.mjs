/**
 * レビュー: Windows の小さい画面（1280×600 / 1093×520、拡大率 1.25・1.5）とスマホ（390×844、指）で、
 * ミッションごとのパネルを開き、横にはみ出すもの・切れているボタン・はみ出した文字・押せない大きさのものを集める。
 * 写真は docs/review/shots/ に置く。
 *   node e2e/review/sizes.review.mjs
 */
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { launchBrowser, until, withQuietServer } from './rt.mjs';

const OUT = new URL('../../docs/review/shots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const MISSIONS = ['lobby', 'daimoku', 'narabe', 'funiki', 'sushi', 'shiage'];
const SIZES = [
  { name: 'win125', viewport: { width: 1280, height: 600 }, deviceScaleFactor: 1.25 },
  { name: 'win150', viewport: { width: 1093, height: 520 }, deviceScaleFactor: 1.5 },
  { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
];
const errors = [];
const problems = [];

await withQuietServer(5198, async (base) => {
  const browser = await launchBrowser();
  try {
    for (const sz of SIZES) {
      const ctx = await browser.newContext({ viewport: sz.viewport, deviceScaleFactor: sz.deviceScaleFactor, isMobile: !!sz.isMobile, hasTouch: !!sz.hasTouch, locale: 'ja-JP' });
      await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${sz.name}: pageerror: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`${sz.name}: console: ${m.text()}`));
      await page.goto(`${base}/?as=hostsizesaaaaaa1`);
      await page.waitForSelector('[data-testid=create-solo]');
      await page.click('[data-testid=create-solo]');
      await page.waitForSelector('[data-testid=join]', { timeout: 15000 });
      await page.fill('[data-testid=join-name]', 'ながいなまえです');
      await page.click('[data-testid=join] [role=radio]');
      await page.click('[data-testid=join-submit]');
      await until(page, () => !!window.__app?.store?.me.value);
      await sleep(1500);
      for (const m of MISSIONS) {
        await page.evaluate((m) => window.__app.store.setMission(m), m);
        await sleep(1400);
        await page.screenshot({ path: `${OUT}${sz.name}-${m}.png` });
        const found = await page.evaluate(() => {
          const out = [];
          const vw = window.innerWidth, vh = window.innerHeight;
          if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${vw}`);
          const vis = (el) => { const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
          const name = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
          for (const el of document.querySelectorAll('button, [role=button], a, input, [role=radio], [role=tab]')) {
            if (!vis(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            // 何かの中でスクロールして届くなら許す
            let sc = el.parentElement, scrollable = false;
            while (sc && sc !== document.body) { const s = getComputedStyle(sc); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (sc.scrollHeight > sc.clientHeight + 1 || sc.scrollWidth > sc.clientWidth + 1)) { scrollable = true; break; } sc = sc.parentElement; }
            if (!scrollable && (r.right > vw + 1 || r.bottom > vh + 1 || r.left < -1 || r.top < -1)) out.push(`control off-screen: "${name(el)}" at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
            if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') out.push(`text clipped in control: "${name(el)}" ${el.scrollWidth}>${el.clientWidth}`);
            if (matchMedia('(pointer: coarse)').matches && (r.width < 32 || r.height < 32)) out.push(`small touch target: "${name(el)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
          }
          return out;
        });
        for (const p of found) problems.push(`${sz.name} ${m}: ${p}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
});
const uniq = [...new Set(problems)];
console.log(uniq.join('\n'));
check('横にはみ出すページなし', !uniq.some((p) => p.includes('sideways')));
check('画面の外のボタンなし', !uniq.some((p) => p.includes('off-screen')));
check('エラー 0 件', errors.length === 0, errors.slice(0, 5).join('\n'));
done();
