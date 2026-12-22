/**
 * たて向きの確かめと見本（node e2e/portrait-shots.mjs）。役 F。
 *
 * 1. 向きごとの内容（内容包の byOrientation）: 試験用の内容包 e2e/fixtures/tate-pack.json（たて用に組み直した図と、たて用のならべ方を持つ）で、
 *    よこ → たて → よこ と切りかえて、図・ならべ方が切りかわること。probe（画面の外で測る係）・PDF も、たての内容で描くこと。
 * 2. 目標の表: ダミーの内容包で、16 のスタイル × 呼び名 2 × タイトル 3 × 向き 2 を、planFit（はみ出しを自動調整）に通した結果
 *    （文字の倍率から探し始めるのは 1.0。画面の向きのカードと同じ）→ shots/portrait/table.json と、標準出力の表
 * 3. 絵: shots/portrait/ に tate-<スタイル>.png・yoko-<スタイル>.png（planFit を当てたあと）、tate-after.png（プレーン）、
 *    tate-sushi-katari.png（すしの名前・いちばん長いタイトルの案）、pack-tate.png・pack-yoko.png（試験用の内容包）
 *   --no-table  表を飛ばす　--no-shots  絵を飛ばす　--no-pdf  PDF を飛ばす
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch, withServer } from './lib.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'shots', 'portrait');
const args = new Set(process.argv.slice(2));
mkdirSync(OUT, { recursive: true });
const FIXTURE = JSON.parse(readFileSync(join(ROOT, 'e2e', 'fixtures', 'tate-pack.json'), 'utf8'));
const DUMMY = JSON.parse(readFileSync(join(ROOT, 'public', 'packs', 'dummy.json'), 'utf8'));

async function settle(page) {
  await sleep(120);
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
    await sleep(180);
    const st = await page.evaluate(() => ({ p: window.__posterFit.passes, f: window.__posterFit.finished, s: document.fonts.status }));
    if (st.p === before && st.f === st.p && st.s === 'loaded') return;
  }
}

/** ページの中で: 内容包とならべ方（presetFor）からデザインを作って当てる。knobs があれば当てる */
function show(o) {
  return (async () => {
    const { presetFor } = await import('/src/presets/layouts.ts');
    const { normalizeLayout } = await import('/src/contracts/design.ts');
    const P = window.__poster;
    if (o.pack) P.setPack(o.pack);
    const pack = o.pack ?? P.getPack();
    const pre = presetFor(pack, o.orientation);
    const d = P.build({ theme: o.theme, preset: o.orientation === 'portrait' ? 'tate-zu-chuo' : 'yoko-3dan', variant: o.variant, names: o.names });
    d.layout = normalizeLayout(pre.layout, d.layout);
    d.type = { scale: o.knobs?.typeScale ?? 1 };
    d.figure = { maxScale: o.knobs?.figureMaxScale ?? pre.figure?.maxScale ?? 1.3 };
    if (o.knobs) d.theme = { ...d.theme, density: o.knobs.density };
    P.setDesign(d);
    window.__pd = d;
  })();
}

/** ページの中で: 画面に出ているものを読む */
function readStage() {
  const root = document.querySelector('#stage .poster');
  const fig = root.querySelector('[data-figscale]');
  const splits = [...root.querySelectorAll('[data-split]')].map((e) => e.getAttribute('data-split'));
  return { orientation: root.getAttribute('data-orientation'), figW: fig ? fig.offsetWidth : 0, figScale: fig ? Number(fig.getAttribute('data-figscale')) : 0, splits, blocks: [...root.querySelectorAll('[data-block]')].map((e) => e.getAttribute('data-block')) };
}

