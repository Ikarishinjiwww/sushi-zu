/**
 * 色の組・フォントの組の見本を刷る（node e2e/lookaxes-shots.mjs [--colors] [--fonts] [--only=mint,shinya] [--picker]）。
 *
 *   shots/lookaxes/colors-<スタイル id>.png … そのスタイルを、もとの色 + ぜんぶの色の組でならべた 1 枚
 *   shots/lookaxes/fonts-<スタイル id>.png  … そのスタイルを、もとの書体 + ぜんぶのフォントの組でならべた 1 枚
 *   shots/lookaxes/picker-color-1280.png・picker-font-1280.png … 部品（demo/look.html）
 * ダミーの内容包・よこ向き。フォントの組は、用紙に収まるまで文字の倍率を 0.05 ずつ下げて描く（画面のプレビューと同じ考え方）。
 * 引数なしなら、ぜんぶ。
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch, withServer } from './lib.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'shots', 'lookaxes');
mkdirSync(OUT, { recursive: true });
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const all = !has('--colors') && !has('--fonts') && !has('--picker');
const only = (argv.find((a) => a.startsWith('--only=')) ?? '').slice(7).split(',').filter(Boolean);

async function settle(page) {
  await sleep(100);
  await page.waitForFunction(
    () => {
      const f = window.__posterFit;
      const m = window.__poster?.getMetrics();
      return !!f && f.finished === f.passes && f.passes > 0 && !!m && m.fontsReady && document.fonts.status === 'loaded';
    },
    null,
    { timeout: 60000, polling: 50 },
  );
  for (let i = 0; i < 20; i += 1) {
    const before = await page.evaluate(() => window.__posterFit.passes);
    await sleep(150);
    const st = await page.evaluate(() => ({ p: window.__posterFit.passes, f: window.__posterFit.finished, s: document.fonts.status }));
    if (st.p === before && st.f === st.p && st.s === 'loaded') return;
  }
}

/** ページの中で: スタイル id と、色の組・フォントの組（なければもとのまま）からテーマを作り、文字の倍率 scale で描く */
function applyInPage(spec) {
  return (async () => {
    const { THEMES } = await import('/src/presets/themes.ts');
    const { colorwayById, recolor } = await import('/src/presets/colorways.ts');
    const { typesetById, retype } = await import('/src/presets/typesets.ts');
    const { sanitizeTheme } = await import('/src/contracts/design.ts');
    let theme = THEMES.find((t) => t.id === spec.theme);
    if (spec.color) theme = recolor(theme, colorwayById(spec.color));
    if (spec.font) theme = retype(theme, typesetById(spec.font));
    const same = JSON.stringify(sanitizeTheme(theme, THEMES[0])) === JSON.stringify(theme);
    const d = window.__poster.build({ theme: 'shirokuro', preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
    d.theme = theme;
    d.type.scale = spec.scale ?? 1;
    window.__poster.setDesign(d);
    return { same };
  })();
}

// 共有の開発サーバー（E2E_BASE、例 http://127.0.0.1:5300）があれば、それを使う（自分でサーバーを立てない）
const serve = (fn) => (process.env.E2E_BASE ? fn(process.env.E2E_BASE.replace(/\/$/, '')) : withServer(5356, fn));
await serve(async (base) => {
  const { browser, newPage, errors } = await launch();
  const W = 1000;
  const page = await newPage({ viewport: { width: W + 60, height: 900 } });
  await page.goto(`${base}/demo/poster.html?k=${W / 4494}`);
  await page.waitForFunction(() => window.__poster && document.querySelector('#stage .poster') && window.__poster.getPack(), null, { timeout: 60000 });
  await settle(page);
  const ids = await page.evaluate(async () => (await import('/src/presets/themes.ts')).THEMES.map((t) => t.id));
  const cws = await page.evaluate(async () => (await import('/src/presets/colorways.ts')).COLORWAYS.map((c) => ({ id: c.id, name: c.name, dots: c.dots })));
  const tss = await page.evaluate(async () => (await import('/src/presets/typesets.ts')).TYPESETS.map((c) => ({ id: c.id, name: c.name })));
  const names = await page.evaluate(async () => Object.fromEntries((await import('/src/presets/themes.ts')).THEMES.map((t) => [t.id, t.name])));

  const shoot = async (spec) => {
    let scale = 1;
    let r;
    let m;
    for (;;) {
      r = await page.evaluate(applyInPage, { ...spec, scale });
      await settle(page);
      m = await page.evaluate(() => window.__poster.getMetrics());
      if (m.overflowY <= 0 || scale <= 0.851 || !spec.fit) break;
      scale = Math.round((scale - 0.05) * 100) / 100;
    }
    const el = await page.$('#stage .poster');
    const png = (await el.screenshot()).toString('base64');
    return { png, same: r.same, overflowY: m.overflowY, broken: m.fit.broken, scale };
  };

  const sheet = async (cells, file, title) => {
    const cols = 3;
    const p2 = await newPage({ viewport: { width: cols * 820 + 40, height: 800 } });
    await p2.setContent(
      `<body style="margin:0;background:#dcdcdc;font:24px system-ui,sans-serif"><h1 style="font-size:30px;margin:20px 24px 0">${title}</h1><div style="display:grid;grid-template-columns:repeat(${cols},800px);gap:20px;padding:20px">${cells
        .map(
          (c) =>
            `<figure style="margin:0"><img src="data:image/png;base64,${c.png}" style="width:800px;display:block;box-shadow:0 0 0 1px #aaa"><figcaption style="padding:6px 2px;display:flex;gap:8px;align-items:center">${(c.dots ?? [])
              .map((d) => `<span style="width:18px;height:18px;border-radius:50%;background:${d};box-shadow:0 0 0 1px rgba(0,0,0,.25)"></span>`)
              .join('')}<b>${c.label}</b><span style="color:#555">${c.note ?? ''}</span></figcaption></figure>`,
        )
        .join('')}</div></body>`,
    );
    await p2.waitForLoadState('load');
    await p2.screenshot({ path: join(OUT, file), fullPage: true });
    await p2.close();
  };

  for (const id of ids) {
    if (only.length && !only.includes(id)) continue;
    if (all || has('--colors')) {
      const cells = [];
      const o = await shoot({ theme: id });
      cells.push({ label: '元の色', png: o.png });
      for (const c of cws) {
        const before = errors.length;
        const r = await shoot({ theme: id, color: c.id });
        check(`${id} × 色「${c.name}」: sanitizeTheme で変わらない`, r.same);
        check(`${id} × 色「${c.name}」: エラーなし`, errors.length === before, errors.slice(before).join(' / '));
        const shown = await page.evaluate(async ([tid, cid]) => {
          const { THEMES } = await import('/src/presets/themes.ts');
          const { availableColorways } = await import('/src/presets/colorways.ts');
          return availableColorways(THEMES.find((t) => t.id === tid)).some((c) => c.id === cid);
        }, [id, c.id]);
        cells.push({ label: c.name, dots: c.dots, png: r.png, note: shown ? '' : '（このスタイルには出さない）' });
      }
      await sheet(cells, `colors-${id}.png`, `${names[id]}（${id}）× 色`);
    }
    if (all || has('--fonts')) {
      const cells = [];
      const o = await shoot({ theme: id, fit: true });
      cells.push({ label: '元のフォント', png: o.png, note: o.scale !== 1 ? `文字 ×${o.scale}` : '' });
      for (const t of tss) {
        const before = errors.length;
        const r = await shoot({ theme: id, font: t.id, fit: true });
        check(`${id} × フォント「${t.name}」: sanitizeTheme で変わらない`, r.same);
        check(`${id} × フォント「${t.name}」: 1 行に収まらない行が無い`, r.broken === 0, `broken=${r.broken}`);
        check(`${id} × フォント「${t.name}」: エラーなし`, errors.length === before, errors.slice(before).join(' / '));
        cells.push({ label: t.name, png: r.png, note: `${r.scale !== 1 ? `文字 ×${r.scale}` : ''}${r.overflowY > 0 ? ` はみ出し ${Math.round(r.overflowY)}px` : ''}` });
      }
      await sheet(cells, `fonts-${id}.png`, `${names[id]}（${id}）× フォント`);
    }
  }

  if (all || has('--picker')) {
    for (const what of ['color', 'font']) {
      for (const [w, h] of [
        [1280, 720],
        [1093, 520],
      ]) {
        const p3 = await newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
        await p3.goto(`${base}/demo/look.html?what=${what}`);
        await p3.waitForFunction(() => document.querySelectorAll('[data-testid="theme-card"] img').length >= 4, null, { timeout: 90000 }).catch(() => undefined);
        await sleep(800);
        await p3.screenshot({ path: join(OUT, `picker-${what}-${w}.png`) });
        await p3.close();
      }
    }
  }

  check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  await browser.close();
});
done();
