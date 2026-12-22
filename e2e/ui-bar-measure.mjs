/**
 * ホストの上のバーを、幅ごとに測る（合否は出さない。数と絵を出すだけ）。
 *   E2E_PORT=5341 node e2e/ui-bar-measure.mjs
 */
import { mkdirSync } from 'node:fs';
import { chromium, withServer } from './lib.mjs';

const OUT = new URL('../shots/ui2/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {});

// E2E_BASE（共有の開発サーバー）があれば、自分でサーバーを立てない
const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE.replace(/\/$/, '')) : withServer;
await serve(5341, async (base) => {
  for (const hash of ['#room/daimoku', '#room/funiki', '#room/shiage']) {
    for (const w of [1280, 1200, 1093, 1000]) {
      const context = await browser.newContext({ viewport: { width: w, height: 720 }, locale: 'ja-JP', deviceScaleFactor: 2, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      if (!proxy || process.env.NOFONT) await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      await page.goto(`${base}/demo/ui.html${hash}`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => {
        const bar = document.querySelector('[data-testid=room-bar]');
        if (!bar) return { none: true };
        const vis = (el) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
        const names = [...bar.querySelectorAll('ol li button')].map((b) => {
          const n = [...b.querySelectorAll('span')].find((x) => /stepName/.test(x.className));
          return `${b.closest('[data-state]')?.dataset.state ?? b.dataset.state}:${n && vis(n) ? n.textContent : '○'}`;
        });
        const host = bar.querySelector('[data-testid=host-entry]');
        const hostLabel = host && [...host.querySelectorAll('span')].some((x) => vis(x) && x.textContent === 'ホストメニュー');
        // 子どうしの重なり
        const kids = [...bar.children].filter(vis).map((k) => k.getBoundingClientRect());
        let overlap = 0;
        for (let i = 1; i < kids.length; i++) if (kids[i].left < kids[i - 1].right - 1 && kids[i].width > 0 && kids[i - 1].width > 0) overlap++;
        const last = kids.reduce((m, k) => Math.max(m, k.right), 0);
        const ms = bar.querySelector('nav, [class*=missions]');
        const ol = bar.querySelector('ol');
        const clip = ms ? Math.round(ol.scrollWidth - ms.getBoundingClientRect().width) : null;
        return { clip, names: names.join(' '), hostLabel, overlap, overflow: Math.round(last - bar.getBoundingClientRect().right), scroll: bar.scrollWidth - bar.clientWidth };
      });
      console.log(hash, w, JSON.stringify(r));
      if (w === 1280 || hash === '#room/funiki') await page.locator('[data-testid=room-bar]').screenshot({ path: `${OUT}bar-host-${w}${hash.replace(/[#/]/g, '-')}.png` });
      await context.close();
    }
  }
});
await browser.close();
