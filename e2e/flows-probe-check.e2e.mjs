/**
 * 小さな確かめ（軽い列）: 台紙ありのスタイルで、測る係（probe）のはみ出しと、画面の測りもののはみ出しが同じか。
 *   E2E_BASE=http://127.0.0.1:5300 node e2e/flows-probe-check.e2e.mjs
 */
import { done } from './lib.mjs';
import { check, open2, openBrowser, settled, until } from './flows-kit.mjs';

const base = process.env.E2E_BASE ?? 'http://127.0.0.1:5300';
const { browser, errors } = await openBrowser();
const s = await open2(browser, base, errors, { solo: true });
const { H } = s;
for (const id of (process.env.THEMES ?? 'shirokuro,lemon,shinya,yuuyake').split(',')) {
  for (const o of ['landscape', 'portrait']) {
    await H.evaluate(
      async ([tid, w]) => {
        const { THEMES } = await import('/src/presets/themes.ts');
        const { presetsFor } = await import('/src/presets/layouts.ts');
        const t = THEMES.find((x) => x.id === tid);
        window.__app.store.applyTheme(t, t.name);
        const p = presetsFor(window.__app.ctx.packs.pack.value).find((x) => x.orientation === w);
        window.__app.store.applyPreset({ ...p, type: { scale: w === 'portrait' ? 0.85 : 1 } });
      },
      [id, o],
    );
    await until(H, ([tid, w]) => window.__app.store.design.value.theme.id === tid && window.__app.store.design.value.orientation === w, [id, o], 5000);
    const m = await settled(H, 20000);
    const pr = await H.evaluate(async () => {
      const ctx = window.__app.ctx;
      const d = window.__app.store.design.value;
      const r = await ctx.probe.value.render({ ...d, stickers: {}, slots: {} }, { pack: ctx.packs.pack.value });
      const f = await ctx.probe.value.fitTypeScale({ ...d, stickers: {}, slots: {} }, ctx.packs.pack.value);
      return { ov: r.metrics ? Math.round(r.metrics.overflowY) : null, fit: f };
    });
    console.log(`  ${id}・${o}: 画面 ${Math.round(m?.overflowY)}px / 測る係 ${pr.ov}px / fitTypeScale ${JSON.stringify(pr.fit)}`);
    check(`${id}・${o}: 測る係と画面のはみ出しが 4px 以内`, m && pr.ov !== null && Math.abs(m.overflowY - pr.ov) <= 4);
  }
}
check('エラー 0 件', errors.length === 0, errors.slice(0, 3).join(' / '));
await browser.close();
done();
