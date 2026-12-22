/**
 * 描画エンジン v2 の見本を刷る（node e2e/engine2-shots.mjs）。
 *
 * ダミーの内容包・よこ向きで、台紙・グラデーション・題目の飾り・面の影・見出しの bar を使った 8 つの見本を、
 *   shots/engine2/<名前>.png        … 画面の描画（幅 1400px）
 *   shots/engine2/<名前>-probe.png  … probe（画面の外で描いた PNG。幅 1400px）
 * に出す。値は sanitizeTheme を通してから当てる（通す前と後で変わった値は表に出す）。
 * さらに、題目のブロックだけを 4 つの飾り × 4 つの地にならべた title-matrix.png と、
 * ふくろ文字を 4 つの書体でならべた title-outline-fonts.png も出す。
 *   --no-probe  probe の PNG を飛ばす
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch, withServer } from './lib.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'shots', 'engine2');
const args = new Set(process.argv.slice(2));
mkdirSync(OUT, { recursive: true });

/** 白い紙のふつうの値に、見本ごとの値を重ねる（ここに書いていない値は、しろくろの素案のまま） */
const SAMPLES = [
  {
    name: 'cobalt-ground',
    palette: { ground: '#1f46e0', paper: '#ffffff', ink: '#101426', accent: '#1f46e0', mark: '#ffe45c', soft: '#eef2ff', line: '#101426' },
    fonts: { title: 'line-seed' },
    titleWeight: 800,
    titleStyle: 'plain',
    heading: 'marker',
    label: 'pill',
    panel: 'open',
    shape: { radius: 28 },
    panelShadow: 'none',
  },
  {
    name: 'tamago-pop',
    palette: { ground: '#ffd43b', paper: '#ffffff', ink: '#1a1a1a', accent: '#e03131', mark: '#ffe066', soft: '#fff9db', line: '#1a1a1a' },
    fonts: { title: 'dela' },
    titleWeight: 400,
    titleStyle: 'outline',
    heading: 'plain',
    label: 'number',
    panel: 'box',
    shape: { radius: 10 },
    panelShadow: 'hard',
    card: { shadow: 'hard' },
  },
  {
    name: 'yoru-card',
    palette: { ground: '#12172b', paper: '#fbfaf5', ink: '#171a2b', accent: '#ff5d8f', mark: '#ffe3ec', soft: '#f1efe6', line: '#171a2b' },
    fonts: { title: 'zen-kaku' },
    titleWeight: 900,
    titleStyle: 'shadow',
    heading: 'bar',
    panel: 'open',
    shape: { radius: 16 },
  },
  {
    name: 'yuuyake',
    palette: { ground: '#ffd6e0', ground2: '#fff1b8', paper: '#ffffff', ink: '#3a2a3a', accent: '#e64980', mark: '#ffe3ec', soft: '#fff5f7', line: '#3a2a3a' },
    background: { kind: 'gradient', strength: 1 },
    fonts: { title: 'kiwi-maru' },
    titleWeight: 500,
    titleStyle: 'marker',
    heading: 'tab',
    panel: 'open',
    shape: { radius: 36 },
    panelShadow: 'soft',
  },
  {
    name: 'mincho-bar',
    palette: { paper: '#ffffff', ink: '#111111', accent: '#c2185b', mark: '#fde2ec' },
    fonts: { title: 'noto-serif' },
    titleWeight: 900,
    titleStyle: 'marker',
    heading: 'bar',
    panel: 'open',
    shape: { radius: 0 },
  },
  {
    name: 'soda-flat-grad',
    palette: { paper: '#f4fbff', ground2: '#dff5ea', ink: '#12303a', accent: '#0b7285', mark: '#c5f6fa', soft: '#ffffff' },
    background: { kind: 'gradient', strength: 1 },
    fonts: { title: 'mplus-rounded' },
    titleWeight: 800,
    heading: 'underline',
    panel: 'fill',
    shape: { radius: 24 },
  },
  {
    name: 'gameboy',
    palette: { ground: '#0f380f', paper: '#e0f8cf', ink: '#0f380f', accent: '#306230', mark: '#c4e8a8', soft: '#d2efba', line: '#0f380f' },
    fonts: { title: 'dotgothic', heading: 'dotgothic', body: 'biz-udp', voice: 'dotgothic' },
    titleStyle: 'shadow',
    heading: 'band',
    label: 'pill',
    panel: 'box',
    shape: { radius: 0 },
    panelShadow: 'hard',
  },
  {
    name: 'showa',
    palette: { paper: '#ffffff', ink: '#1b1b1b', accent: '#d9480f', mark: '#ffe8cc' },
    fonts: { title: 'wdxl', heading: 'wdxl', body: 'noto-sans' },
    titleBand: 'filled',
    titleStyle: 'outline',
    heading: 'band',
    shape: { radius: 4 },
  },
];

