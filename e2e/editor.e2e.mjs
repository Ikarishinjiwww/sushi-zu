/**
 * 編集の舞台を本物のブラウザで確かめる。
 *   node e2e/editor.e2e.mjs
 * 同じ context に 2 つのページ（同じ単機モードの部屋に、別の uid で）。画面 1280×600 と 1920×1080、それに指（タッチ）で 1 回。
 * 絵（スクリーンショット）は shots/editor/ に出す。
 */
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, chromium, done, withServer } from './lib.mjs';

const PORT = 5185;
const SHOTS = new URL('../shots/editor/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const UID_A = 'aaaaaaaaaaaaaaaa';
const UID_B = 'bbbbbbbbbbbbbbbb';
const errors = [];

function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`${who} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${who} console: ${m.text()}`);
  });
}

async function until(page, fn, arg, timeout = 6000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

const shot = (page, name) => page.screenshot({ path: `${SHOTS}${name}.png` });

// ── ページの中を読む
const design = (page) => page.evaluate(() => JSON.stringify(window.__editor.store.design.value));
const layout = (page) => page.evaluate(() => window.__editor.store.design.value.layout);
const locks = (page) => page.evaluate(() => Object.keys(window.__editor.store.locks.value));
const view = (page) => page.evaluate(() => window.__editor.handle().view());
const leaves = (n) => (n.block ? [n.block] : n.children.flatMap(leaves));
function findSplit(n, id) {
  if (n.block) return null;
  if (n.id === id) return n;
  for (const c of n.children) {
    const f = findSplit(c, id);
    if (f) return f;
  }
  return null;
}
/** ブロックの画面の四角（クライアント座標） */
const blockBox = (page, id) =>
  page.evaluate((id) => {
    const r = window.__editor.metrics.value?.blocks[id];
    if (!r) return null;
    const h = window.__editor.handle();
    const a = h.toClient(r.x, r.y);
    const b = h.toClient(r.x + r.w, r.y + r.h);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }, id);
const posterToClient = (page, x, y) => page.evaluate(([x, y]) => window.__editor.handle().toClient(x, y), [x, y]);

async function settled(a, b, label) {
  let same = false;
  for (let i = 0; i < 60 && !same; i += 1) {
    same = (await design(a)) === (await design(b));
    if (!same) await sleep(50);
  }
  check(`${label}: 2 つのページのデザインが同じ`, same);
  let free = false;
  for (let i = 0; i < 40 && !free; i += 1) {
    free = (await locks(a)).length === 0 && (await locks(b)).length === 0;
    if (!free) await sleep(50);
  }
  check(`${label}: ロックが残っていない`, free, `${await locks(a)} / ${await locks(b)}`);
}

async function glide(page, from, to, steps = 14) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await sleep(16);
  }
}

async function ready(page) {
  return until(page, () => {
    const e = window.__editor;
    return !!(e && e.handle() && e.metrics.value && e.metrics.value.fontsReady && Object.keys(e.metrics.value.blocks).length >= 10 && e.store.me.value && e.store.assets.value.length >= 3);
  }, null, 20000);
}

async function setTool(page, t) {
  await page.evaluate((t) => (window.__editor.tool.value = t), t);
  await sleep(60);
}

async function resetDesign(a, b) {
  await a.evaluate(async () => {
    const { LAYOUT_PRESETS } = await import('/src/presets/layouts.ts');
    const { THEMES } = await import('/src/presets/themes.ts');
    const st = window.__editor.store;
    st.applyPreset(LAYOUT_PRESETS[0]);
    st.applyTheme(THEMES[0]);
    for (const id of Object.keys(st.design.value.stickers)) st.removeSticker(id);
    window.__editor.handle().fit();
  });
  await b.evaluate(() => window.__editor.handle().fit());
  await until(a, () => window.__editor.metrics.value && window.__editor.metrics.value.splits.main);
  await until(b, () => window.__editor.metrics.value && window.__editor.metrics.value.splits.main);
  await sleep(350);
}

// ───────────── マウスで ─────────────