/** ページの中で: planFit を probe で測って回す（画面の「はみ出しを自動調整」と同じ） */
function planInPage(o) {
  return (async () => {
    const { planFit } = await import('/src/poster/fitplan.ts');
    const { presetFor, presetsFor } = await import('/src/presets/layouts.ts');
    const { normalizeLayout } = await import('/src/contracts/design.ts');
    const P = window.__poster;
    const pack = P.getPack();
    const pre = presetFor(pack, o.orientation);
    const d = P.build({ theme: o.theme, preset: pre.id === 'tate-zu-chuo' || pre.id === 'yoko-3dan' ? pre.id : o.orientation === 'portrait' ? 'tate-zu-chuo' : 'yoko-3dan', variant: o.variant, names: o.names });
    d.layout = normalizeLayout(pre.layout, d.layout);
    d.type = { scale: 1 };
    d.figure = { maxScale: pre.figure?.maxScale ?? 1.3 };
    const measure = async (x) => {
      const r = await P.probe.render({ ...x, stickers: {}, slots: {} }, { pack, purpose: 'portrait-shots' });
      return r.cancelled ? null : r.metrics;
    };
    const m0 = await measure(d);
    const plan = await planFit(d, measure, { presets: presetsFor(pack) });
    const out = { m0: m0?.overflowY ?? null, density0: d.theme.density };
    if (plan && plan.fits) {
      const m = await measure({ ...d, type: { scale: plan.knobs.typeScale }, theme: { ...d.theme, density: plan.knobs.density }, figure: { maxScale: plan.knobs.figureMaxScale } });
      Object.assign(out, { fits: true, knobs: plan.knobs, overflowY: plan.overflowY, minBodyMm: m?.minBodyMm, minTextMm: m?.minTextMm, broken: m?.fit.broken, tooNarrow: m?.tooNarrow });
    } else if (plan) Object.assign(out, { fits: false, knobs: plan.best.knobs, overflowY: plan.best.overflowY, readable: plan.best.readable });
    return out;
  })();
}

const THEMES_FALLBACK = ['shirokuro'];
const bodyMm = (s) => Math.round(40 * (25.4 / 96) * s * 10) / 10;

// E2E_BASE があれば、立っている開発サーバー（共有の 5300 など）を使う（自分でサーバーを立てない）
const serve = process.env.E2E_BASE ? (_port, fn) => fn(process.env.E2E_BASE) : withServer;