/** 題目の地（title-matrix の列） */
const GROUNDS = [
  { name: '明るい紙', theme: { palette: { paper: '#ffffff', ink: '#1a1a1a', accent: '#e03131', mark: '#ffe066', soft: '#fff9db', line: '#1a1a1a' } } },
  { name: '濃い紙', theme: { palette: { paper: '#182033', ink: '#f7f0df', accent: '#ffb347', mark: '#2c3a5c', soft: '#222c45', line: '#f7f0df' } } },
  { name: '濃い台紙', theme: { palette: { ground: '#12172b', paper: '#fbfaf5', ink: '#171a2b', accent: '#e64980', mark: '#ffe3ec', soft: '#f1efe6', line: '#171a2b' } } },
  { name: '帯の上', theme: { titleBand: 'filled', palette: { paper: '#ffffff', ink: '#1a1a1a', accent: '#1f46e0', mark: '#ffe45c', soft: '#eef2ff', line: '#1a1a1a' } } },
];
const STYLES = [
  { style: 'plain', fonts: { title: 'noto-sans' }, titleWeight: 900 },
  { style: 'marker', fonts: { title: 'line-seed' }, titleWeight: 800 },
  { style: 'shadow', fonts: { title: 'mochiy' }, titleWeight: 400 },
  { style: 'outline', fonts: { title: 'dela' }, titleWeight: 400 },
];
const OUTLINE_FONTS = [
  { font: 'dela', w: 400 },
  { font: 'mochiy', w: 400 },
  { font: 'line-seed', w: 800 },
  { font: 'noto-sans', w: 900 },
];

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
    const before = await page.evaluate(() => window.__poster.getMetrics() && window.__posterFit.passes);
    await sleep(180);
    const st = await page.evaluate(() => ({ p: window.__posterFit.passes, f: window.__posterFit.finished, s: document.fonts.status }));
    if (st.p === before && st.f === st.p && st.s === 'loaded') return;
  }
}

