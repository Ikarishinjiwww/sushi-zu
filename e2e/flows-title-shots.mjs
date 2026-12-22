/**
 * 軽い絵の台本（軽い列）: 題のまわりの見ばえの直しの前後を撮って、よこ向きが 1 画素も変わっていないかを比べる。
 *   E2E_BASE=http://127.0.0.1:5300 node e2e/flows-title-shots.mjs <before|after>
 * 絵は shots/p3/flows/title-<tag>/<スタイル>-<向き>-<呼び名>.png。after のときは before と比べて、よこが同じかを出す。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch } from './lib.mjs';

const tag = process.argv[2] ?? 'before';
const base = process.env.E2E_BASE ?? 'http://127.0.0.1:5300';
const OUT = new URL(`../shots/p3/flows/title-${tag}/`, import.meta.url).pathname;
const BEFORE = new URL('../shots/p3/flows/title-before/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const { browser, newPage, errors } = await launch();
const page = await newPage({ viewport: { width: 1460, height: 2100 } });
await page.goto(`${base}/demo/poster.html?k=${1400 / 4494}`);
await page.waitForFunction(() => window.__poster && document.querySelector('#stage .poster') && window.__poster.getPack(), null, { timeout: 60000 });
async function settle() {
  await sleep(150);
  await page.waitForFunction(() => {
    const f = window.__posterFit;
    const m = window.__poster?.getMetrics();
    return !!f && f.finished === f.passes && f.passes > 0 && !!m && m.fontsReady && document.fonts.status === 'loaded';
  }, null, { timeout: 60000, polling: 50 });
  await sleep(300);
}
const hash = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');
let same = 0;
let diff = [];
for (const theme of (process.env.THEMES ?? 'yuuyake,shirokuro,shinya,lemon').split(',')) {
  for (const orientation of ['landscape', 'portrait']) {
    for (const names of ['letter', 'sushi']) {
      await page.evaluate(
        async ({ theme, orientation, names }) => {
          const { presetFor } = await import('/src/presets/layouts.ts');
          const { normalizeLayout } = await import('/src/contracts/design.ts');
          const P = window.__poster;
          const pre = presetFor(P.getPack(), orientation);
          const d = P.build({ theme, preset: orientation === 'portrait' ? 'tate-zu-chuo' : 'yoko-3dan', variant: 'toi', names });
          d.layout = normalizeLayout(pre.layout, d.layout);
          d.type = { scale: orientation === 'portrait' ? 0.85 : 1 };
          P.setDesign(d);
        },
        { theme, orientation, names },
      );
      await settle();
      const file = `${OUT}${theme}-${orientation}-${names}.png`;
      await (await page.$('#stage .poster')).screenshot({ path: file });
      if (tag !== 'before' && orientation === 'landscape' && existsSync(`${BEFORE}${theme}-${orientation}-${names}.png`)) {
        if (hash(file) === hash(`${BEFORE}${theme}-${orientation}-${names}.png`)) same += 1;
        else diff.push(`${theme}-${names}`);
      }
    }
  }
}
if (tag !== 'before') check(`よこ向きが 1 画素も変わっていない（同じ ${same}・ちがう ${diff.length}）`, diff.length === 0, diff.join(','));
check('エラー 0 件', errors.length === 0, errors.slice(0, 3).join(' / '));
await browser.close();
done();