async function mousePass(base, vw, vh) {
  const tag = `${vw}x${vh}`;
  console.log(`\n── ${tag}`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, locale: 'ja-JP', deviceScaleFactor: 1 });
  const a = await context.newPage();
  watch(a, `A${tag}`);
  await a.goto(`${base}/demo/editor.html?as=${UID_A}&name=${encodeURIComponent('あお')}`);
  check(`${tag}: A が開いた`, await ready(a));
  const url = a.url();
  const b = await context.newPage();
  watch(b, `B${tag}`);
  await b.goto(url.replace(`as=${UID_A}`, `as=${UID_B}`).replace(encodeURIComponent('あお'), encodeURIComponent('みどり')));
  check(`${tag}: B が同じ部屋に入った`, await ready(b));
  await resetDesign(a, b);
  await settled(a, b, `${tag} はじめ`);

  // ── (b) 下限を割る場所には置けない: kekka を toi の中へ
  await setTool(a, 'layout');
  {
    const k = await blockBox(a, 'kekka');
    const t = await blockBox(a, 'toi');
    const before = JSON.stringify(await layout(a));
    await glide(a, { x: k.cx, y: k.cy }, { x: t.x + t.w * 0.62, y: t.cy }, 16);
    await sleep(80);
    const refused = await a.$('[data-ed-refused]');
    const zone = await a.$eval('[data-ed-overlay]', (o) => o.querySelector('[data-ed-drop]')?.getAttribute('data-ed-drop') ?? null);
    check(`${tag}: 図を「問い」の中に持っていくと、置けないと出る`, !!refused && zone === null, `zone=${zone}`);
    if (vw === 1280) await shot(a, `layout-refused-${tag}`);
    await a.mouse.up();
    await sleep(350);
    check(`${tag}: 置けない場所で離すと、何も変わらない`, JSON.stringify(await layout(a)) === before);
    await settled(a, b, `${tag} (b)`);
  }

  // ── (a) ブロックを別の列へ（kousatsu の上）。B は A のカーソルとロックを見て、動かせない
  {
    const t = await blockBox(a, 'toi');
    const k = await blockBox(a, 'kousatsu');
    await glide(a, { x: t.cx, y: t.cy }, { x: k.cx, y: k.y + Math.min(14, k.h * 0.2) }, 18);
    await sleep(120);
    const zone = await a.$eval('[data-ed-overlay]', (o) => o.querySelector('[data-ed-drop]')?.getAttribute('data-ed-drop') ?? null);
    check(`${tag}: 「考察」の上のふちに、入る線が出る`, zone === 'block:kousatsu:top' || zone === 'split:right:top', `zone=${zone}`);
    const previews = await a.$$eval('[data-ed-preview]', (els) => els.length);
    check(`${tag}: 落としたあとの形がうすく出る`, previews >= 10, `${previews}`);
    await shot(a, `layout-drag-${tag}`);
    // B から見る
    const bSees = await until(b, (u) => !!document.querySelector(`[data-ed-cursor="${u}"]`) && !!document.querySelector('[data-ed-lock="layout"]'), UID_A, 3000);
    check(`${tag}: B に A のカーソルと「ならべかえ中」が見える`, bSees);
    await b.bringToFront();
    await setTool(b, 'layout');
    const bh = await blockBox(b, 'houhou');
    const bBefore = JSON.stringify(await layout(b));
    await glide(b, { x: bh.cx, y: bh.cy }, { x: bh.cx + 120, y: bh.cy + 40 }, 6);
    await sleep(100);
    const bBusy = await b.evaluate(() => window.__editor.handle().busy());
    const bNotice = await b.$('[data-ed-notice]');
    check(`${tag}: B はそのあいだ、ならべ方をつかめない`, !bBusy && !!bNotice);
    await shot(b, `layout-other-sees-${tag}`);
    await b.mouse.up();
    check(`${tag}: B の手は何も変えていない`, JSON.stringify(await layout(b)) === bBefore);
    await a.bringToFront();
    await a.mouse.move(k.cx, k.y + Math.min(14, k.h * 0.2));
    await sleep(60);
    await a.mouse.up();
    const glideA = await a.evaluate(() => new Promise((r) => requestAnimationFrame(() => r([...document.querySelectorAll('.poster [data-block]')].filter((e) => e.getAnimations().length > 0).length))));
    const glideB = await until(b, () => [...document.querySelectorAll('.poster [data-block]')].some((e) => e.getAnimations().length > 0), null, 1500);
    check(`${tag}: ならび方が変わると、ブロックがすべって動く（自分も相手も）`, glideA >= 2 && glideB, `${glideA} ${glideB}`);
    await sleep(400);
    const l = await layout(a);
    check(`${tag}: 問いが右の列の上へ動いた`, JSON.stringify(leaves(findSplit(l, 'right'))) === JSON.stringify(['toi', 'kousatsu', 'genkai', 'anata']), JSON.stringify(leaves(l)));
    await settled(a, b, `${tag} (a) 列へ`);
    if (vw === 1280) await shot(a, `layout-after-move-${tag}`);
  }

  // ── (a) 紙のふちへ: houhou を紙の下へ
  {
    const h = await blockBox(a, 'houhou');
    const m = await a.evaluate(() => window.__editor.metrics.value.splits);
    const root = Object.values(m).reduce((x, y) => (y.rect.w * y.rect.h > x.rect.w * x.rect.h ? y : x));
    const bottom = await posterToClient(a, root.rect.x + root.rect.w / 2, root.rect.y + root.rect.h);
    await glide(a, { x: h.cx, y: h.cy }, { x: bottom.x, y: bottom.y + 8 }, 18);
    await sleep(100);
    const zone = await a.$eval('[data-ed-overlay]', (o) => o.querySelector('[data-ed-drop]')?.getAttribute('data-ed-drop') ?? null);
    await a.mouse.up();
    await sleep(400);
    const l = await layout(a);
    const last = l.children[l.children.length - 1];
    check(`${tag}: 紙の下のふちへ置くと、いちばん下に 1 段で入る`, last.block === 'houhou', `zone=${zone} last=${JSON.stringify(last)}`);
    await settled(a, b, `${tag} (a) 紙のふち`);
  }

  // ── (d) Esc で取り消す（ブロック・境目）
  {
    const before = JSON.stringify(await layout(a));
    const c = await blockBox(a, 'chuumoku');
    const t = await blockBox(a, 'title');
    await glide(a, { x: c.cx, y: c.cy }, { x: t.cx, y: t.cy }, 10);
    await sleep(60);
    const busy = await a.evaluate(() => window.__editor.handle().busy());
    await a.keyboard.press('Escape');
    await sleep(60);
    await a.mouse.up();
    await sleep(350);
    check(`${tag}: ドラッグ中の Esc で、何も変わらない（ブロック）`, busy && JSON.stringify(await layout(a)) === before);
    await settled(a, b, `${tag} (d) Esc`);
  }

  // ── (c) 境目を下限まで
  await resetDesign(a, b);
  {
    const before = JSON.stringify(await layout(a));
    const gap = await a.$eval('[data-ed-divider="main:0"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await glide(a, gap, { x: gap.x - 400, y: gap.y }, 16);
    await sleep(120);
    const limit = await a.$('[data-ed-divider="main:0"][data-limit="1"]');
    check(`${tag}: 境目は下限で止まり、止まったことが見える`, !!limit);
    if (vw === 1280) await shot(a, `divider-limit-${tag}`);
    // Esc でもどる
    await a.keyboard.press('Escape');
    await a.mouse.up();
    await sleep(300);
    check(`${tag}: 境目のドラッグも Esc でもどる`, JSON.stringify(await layout(a)) === before);
    await settled(a, b, `${tag} (d) 境目 Esc`);
    const gap2 = await a.$eval('[data-ed-divider="main:0"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await glide(a, gap2, { x: gap2.x - 400, y: gap2.y }, 16);
    await a.mouse.up();
    await sleep(400);
    const w = await a.evaluate(() => window.__editor.metrics.value.blocks.toi.w);
    check(`${tag}: 境目を左いっぱいへ: 問いは 720px で止まる`, w >= 720 && w < 724, `${w}`);
    await settled(a, b, `${tag} (c) 境目`);
    const tooNarrow = await b.evaluate(() => window.__editor.metrics.value.tooNarrow);
    check(`${tag}: B の画面でも、せまいブロックは無い`, tooNarrow.length === 0, tooNarrow.join(','));
  }

  // ── 鍵がかかると、進行役でない人は見るだけ
  {
    await a.evaluate(() => window.__editor.store.setLocked(true));
    const locked = await until(b, () => window.__editor.store.canEdit.value === false, null, 3000);
    await setTool(b, 'layout');
    await sleep(100);
    const dividers = await b.$$eval('[data-ed-divider]', (e) => e.length);
    const before = JSON.stringify(await layout(b));
    const t = await blockBox(b, 'toi');
    await glide(b, { x: t.cx, y: t.cy }, { x: t.cx + 300, y: t.cy }, 8);
    const busy = await b.evaluate(() => window.__editor.handle().busy());
    await b.mouse.up();
    check(`${tag}: 編集できない人には印が出ず、動かせない`, locked && dividers === 0 && !busy && JSON.stringify(await layout(b)) === before);
    await a.evaluate(() => window.__editor.store.setLocked(false));
    await until(b, () => window.__editor.store.canEdit.value === true, null, 3000);
    await b.evaluate(() => window.__editor.handle().fit());
    await a.bringToFront();
  }

  // ── 絵
  await resetDesign(a, b);
  await setTool(a, 'stickers');
  let sid = null;
  {
    const lane = await a.$('[data-asset]');
    const lb = await lane.boundingBox();
    const toi = await blockBox(a, 'toi');
    await a.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
    await a.mouse.down();
    for (let i = 1; i <= 12; i += 1) {
      await a.mouse.move(lb.x + ((toi.cx - lb.x) * i) / 12, lb.y + ((toi.cy - lb.y) * i) / 12);
      await sleep(16);
    }
    const ghost = await a.$('[data-ed-dropghost]');
    check(`${tag}: 絵を引っぱってくると、舞台の上に影が出る`, !!ghost);
    await a.mouse.up();
    await sleep(300);
    const st = await a.evaluate(() => Object.values(window.__editor.store.design.value.stickers));
    sid = st[0]?.id ?? null;
    check(`${tag}: レーンから落とすと絵が置かれ、問いに付く`, st.length === 1 && st[0].anchor === 'toi', JSON.stringify(st));
    const want = await a.evaluate((id) => {
      const s = window.__editor.store.design.value.stickers[id];
      const a = window.__editor.store.assets.value.find((x) => x.id === s.assetId);
      // 紙の幅の 12%。縦長の絵は、高さも紙の長い辺の 12% まで
      return Math.round(Math.min(4494 * 0.12, 4494 * 0.12 * (a.w / a.h)));
    }, sid);
    check(`${tag}: 最初の幅は紙の幅の 12%（縦長の絵は高さで決まる）`, st[0] && Math.abs(st[0].w - want) <= 1, `${st[0]?.w} / ${want}`);
    const frame = await a.$(`[data-ed-frame="${sid}"]`);
    check(`${tag}: 置いた絵が選ばれている`, !!frame && (await a.evaluate(() => window.__editor.selected.value)) === sid);
    await settled(a, b, `${tag} 絵を置く`);
  }
  const sbox = async (page) =>
    page.evaluate((sid) => {
      const s = window.__editor.store.design.value.stickers[sid];
      if (!s) return null;
      const m = window.__editor.metrics.value;
      const o = s.anchor === 'page' ? { x: 0, y: 0 } : m.blocks[s.anchor];
      const a = window.__editor.store.assets.value.find((x) => x.id === s.assetId);
      const h = s.w / (a.w / a.h);
      const c = { x: o.x + s.x + s.w / 2, y: o.y + s.y + h / 2 };
      const cc = window.__editor.handle().toClient(c.x, c.y);
      return { ...s, cx: c.x, cy: c.y, ccx: cc.x, ccy: cc.y };
    }, sid);
  {
    // 動かす（ほかの人にはロックが見える）
    const s0 = await sbox(a);
    const k = await blockBox(a, 'kekka');
    await glide(a, { x: s0.ccx, y: s0.ccy }, { x: k.cx, y: k.cy }, 14);
    await sleep(120);
    const lifted = await a.$(`[data-ed-lifted="${sid}"]`);
    const bLock = await until(b, (sid) => !!document.querySelector(`[data-ed-lock="${sid}"]`), sid, 3000);
    check(`${tag}: 動かしている絵は持ち上がり、B にはつかんでいる人が見える`, !!lifted && bLock);
    await shot(a, `sticker-move-${tag}`);
    await a.mouse.up();
    await sleep(300);
    const s1 = await sbox(a);
    check(`${tag}: 絵を図の上へ動かすと、図に付けかわる`, s1.anchor === 'kekka', JSON.stringify(s1));
    await settled(a, b, `${tag} 絵を動かす`);
    // 大きさ
    const se = await a.$eval('[data-ed-handle="se"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await glide(a, se, { x: se.x + 60, y: se.y + 40 }, 8);
    await a.mouse.up();
    await sleep(300);
    const s2 = await sbox(a);
    check(`${tag}: 角を引くと大きくなる（反対の角はそのまま）`, s2.w > s1.w + 50, `${s1.w} → ${s2.w}`);
    await settled(a, b, `${tag} 絵の大きさ`);
    // 回す（shift で 15° きざみ）
    const rh = await a.$eval('[data-ed-handle="rotate"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await a.keyboard.down('Shift');
    await glide(a, rh, { x: rh.x + 70, y: rh.y + 25 }, 10);
    await sleep(60);
    if (vw === 1280) await shot(a, `sticker-rotate-${tag}`);
    await a.mouse.up();
    await a.keyboard.up('Shift');
    await sleep(300);
    const s3 = await sbox(a);
    check(`${tag}: 取っ手で回す（shift で 15° きざみ）`, s3.rot !== 0 && Math.abs(s3.rot % 15) < 0.01, `${s3.rot}`);
    await settled(a, b, `${tag} 絵を回す`);
    // 矢印で少しずつ
    const step = await a.evaluate(() => Math.max(1, Math.round(1 / window.__editor.handle().view().s)));
    await a.keyboard.press('ArrowRight');
    await a.keyboard.press('ArrowRight');
    await a.keyboard.press('Shift+ArrowDown');
    await sleep(700);
    const s4 = await sbox(a);
    check(`${tag}: 矢印で少しずつ動く（shift で 10 倍）`, Math.abs(s4.cx - s3.cx - 2 * step) <= 1.5 && Math.abs(s4.cy - s3.cy - 10 * step) <= 1.5, `${s4.cx - s3.cx}, ${s4.cy - s3.cy} step ${step}`);
    await settled(a, b, `${tag} 矢印`);
    await shot(a, `sticker-selected-${tag}`);
  }
  {
    // 絵はブロックといっしょに動く: kekka を下へ（紙の下のふち）
    await setTool(a, 'layout');
    const before = await sbox(a);
    const kb0 = await blockBox(a, 'kekka');
    const m = await a.evaluate(() => window.__editor.metrics.value.splits);
    const root = Object.values(m).reduce((x, y) => (y.rect.w * y.rect.h > x.rect.w * x.rect.h ? y : x));
    const bottom = await posterToClient(a, root.rect.x + root.rect.w / 2, root.rect.y + root.rect.h);
    await glide(a, { x: kb0.x + kb0.w * 0.3, y: kb0.y + kb0.h * 0.3 }, { x: bottom.x, y: bottom.y + 8 }, 16);
    await a.mouse.up();
    await sleep(600);
    const after = await sbox(a);
    const k1 = await a.evaluate(() => window.__editor.metrics.value.blocks.kekka);
    const k0 = await a.evaluate(() => null);
    void k0;
    const dom = await a.evaluate((sid) => {
      const el = document.querySelector(`.poster [data-sticker="${sid}"]`);
      const blk = document.querySelector('.poster [data-block="kekka"]');
      if (!el || !blk) return null;
      return { sx: el.offsetLeft, sy: el.offsetTop };
    }, sid);
    check(
      `${tag}: 図を動かすと、図に付いた絵もいっしょに動く`,
      after.anchor === 'kekka' && after.x === before.x && after.y === before.y && dom && Math.abs(dom.sx - (k1.x + after.x)) < 1 && Math.abs(dom.sy - (k1.y + after.y)) < 1,
      JSON.stringify({ dom, k1, after }),
    );
    await settled(a, b, `${tag} 絵がブロックについていく`);
    await setTool(a, 'stickers');
  }
  {
    // はずす → もどす
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(100);
    const s = await sbox(a);
    await a.mouse.click(s.ccx, s.ccy);
    await sleep(80);
    await a.keyboard.press('Delete');
    await sleep(200);
    const gone = await a.evaluate(() => Object.keys(window.__editor.store.design.value.stickers).length === 0);
    const undoBtn = await a.$('[data-ed-notice] button');
    check(`${tag}: Delete で絵をはずすと「もどす」が出る`, gone && !!undoBtn);
    await settled(a, b, `${tag} はずす`);
    await undoBtn.click();
    await sleep(250);
    const back = await a.evaluate(() => Object.values(window.__editor.store.design.value.stickers));
    check(`${tag}: もどすで、同じ場所に絵がもどる`, back.length === 1 && back[0].x === s.x && back[0].y === s.y && back[0].anchor === s.anchor);
    await settled(a, b, `${tag} もどす`);
  }

  // ── 指さす
  await resetDesign(a, b);
  await setTool(a, 'style');
  {
    const at = async (sel, offset = [0.5, 0.5]) =>
      a.evaluate(
        ([sel, ox, oy]) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width * ox, y: r.y + r.height * oy };
        },
        [sel, ...offset],
      );
    const pickAt = async (p) => {
      await a.evaluate(() => (window.__editor.picked.value = null));
      await a.mouse.click(p.x, p.y);
      await sleep(120);
      return a.evaluate(() => window.__editor.picked.value);
    };
    const title = await at('.poster [data-part="title"] h1, .poster [data-part="title"]', [0.3, 0.3]);
    await a.mouse.move(title.x, title.y);
    await sleep(120);
    const hl = await a.$('[data-ed-part="title"]');
    check(`${tag}: 題目にふれると光る`, !!hl);
    await shot(a, `style-hover-${tag}`);
    const p1 = await pickAt(title);
    check(`${tag}: 題目をタップ → title`, p1?.part === 'title' && p1.block === 'title', JSON.stringify(p1));
    const head = await at('.poster [data-block="toi"] [data-part="heading"]');
    const p2 = await pickAt(head);
    check(`${tag}: 見出しをタップ → heading（ブロックは toi）`, p2?.part === 'heading' && p2.block === 'toi' && p2.outer.includes('paper'), JSON.stringify(p2));
    await sleep(100);
    const same = await a.$$eval('[data-ed-same="heading"]', (els) => els.length);
    check(`${tag}: えらんだ部分と同じ種類が、うすく光る`, same >= 4, `${same}`);
    if (vw === 1280) await shot(a, `style-picked-${tag}`);
    const voice = await at('.poster [data-part="voice"]');
    const p3 = await pickAt(voice);
    const dbg = await a.evaluate(([x, y]) => {
      const slot = document.querySelector('.ui-poster-slot');
      slot.style.pointerEvents = 'auto';
      const l = document.elementsFromPoint(x, y).slice(0, 5).map((e) => `${e.tagName}.${e.getAttribute('class') ?? ''}[${e.getAttribute('data-part') ?? ''}]`);
      slot.style.pointerEvents = 'none';
      return l.join(' ');
    }, [voice.x, voice.y]);
    check(`${tag}: 語りをタップ → voice`, p3?.part === 'voice' && p3.block === 'kekka', `${JSON.stringify(p3)} ${dbg}`);
    // カード: 中の部分を避けて、カードそのものに当たる点を探す
    const cardPt = await a.evaluate(() => {
      for (const card of document.querySelectorAll('.poster [data-part="card"]')) {
        const r = card.getBoundingClientRect();
        for (const [ox, oy] of [[0.03, 0.5], [0.97, 0.5], [0.5, 0.97], [0.05, 0.95], [0.95, 0.05]]) {
          const x = r.x + r.width * ox;
          const y = r.y + r.height * oy;
          const slot = document.querySelector('.ui-poster-slot');
          slot.style.pointerEvents = 'auto';
          const top = document.elementsFromPoint(x, y).find((e) => card.contains(e));
          slot.style.pointerEvents = 'none';
          if (top && top.closest('[data-part]') === card) return { x, y };
        }
      }
      return null;
    });
    const p4 = cardPt ? await pickAt(cardPt) : null;
    check(`${tag}: 図のカードをタップ → card`, p4?.part === 'card', JSON.stringify(p4));
    const sheet = await posterToClient(a, 40, 40);
    const p5 = await pickAt(sheet);
    check(`${tag}: 紙の余白をタップ → paper`, p5?.part === 'paper' && p5.block === null, JSON.stringify(p5));
    const vpOut = await posterToClient(a, -200, 600);
    await a.evaluate(() => (window.__editor.picked.value = { part: 'title', block: 'title', clientRect: { x: 0, y: 0, w: 1, h: 1 }, outer: [] }));
    await a.mouse.click(Math.max(4, vpOut.x), vpOut.y);
    await sleep(100);
    check(`${tag}: 紙の外をタップ → null`, (await a.evaluate(() => window.__editor.picked.value)) === null);
    // キーボード: Tab で種類、Enter でえらぶ
    await a.evaluate(() => (window.__editor.picked.value = null));
    await a.focus('[data-editor-stage]');
    await a.keyboard.press('Tab');
    await a.keyboard.press('Tab');
    await sleep(80);
    const kp = await a.$eval('[data-ed-overlay]', (o) => o.querySelector('[data-ed-keypart]')?.getAttribute('data-ed-keypart') ?? null);
    await a.keyboard.press('Enter');
    await sleep(80);
    const p6 = await a.evaluate(() => window.__editor.picked.value);
    check(`${tag}: Tab で部分の種類を回り、Enter でえらべる`, kp === 'heading' && p6?.part === 'heading', `${kp} ${JSON.stringify(p6)}`);
    await a.keyboard.press('Escape');
  }

  // ── 見え方
  await setTool(a, 'view');
  {
    const sv = await a.$('[data-editor-stage]');
    const sb = await sv.boundingBox();
    const px = { x: sb.x + sb.width * 0.3, y: sb.y + sb.height * 0.4 };
    const p0 = await a.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [px.x, px.y]);
    await a.mouse.move(px.x, px.y);
    await a.keyboard.down('Control');
    await a.mouse.wheel(0, -240);
    await a.keyboard.up('Control');
    await sleep(80);
    const v1 = await view(a);
    const p1 = await a.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [px.x, px.y]);
    check(`${tag}: ctrl + ホイールで、ポインターの下の点を動かさずに拡大`, v1.s > 0 && Math.hypot(p1.x - p0.x, p1.y - p0.y) * v1.s < 1.01, `${JSON.stringify(p0)} → ${JSON.stringify(p1)}`);
    const tx = (await view(a)).tx;
    await a.mouse.wheel(0, 120);
    await sleep(60);
    const v2 = await view(a);
    check(`${tag}: ホイールだけなら動く（大きさは変わらない）`, v2.s === v1.s && v2.ty !== v1.ty && v2.tx === tx);
    const pxv = await a.evaluate(() => {
      const v = window.__editor.handle().view();
      return [v.tx * devicePixelRatio, v.ty * devicePixelRatio].every((n) => Math.abs(n - Math.round(n)) < 1e-6);
    });
    check(`${tag}: 位置は画面の画素にそろっている`, pxv);
    await a.keyboard.press('0');
    await sleep(60);
    const v3 = await view(a);
    check(`${tag}: 0 で紙ぜんぶにもどる`, v3.s < v1.s);
    await a.keyboard.press('+');
    await sleep(40);
    check(`${tag}: + で大きく`, (await view(a)).s > v3.s * 1.2);
    await a.mouse.dblclick(sb.x + 6, sb.y + 6);
    await sleep(60);
    check(`${tag}: 台をダブルクリックで紙ぜんぶ`, Math.abs((await view(a)).s - v3.s) < 1e-9);
    for (const [d, k] of [
      ['3m', 0.5 / 3],
      ['1.5m', 0.5 / 1.5],
      ['actual', 1],
    ]) {
      await a.evaluate((d) => (window.__editor.distance.value = d), d);
      await sleep(80);
      const v = await view(a);
      const cap = await a.$(`[data-ed-caption="${d}"]`);
      check(`${tag}: はなれて見る ${d}: 倍率 ${k.toFixed(3)}、目安と出る`, Math.abs(v.s - k) < 1e-9 && !!cap);
      if (d === '3m' && vw === 1280) await shot(a, `distance-3m-${tag}`);
    }
    await a.evaluate(() => (window.__editor.distance.value = 'fit'));
    await sleep(80);
    check(`${tag}: もどすと紙ぜんぶ`, Math.abs((await view(a)).s - v3.s) < 1e-9);
  }

  // ── ためし中は動かせない
  await setTool(a, 'layout');
  {
    await a.evaluate(async () => {
      const { THEMES } = await import('/src/presets/themes.ts');
      window.__editor.preview.value = { theme: THEMES.find((t) => t.id === 'yatai') };
    });
    await sleep(400);
    const before = await design(a);
    const t = await blockBox(a, 'toi');
    const k = await blockBox(a, 'kousatsu');
    await glide(a, { x: t.cx, y: t.cy }, { x: k.cx, y: k.y + 10 }, 10);
    const busy = await a.evaluate(() => window.__editor.handle().busy());
    await a.mouse.up();
    await sleep(200);
    check(`${tag}: ためし中は、ならべかえられない`, !busy && (await design(a)) === before);
    await a.evaluate(() => (window.__editor.preview.value = null));
    await sleep(200);
    await settled(a, b, `${tag} ためし`);
  }

  // ── 空白キーを押しているあいだは、ブロックの上でも紙が動く
  {
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(100);
    const before = JSON.stringify(await layout(a));
    const v0 = await view(a);
    const t = await blockBox(a, 'kekka');
    await a.mouse.move(t.cx, t.cy);
    await a.keyboard.down(' ');
    await glide(a, { x: t.cx, y: t.cy }, { x: t.cx + 90, y: t.cy + 30 }, 8);
    await a.mouse.up();
    await a.keyboard.up(' ');
    await sleep(100);
    const v1 = await view(a);
    check(`${tag}: 空白キー + ドラッグで紙が動く（ブロックは動かない）`, Math.abs(v1.tx - v0.tx - 90) < 1.5 && Math.abs(v1.ty - v0.ty - 30) < 1.5 && JSON.stringify(await layout(a)) === before, `${v1.tx - v0.tx}, ${v1.ty - v0.ty}`);
  }

  // ── 暗いふんいきの上でも印が見える
  {
    await a.evaluate(async () => {
      const { THEMES } = await import('/src/presets/themes.ts');
      window.__editor.store.applyTheme(THEMES.find((t) => t.id === 'yatai'));
      window.__editor.handle().fit();
    });
    await sleep(700);
    const t = await blockBox(a, 'genkai');
    const d = await blockBox(a, 'dokomade');
    await glide(a, { x: t.cx, y: t.cy }, { x: d.x + d.w * 0.85, y: d.cy }, 14);
    await sleep(150);
    await shot(a, `layout-drag-dark-${tag}`);
    await a.keyboard.press('Escape');
    await a.mouse.up();
    await sleep(200);
    await a.mouse.move(t.cx, t.cy);
    await sleep(100);
    if (vw === 1280) await shot(a, `layout-hover-dark-${tag}`);
    await settled(a, b, `${tag} 暗いふんいき`);
  }

  // ── はみ出し
  {
    await a.evaluate(() => window.__editor.store.setTypeScale(1.15));
    await until(a, () => (window.__editor.metrics.value?.overflowY ?? 0) > 0, null, 4000);
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(300);
    const tagEl = await a.$('[data-ed-spill]');
    const cm = tagEl ? Number(await tagEl.getAttribute('data-ed-spill')) : 0;
    const want = await a.evaluate(() => Math.round(window.__editor.metrics.value.overflowY * 0.02646 * 10) / 10);
    check(`${tag}: はみ出したら、紙の下に cm で出る`, !!tagEl && cm === want && cm > 0, `${cm} / ${want}`);
    await shot(a, `overflow-${tag}`);
    await a.evaluate(() => window.__editor.store.setTypeScale(1));
    await settled(a, b, `${tag} はみ出し`);
  }

  // ── はずす → つけなおす（ドラッグ中にはずしても、ロックは残らない）
  {
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(200);
    const gap = await a.$eval('[data-ed-divider="main:1"]', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await glide(a, gap, { x: gap.x + 60, y: gap.y }, 6);
    const held = (await locks(b)).includes('layout') || (await until(b, () => 'layout' in window.__editor.store.locks.value, null, 1500));
    await a.evaluate(() => (window.__editor.mounted.value = false));
    await sleep(200);
    await a.mouse.up();
    await sleep(300);
    const l = await locks(a);
    check(`${tag}: ドラッグ中に舞台をはずしても、ロックは残らない`, held && l.length === 0, `${held} ${l}`);
    await a.evaluate(() => (window.__editor.mounted.value = true));
    const ok = await until(a, () => window.__editor.handle() && window.__editor.metrics.value && document.querySelector('[data-ed-divider="main:0"]'), null, 4000);
    check(`${tag}: つけなおすと、また使える`, ok);
    await settled(a, b, `${tag} つけなおし`);
  }

  await context.close();
  await browser.close();
}