/** ページの中で: しろくろの素案に値を重ねて sanitizeTheme を通し、デザインを当てる。変わった値を返す */
function applyInPage(spec) {
  return (async () => {
    const { sanitizeTheme } = await import('/src/contracts/design.ts');
    const { SHIROKURO } = await import('/src/presets/themes.ts');
    const base = JSON.parse(JSON.stringify(SHIROKURO));
    const raw = JSON.parse(JSON.stringify(base));
    raw.id = 'x-' + spec.name;
    raw.name = spec.name.slice(0, 12);
    // 台紙なしの見本は ground を書かない（= 紙と同じ）
    delete raw.palette.ground;
    delete raw.palette.ground2;
    for (const [k, v] of Object.entries(spec)) {
      if (k === 'name') continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) raw[k] = { ...(raw[k] ?? {}), ...v };
      else raw[k] = v;
    }
    const theme = sanitizeTheme(raw, base);
    const changed = [];
    const walk = (a, b, path) => {
      if (a && typeof a === 'object') {
        for (const k of Object.keys(a)) walk(a[k], b?.[k], path ? `${path}.${k}` : k);
        return;
      }
      if (a !== b) changed.push(`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
    };
    for (const k of Object.keys(spec)) if (k !== 'name') walk(raw[k], theme[k], k);
    const d = window.__poster.build({ theme: 'shirokuro', preset: 'yoko-3dan', variant: 'toi', names: 'letter' });
    d.theme = theme;
    window.__poster.setDesign(d);
    window.__e2Design = d;
    return changed;
  })();
}

async function probePng(page) {
  return page.evaluate(async () => {
    const r = await window.__poster.probe.render(window.__e2Design, { pack: window.__poster.getPack(), width: 1400, png: true });
    if (!r.png) return null;
    const buf = new Uint8Array(await r.png.arrayBuffer());
    let s = '';
    for (const c of buf) s += String.fromCharCode(c);
    return { b64: btoa(s), m: r.metrics ? { overflowY: r.metrics.overflowY, fit: r.metrics.fit } : null };
  });
}

/** ページの中で: 描いたポスターの粗さを調べる（カードのすき間・カードのふちと紙のふち・文字と紙のふち） */
function inspectCards() {
  const root = document.querySelector('#stage .poster');
  const k = root.getBoundingClientRect().width / root.offsetWidth;
  const pr = root.getBoundingClientRect();
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: (r.left - pr.left) / k, y: (r.top - pr.top) / k, w: r.width / k, h: r.height / k };
  };
  const ground = root.getAttribute('data-ground') === '1';
  const cards = [...root.querySelectorAll('.p-block')].map((el) => ({ id: el.getAttribute('data-block'), ...rect(el) }));
  // となりどうしのすき間（縦・横で重なっているものどうし）
  const gaps = [];
  for (const a of cards)
    for (const b of cards) {
      if (a === b) continue;
      const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      if (overlapY > 40 && b.x >= a.x + a.w - 1) {
        const g = b.x - (a.x + a.w);
        if (!cards.some((c) => c !== a && c !== b && c.x >= a.x + a.w - 1 && c.x + c.w <= b.x + 1 && Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y) > 40)) gaps.push({ a: a.id, b: b.id, dir: 'x', g: Math.round(g * 10) / 10 });
      }
      if (overlapX > 40 && b.y >= a.y + a.h - 1) {
        const g = b.y - (a.y + a.h);
        if (!cards.some((c) => c !== a && c !== b && c.y >= a.y + a.h - 1 && c.y + c.h <= b.y + 1 && Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x) > 40)) gaps.push({ a: a.id, b: b.id, dir: 'y', g: Math.round(g * 10) / 10 });
      }
    }
  const W = root.offsetWidth;
  const H = root.offsetHeight;
  const edge = cards.reduce((m, c) => Math.min(m, c.x, c.y, W - (c.x + c.w), H - (c.y + c.h)), Infinity);
  // 文字（行）が紙のふちに近すぎないか
  let textEdge = Infinity;
  root.querySelectorAll('.p-fl, .p-p, .p-small, .p-ref').forEach((el) => {
    const r = rect(el);
    if (r.w === 0) return;
    textEdge = Math.min(textEdge, r.x, r.y, W - (r.x + r.w), H - (r.y + r.h));
  });
  // 影のぶんも、紙の中に収まるか
  let shadowOut = 0;
  root.querySelectorAll('.p-block, .p-title').forEach((el) => {
    const sh = getComputedStyle(el).boxShadow;
    const m = sh && sh !== 'none' ? sh.match(/(-?\d+(?:\.\d+)?)px (-?\d+(?:\.\d+)?)px/) : null;
    if (!m) return;
    const r = rect(el);
    shadowOut = Math.max(shadowOut, r.x + r.w + parseFloat(m[1]) - W, r.y + r.h + parseFloat(m[2]) - H);
  });
  return { ground, gaps, edge: Math.round(edge), textEdge: Math.round(textEdge), shadowOut };
}

const rows = [];

await withServer(5311, async (base) => {
  const { browser, newPage, errors } = await launch();
  const page = await newPage({ viewport: { width: 1460, height: 1200 } });
  const k = 1400 / 4494;
  await page.goto(`${base}/demo/poster.html?k=${k}`);
  await page.waitForFunction(() => window.__poster && document.querySelector('#stage .poster') && window.__poster.getPack(), null, { timeout: 60000 });
  await settle(page);

  for (const spec of SAMPLES) {
    const errBefore = errors.length;
    const changed = await page.evaluate(applyInPage, spec);
    await settle(page);
    const m = await page.evaluate(() => window.__poster.getMetrics());
    const insp = await page.evaluate(inspectCards);
    const el = await page.$('#stage .poster');
    await el.screenshot({ path: join(OUT, `${spec.name}.png`) });
    let pm = null;
    if (!args.has('--no-probe')) {
      const r = await probePng(page);
      check(`${spec.name}: probe の PNG ができる`, !!r);
      if (r) {
        writeFileSync(join(OUT, `${spec.name}-probe.png`), Buffer.from(r.b64, 'base64'));
        pm = r.m;
      }
    }
    check(`${spec.name}: エラーなし`, errors.length === errBefore, errors.slice(errBefore).join(' / '));
    check(`${spec.name}: 1 行に収まらない行が無い`, m.fit.broken === 0, `broken=${m.fit.broken}`);
    check(`${spec.name}: 紙に収まる`, m.overflowY <= 0, `overflowY=${m.overflowY}`);
    check(`${spec.name}: 文字は紙のふちから 70px より内側`, insp.textEdge >= 70, `textEdge=${insp.textEdge}`);
    check(`${spec.name}: 影が紙からはみ出さない`, insp.shadowOut <= 0, `shadowOut=${insp.shadowOut}`);
    if (insp.ground) {
      const gs = insp.gaps.map((g) => g.g);
      check(`${spec.name}: カードのすき間が 24px 以上`, gs.every((g) => g >= 24), JSON.stringify(insp.gaps));
      check(`${spec.name}: カードのすき間がそろう（差 2px 以内）`, Math.max(...gs) - Math.min(...gs) <= 2, gs.join(','));
    }
    if (pm) check(`${spec.name}: probe と画面で測りが同じ`, pm.overflowY === m.overflowY && pm.fit.broken === m.fit.broken, `probe=${JSON.stringify(pm)} screen=${m.overflowY}`);
    rows.push({ name: spec.name, overflowY: m.overflowY, shrunk: m.fit.shrunk, broken: m.fit.broken, minBodyMm: m.minBodyMm, minTextMm: m.minTextMm, figureScale: Math.round(m.figureScale * 1000) / 1000, gaps: [...new Set(insp.gaps.map((g) => g.g))].join('/'), cardEdge: insp.edge, textEdge: insp.textEdge, sanitized: changed.join('; ') });
  }

  // ── 題目の飾り × 地（16 個）と、ふくろ文字 × 書体（4 個）
  const titleShot = async (spec) => {
    await page.evaluate(applyInPage, spec);
    await settle(page);
    const m = await page.evaluate(() => window.__poster.getMetrics());
    const style = await page.evaluate(() => document.querySelector('#stage .poster').getAttribute('data-title-style'));
    const el = await page.$('#stage .poster');
    const box = await el.boundingBox();
    // 題目の左（h1 と副題）だけを、細部が見える大きさで切り出す
    const kk = box.width / 4494;
    const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: 2700 * kk, height: 560 * kk } });
    return { png: png.toString('base64'), m, style };
  };
  await page.setViewportSize({ width: 2400, height: 1800 });
  await page.goto(`${base}/demo/poster.html?k=0.5`);
  await page.waitForFunction(() => window.__poster && window.__poster.getPack(), null, { timeout: 60000 });
  await settle(page);
  const cells = [];
  for (const st of STYLES) {
    for (const g of GROUNDS) {
      const spec = { name: `m-${st.style}`, ...g.theme, palette: g.theme.palette, fonts: st.fonts, titleWeight: st.titleWeight, titleStyle: st.style };
      const r = await titleShot(spec);
      check(`題目 ${st.style} × ${g.name}: 1 行に収まる`, r.m.fit.broken === 0, `broken=${r.m.fit.broken}`);
      cells.push({ label: `${st.style}（${st.fonts.title}）× ${g.name}${r.style !== st.style ? ` → ${r.style}` : ''}`, png: r.png });
    }
  }
  const fontCells = [];
  for (const f of OUTLINE_FONTS) {
    const r = await titleShot({ name: 'm-outline', palette: GROUNDS[0].theme.palette, fonts: { title: f.font }, titleWeight: f.w, titleStyle: 'outline' });
    fontCells.push({ label: `outline × ${f.font} ${f.w}`, png: r.png });
  }
  const sheet = async (list, cols, file) => {
    const p2 = await newPage({ viewport: { width: cols * 920 + 40, height: 800 } });
    await p2.setContent(
      `<body style="margin:0;background:#e9e9e9;font:22px system-ui"><div style="display:grid;grid-template-columns:repeat(${cols},900px);gap:20px;padding:20px">${list
        .map((c) => `<figure style="margin:0"><img src="data:image/png;base64,${c.png}" style="width:900px;display:block;box-shadow:0 0 0 1px #bbb"><figcaption style="padding:6px 2px">${c.label}</figcaption></figure>`)
        .join('')}</div></body>`,
    );
    await p2.waitForLoadState('load');
    await p2.screenshot({ path: join(OUT, file), fullPage: true });
    await p2.close();
  };
  await sheet(cells, 4, 'title-matrix.png');
  await sheet(fontCells, 2, 'title-outline-fonts.png');

  check('ページのエラーなし', errors.length === 0, errors.slice(0, 3).join(' / '));
  await browser.close();
});

console.log('\n名前\toverflowY\tshrunk\tbroken\t本文mm\t小さい字mm\t図\tすき間\tカードのふち\t文字のふち\tsanitize で変わった値');
for (const r of rows) console.log([r.name, r.overflowY, r.shrunk, r.broken, r.minBodyMm, r.minTextMm, r.figureScale, r.gaps, r.cardEdge, r.textEdge, r.sanitized || '（なし）'].join('\t'));
writeFileSync(join(OUT, 'metrics.json'), JSON.stringify(rows, null, 1));
done();