await serve(5357, async (base) => {
  const { browser, newPage, errors } = await launch();
  const page = await newPage({ viewport: { width: 1460, height: 2100 } });
  await page.goto(`${base}/demo/poster.html?k=${1400 / 4494}`);
  await page.waitForFunction(() => window.__poster && document.querySelector('#stage .poster') && window.__poster.getPack(), null, { timeout: 60000 });
  await settle(page);
  const allThemes = (await page.evaluate(() => window.__poster.themes)) ?? THEMES_FALLBACK;
  // THEMES=a,b で一部だけ（表を分けて測るとき）。--only-table は 1・3 を飛ばす
  const themes = process.env.THEMES ? allThemes.filter((t) => process.env.THEMES.split(',').includes(t)) : allThemes;
  const onlyTable = args.has('--only-table');

  // ── 1. 向きごとの内容（試験用の内容包）
  if (!onlyTable && !args.has('--no-pack')) {
  console.log('\n向きごとの内容（e2e/fixtures/tate-pack.json）');
  const tateFigW = FIXTURE.byOrientation.portrait.blocks.kekka.size.w;
  const yokoFigW = FIXTURE.blocks.kekka.size.w;
  const seen = [];
  for (const orientation of ['landscape', 'portrait', 'landscape']) {
    const errBefore = errors.length;
    await page.evaluate(show, { pack: FIXTURE, orientation, theme: 'shirokuro', variant: 'toi', names: 'letter' });
    await settle(page);
    const s = await page.evaluate(readStage);
    const m = await page.evaluate(() => window.__poster.getMetrics());
    seen.push(s);
    const want = orientation === 'portrait' ? tateFigW : yokoFigW;
    check(`${orientation}: 図はその向きの図（幅 ${want}）`, s.figW === want, `figW=${s.figW}`);
    check(`${orientation}: ならべ方はその向きのもの`, orientation === 'portrait' ? s.splits.includes('side') === false && s.splits.includes('right') : s.splits.includes('mid'), s.splits.join(','));
    check(`${orientation}: ブロックが 11 個ある`, s.blocks.length === 11, s.blocks.join(','));
    check(`${orientation}: 図の幅の下限は、その向きの図から（tooNarrow なし）`, m.tooNarrow.length === 0, m.tooNarrow.join(','));
    check(`${orientation}: 1 行に収まらない行が無い`, m.fit.broken === 0, `broken=${m.fit.broken}`);
    check(`${orientation}: エラーなし`, errors.length === errBefore, errors.slice(errBefore).join(' / '));
    if (!args.has('--no-shots') && seen.length <= 2) await (await page.$('#stage .poster')).screenshot({ path: join(OUT, orientation === 'portrait' ? 'pack-tate.png' : 'pack-yoko.png') });
  }
  check('よこ → たて → よこ で、よこに戻ると同じ', JSON.stringify(seen[0]) === JSON.stringify(seen[2]));
  // probe（画面の外で測る係）も、たての内容で描く
  const pr = await page.evaluate(async (fixture) => {
    const P = window.__poster;
    const { presetFor } = await import('/src/presets/layouts.ts');
    const d = { ...window.__pd, orientation: 'portrait', layout: presetFor(fixture, 'portrait').layout, figure: { maxScale: 1 } };
    const r = await P.probe.render(d, { pack: fixture, purpose: 'pt' });
    const dl = await P.probe.render({ ...d, orientation: 'landscape', layout: presetFor(fixture, 'landscape').layout, figure: { maxScale: 1.3 } }, { pack: fixture, purpose: 'pt' });
    return { tate: r.metrics?.blocks.kekka?.w ?? 0, figT: r.metrics?.figureScale ?? 0, figL: dl.metrics?.figureScale ?? 0 };
  }, FIXTURE);
  // 図の倍率 = 図のブロックの中の幅 / 図の幅。たての図（2914）なら 1 前後、よこの図（2380）を同じ幅に置けば 1.2 前後になる
  check('probe: たては、たての図の幅で倍率が決まる', pr.figT > 0 && Math.abs(pr.figT - Math.min(1, (pr.tate) / tateFigW)) < 0.03, JSON.stringify(pr));
  check('probe: よこは、よこの図', pr.figL > 0 && pr.figL <= 1.3, JSON.stringify(pr));

  // PDF（たて・試験用の内容包）: A0 のたて・1 ページ・文字が文字のまま・たての図の札が入っている
  if (!args.has('--no-pdf')) {
    await page.evaluate(show, { pack: FIXTURE, orientation: 'portrait', theme: 'shirokuro', variant: 'toi', names: 'letter' });
    await page.evaluate(() => window.__poster.setMode('print'));
    await settle(page);
    await page.evaluate(() => window.__poster.preparePrint());
    const tmp = join(ROOT, '.tmp');
    mkdirSync(tmp, { recursive: true });
    const file = join(tmp, 'portrait-pack.pdf');
    await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
    await page.evaluate(() => window.__poster.cleanupPrint());
    await page.evaluate(() => window.__poster.setMode('screen'));
    const info = execFileSync('pdfinfo', [file]).toString();
    const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
    const [, pw, ph] = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info) ?? [];
    const text = execFileSync('pdftotext', [file, '-']).toString();
    const card = FIXTURE.byOrientation.portrait.blocks.kekka.cards[0].things[0].replace(/[{}]/g, '').slice(0, 6);
    check('PDF たて: 1 ページ・A0 のたて', pages === 1 && Math.abs(Number(pw) - 2383.9) < 3 && Math.abs(Number(ph) - 3370.4) < 3, `${pages} ${pw}×${ph}`);
    check('PDF たて: 文字が文字のまま（図のカードの文字も）', text.includes(FIXTURE.blocks.toi.label) && text.includes(card), card);
    if (!args.has('--no-shots')) execFileSync('pdftoppm', ['-png', '-r', '12', '-singlefile', file, join(OUT, 'pack-tate-pdf')]);
    rmSync(file, { force: true });
  }
  await page.evaluate((p) => window.__poster.setPack(p), DUMMY);
  await settle(page);
  }

  // ── 2. 目標の表
  const table = [];
  if (!args.has('--no-table')) {
    console.log('\n目標の表（ダミー・planFit。文字は 1.0 から探す）');
    for (const orientation of ['portrait', 'landscape']) {
      for (const theme of themes) {
        for (const names of ['letter', 'sushi']) {
          for (const variant of ['toi', 'ketsuron', 'katari']) {
            const r = await page.evaluate(planInPage, { orientation, theme, names, variant });
            table.push({ orientation, theme, names, variant, ...r });
          }
        }
      }
    }
    writeFileSync(join(OUT, process.env.THEMES ? `table-${themes[0]}.json` : 'table.json'), JSON.stringify(table, null, 1));
    console.log('向き\tスタイル\t呼び名\tタイトル\t収まる\t文字\t本文mm\t余白\t図\tはみ出し(1.0)\t余り/はみ出し');
    for (const r of table) console.log([r.orientation === 'portrait' ? 'たて' : 'よこ', r.theme, r.names, r.variant, r.fits ? '○' : '×', r.knobs?.typeScale, r.knobs ? bodyMm(r.knobs.typeScale) : '', r.knobs?.density, r.knobs?.figureMaxScale, r.m0, r.overflowY].join('\t'));
    for (const o of ['portrait', 'landscape']) {
      const rs = table.filter((r) => r.orientation === o);
      const fit = rs.filter((r) => r.fits);
      const by = {};
      for (const r of fit) by[r.knobs.typeScale] = (by[r.knobs.typeScale] ?? 0) + 1;
      console.log(`${o}: ${rs.length} 通り中 ${fit.length} が収まって読める。文字の倍率の内訳 ${JSON.stringify(by)}。収まらない ${rs.length - fit.length}（いちばん悪いはみ出し ${Math.max(0, ...rs.filter((r) => !r.fits).map((r) => r.overflowY))}px）`);
      check(`${o}: 収まるときは、読める大きさ・1 行に収まらない行なし・下限を割る幅なし`, fit.every((r) => r.minBodyMm >= 8.95 && r.broken === 0 && r.tooNarrow.length === 0), JSON.stringify(fit.filter((r) => !(r.minBodyMm >= 8.95 && r.broken === 0 && r.tooNarrow.length === 0)).slice(0, 3)));
    }
    if (!process.env.THEMES) check('よこ: 全部が収まって読める', table.filter((r) => r.orientation === 'landscape').every((r) => r.fits));
  }

  // ── 3. 絵
  if (!args.has('--no-shots') && !onlyTable) {
    const shot = async (o, file) => {
      let knobs = table.find((r) => r.orientation === o.orientation && r.theme === o.theme && r.names === o.names && r.variant === o.variant)?.knobs;
      if (!knobs) {
        // 表を測っていない回は、前の回の表（shots/portrait/table.json）があれば、それを使う
        try {
          knobs = JSON.parse(readFileSync(join(OUT, 'table.json'), 'utf8')).find((r) => r.orientation === o.orientation && r.theme === o.theme && r.names === o.names && r.variant === o.variant)?.knobs;
        } catch {
          knobs = undefined;
        }
      }
      if (!knobs) knobs = (await page.evaluate(planInPage, o)).knobs;
      await page.evaluate(show, { ...o, knobs });
      await settle(page);
      await (await page.$('#stage .poster')).screenshot({ path: join(OUT, file) });
    };
    for (const theme of themes) {
      await shot({ orientation: 'portrait', theme, names: 'letter', variant: 'toi' }, `tate-${theme}.png`);
      await shot({ orientation: 'landscape', theme, names: 'letter', variant: 'toi' }, `yoko-${theme}.png`);
    }
    await shot({ orientation: 'portrait', theme: 'shirokuro', names: 'letter', variant: 'toi' }, 'tate-after.png');
    await shot({ orientation: 'portrait', theme: 'shirokuro', names: 'sushi', variant: 'katari' }, 'tate-sushi-katari.png');
  }
  check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  await browser.close();
});
done();