// ───────────── 指で ─────────────

async function touchPass(base) {
  const tag = 'touch';
  console.log(`\n── ${tag}`);
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1024, height: 700 }, locale: 'ja-JP', hasTouch: true, isMobile: false, deviceScaleFactor: 2 });
  const a = await context.newPage();
  watch(a, 'Atouch');
  await a.goto(`${base}/demo/editor.html?as=${UID_A}`);
  check(`${tag}: 開いた`, await ready(a));
  const b = await context.newPage();
  watch(b, 'Btouch');
  await b.goto(a.url().replace(`as=${UID_A}`, `as=${UID_B}`));
  check(`${tag}: B も開いた`, await ready(b));
  await resetDesign(a, b);
  await a.bringToFront();
  const cdp = await context.newCDPSession(a);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
  const drag = async (from, to, steps = 12, holdMs = 0) => {
    await touch('touchStart', [from]);
    if (holdMs) await sleep(holdMs);
    for (let i = 1; i <= steps; i += 1) {
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
      await sleep(20);
    }
  };

  // 1 本指で動かす（ブロックの上でも、すぐ動かせば動く）
  await setTool(a, 'layout');
  {
    const v0 = await view(a);
    const before = JSON.stringify(await layout(a));
    const t = await blockBox(a, 'kekka');
    await drag({ x: t.cx, y: t.cy }, { x: t.cx + 120, y: t.cy + 60 });
    await touch('touchEnd', []);
    await sleep(100);
    const v1 = await view(a);
    check(`${tag}: 1 本指ですぐ動かすと、紙が動く（ブロックは動かない）`, Math.abs(v1.tx - v0.tx - 120) < 2 && Math.abs(v1.ty - v0.ty - 60) < 2 && JSON.stringify(await layout(a)) === before, `${v1.tx - v0.tx},${v1.ty - v0.ty}`);
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(100);
  }
  // 長おしでブロックを持ち上げる
  {
    const t = await blockBox(a, 'toi');
    const k = await blockBox(a, 'kousatsu');
    await drag({ x: t.cx, y: t.cy }, { x: k.cx, y: k.y + 12 }, 16, 450);
    await sleep(120);
    const zone = await a.$eval('[data-ed-overlay]', (o) => o.querySelector('[data-ed-drop]')?.getAttribute('data-ed-drop') ?? null);
    await shot(a, 'touch-longpress-drag');
    await touch('touchEnd', []);
    await sleep(450);
    const l = await layout(a);
    check(`${tag}: 長おしで持ち上げて、ほかの列へ置ける`, JSON.stringify(leaves(findSplit(l, 'right'))) === JSON.stringify(['toi', 'kousatsu', 'genkai', 'anata']), `zone=${zone}`);
    await settled(a, b, `${tag} 長おし`);
  }
  // タップで選ぶと、つまみからすぐ動かせる
  {
    const h = await blockBox(a, 'houhou');
    await touch('touchStart', [{ x: h.cx, y: h.cy }]);
    await touch('touchEnd', []);
    await sleep(150);
    const grip = await a.$('[data-ed-grip="houhou"]');
    check(`${tag}: タップしたブロックにつまみが出る`, !!grip);
    await shot(a, 'touch-grip');
    const gb = await grip.boundingBox();
    const g = await blockBox(a, 'genkai');
    await drag({ x: gb.x + gb.width / 2, y: gb.y + gb.height / 2 }, { x: g.cx, y: g.y + g.h - 10 }, 14);
    await sleep(100);
    await touch('touchEnd', []);
    await sleep(450);
    const l = await layout(a);
    const right = findSplit(l, 'right');
    check(`${tag}: つまみからは長おしなしで動かせる`, !!right && leaves(right).join(',') === 'toi,kousatsu,genkai,houhou,anata', JSON.stringify(right && leaves(right)));
    await settled(a, b, `${tag} つまみ`);
  }
  // 2 本指でつまむ
  {
    const sv = await (await a.$('[data-editor-stage]')).boundingBox();
    const c = { x: sv.x + sv.width / 2, y: sv.y + sv.height / 2 };
    const v0 = await view(a);
    const p0 = await a.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [c.x, c.y]);
    await touch('touchStart', [{ x: c.x - 60, y: c.y }, { x: c.x + 60, y: c.y }]);
    for (let i = 1; i <= 10; i += 1) {
      await touch('touchMove', [{ x: c.x - 60 - i * 8, y: c.y }, { x: c.x + 60 + i * 8, y: c.y }]);
      await sleep(20);
    }
    await touch('touchEnd', []);
    await sleep(100);
    const v1 = await view(a);
    const p1 = await a.evaluate(([x, y]) => window.__editor.handle().toPoster(x, y), [c.x, c.y]);
    check(`${tag}: 2 本指でつまんで拡大（指のまんなかの点はそのまま）`, v1.s > v0.s * 1.5 && Math.hypot(p1.x - p0.x, p1.y - p0.y) * v1.s < 2, `${v0.s} → ${v1.s}`);
    await a.evaluate(() => window.__editor.handle().fit());
    await sleep(100);
  }
  // 絵を指で置いて動かす
  await setTool(a, 'stickers');
  {
    const k = await blockBox(a, 'kekka');
    const id = await a.evaluate(([x, y]) => window.__editor.handle().dropAsset(window.__editor.store.assets.value[0].id, x, y), [k.cx, k.cy]);
    await sleep(200);
    const s0 = await a.evaluate((id) => window.__editor.store.design.value.stickers[id], id);
    const c = await a.evaluate((id) => {
      const s = window.__editor.store.design.value.stickers[id];
      const m = window.__editor.metrics.value;
      const o = s.anchor === 'page' ? { x: 0, y: 0 } : m.blocks[s.anchor];
      return window.__editor.handle().toClient(o.x + s.x + s.w / 2, o.y + s.y + s.w / 4);
    }, id);
    await drag(c, { x: c.x - 80, y: c.y + 30 }, 10);
    await touch('touchEnd', []);
    await sleep(300);
    const s1 = await a.evaluate((id) => window.__editor.store.design.value.stickers[id], id);
    check(`${tag}: 指で絵を動かせる`, !!s0 && !!s1 && (s1.x !== s0.x || s1.anchor !== s0.anchor));
    const rm = await a.$('[data-ed-remove]');
    if (rm) {
      const bb = await rm.boundingBox();
      await touch('touchStart', [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }]);
      await touch('touchEnd', []);
      await sleep(200);
    }
    check(`${tag}: 指でも「はずす」で絵をはずせる`, !!rm && (await a.evaluate(() => Object.keys(window.__editor.store.design.value.stickers).length)) === 0);
    await settled(a, b, `${tag} 絵`);
  }
  await context.close();
  await browser.close();
}

await withServer(PORT, async (base) => {
  await mousePass(base, 1280, 600);
  await mousePass(base, 1920, 1080);
  await touchPass(base);
});

check('ページのエラー・コンソールのエラーが 0 件', errors.length === 0, errors.slice(0, 8).join('\n'));
done();
