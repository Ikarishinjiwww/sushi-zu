/**
 * 道具の流れ 1: 向きを、いつでも変えられる（先生に「たてにそろえて」と言われても、あわてない）。
 *   E2E_PORT=5381 node e2e/flows-orientation.e2e.mjs        （E2E_BASE=http://127.0.0.1:5300 なら、立っているサーバーを使う）
 *
 * (A) スタイルと色を全員に反映し、イラストを 3 つ置いた（用紙に 2 つ・ブロックに 1 つ）あとで、ホストが横 → 縦:
 *     2 人の画面で向きが変わる・用紙のイラストが新しい用紙の中・1 か所に固まらない・ブロックのイラストはブロックについていく・
 *     スタイル・色・フォントはそのまま。はみ出していれば「はみ出しを自動調整」。元に戻す 1 回で向きもイラストも戻る。2 回目もこわれない。
 * (B) 向きを変えたのと同じときに、メンバーがイラストを動かした: 2 人の画面が同じになる・イラストが消えない・用紙の外に出ない。
 * (C) 向きごとの内容を持つ内容包（e2e/fixtures/tate-pack.json）: 横 → 縦 → 横で、図・ならべ方が切りかわる。
 *     共有していないメンバー（サンプルの文章）はいつもの図のまま。共有すると、メンバーも縦用の図。向きのカードの小さい絵も、その向きの内容。
 *     印刷用のポスター（PDF）も、その向きの内容。
 * 絵は shots/p3/flows/ に置く。
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { done, withServer } from './lib.mjs';
import {
  BIG,
  addAssets,
  blockBox,
  check,
  design,
  dismissToasts,
  histTop,
  makePdf,
  metrics,
  open2,
  openBrowser,
  panelIs,
  previewCard,
  settled,
  sharePack,
  shot,
  stickerBoxes,
  tatePack,
  loadPack,
  toStep,
  until,
  viewPanel,
} from './flows-kit.mjs';
import { clickUndo } from './flows-kit.mjs';

const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE) : withServer;
const { browser, errors } = await openBrowser();
const noNewErrors = (from, label) => check(`${label}: ページのエラーと console.error が 0 件`, errors.length === from, errors.slice(from, from + 4).join(' / '));

/** 向きのカードで向きを決める（両方が入るなら 2 人で投票してホストが決定。片方しか入らないなら、何もしない） */
async function decideOrientation(s, want = 'landscape') {
  const { H, M } = s;
  await until(H, () => document.querySelectorAll('[data-testid=preset-card] [data-testid=outlook-badge]').length === 2, null, 40000);
  const outl = await H.evaluate(() => [...document.querySelectorAll('[data-testid=preset-card]')].map((c) => `${c.getAttribute('data-orientation')}:${c.querySelector('[data-testid=outlook-badge]')?.textContent}`));
  console.log(`    向きのカードの見こみ: ${outl.join(' / ')}`);
  if ((await H.locator(`[data-orientation=${want}] [data-testid=preset-vote]`).count()) > 0) {
    if (M !== H) await M.click(`[data-orientation=${want}] [data-testid=preset-vote]`).catch(() => undefined);
    await H.click(`[data-orientation=${want}] [data-testid=preset-vote]`, { timeout: 5000 }).catch(() => undefined);
    await until(H, (w) => (document.querySelector('[data-testid=decide-orientation]')?.textContent ?? '').includes(w === 'landscape' ? '横向き' : '縦向き'), want);
    // 全員が投票すると、決まることがある（決定のボタンを押すまでもない）
    if (!(await until(H, () => !!document.querySelector('[data-testid=decide-orientation], [data-testid=orientation-summary]'), null, 15000))) {
      await shot(H, 'debug-decide-host');
      console.log('    決定のボタンが無い:', (await H.evaluate(() => document.querySelector('[data-testid=panel-slot]')?.textContent ?? '')).slice(0, 400));
      return false;
    }
    if ((await H.locator('[data-testid=decide-orientation]').count()) > 0) await H.click('[data-testid=decide-orientation]');
    return until(H, () => !!document.querySelector('[data-testid=orientation-summary]'), null, 10000);
  }
  return false;
}

/** 決めたあとの「向きを変更」→『◯』に変更 → 確認の「変更する」の手前まで */
async function openChange(H) {
  await H.click('[data-testid=change-orientation]');
  await H.waitForSelector('[data-testid=change-orientation-go]:not([disabled])', { timeout: 10000 });
  await H.click('[data-testid=change-orientation-go]');
  await H.waitForSelector('[data-testid=change-orientation-confirm]', { timeout: 5000 });
}

const orientOf = (page) => page.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation'));
const figW = (page) => page.evaluate(() => document.querySelector('[data-testid=stage] .poster [data-figscale]')?.offsetWidth ?? 0);
const lookKey = (d) => JSON.stringify({ id: d.theme.id, palette: d.theme.palette, fonts: d.theme.fonts, heading: d.theme.heading });

/** 用紙に付けた絵が、紙の中にあるか（画面の座標で。2px のゆとり）。回転なしの枠で見る */
function insidePaper(b, ids) {
  const p = b.paper;
  return ids.every((id) => {
    const r = b.stickers[id];
    return !!r && r.x >= p.x - 2 && r.y >= p.y - 2 && r.x + r.w <= p.x + p.w + 2 && r.y + r.h <= p.y + p.h + 2;
  });
}
const centerIn = (r, k) => !!r && !!k && r.x + r.w / 2 >= k.x && r.x + r.w / 2 <= k.x + k.w && r.y + r.h / 2 >= k.y && r.y + r.h / 2 <= k.y + k.h;

await serve(5381, async (base) => {
  // ═════ (A)(B) スタイル・イラストのあとで向きを変える ═════
  console.log('(A) スタイルとイラストのあとで、横 → 縦');
  const s = await open2(browser, base, errors);
  const { H, M } = s;
  let e0 = errors.length;
  await toStep(s, 'narabe');
  check('レイアウト: 横向きに決定できる', await decideOrientation(s, 'landscape'));
  await toStep(s, 'funiki');
  // スタイル（メンバーがプレビュー → 全員に反映）
  const themeId = await M.evaluate(() => ['mint', 'cobalt', 'ichigo', 'plain'].find((id) => !!document.querySelector(`[data-testid=theme-choice][data-theme="${id}"]:not([data-applied])`)) ?? [...document.querySelectorAll('[data-testid=theme-choice]:not([data-applied])')][1]?.getAttribute('data-theme'));
  check('スタイルをプレビューできる', !!(await previewCard(M, `[data-testid=theme-choice][data-theme="${themeId}"] button[aria-label$="をプレビュー"]`)));
  await M.click('[data-testid=try-bar] >> text=全員に反映');
  check(`スタイル「${themeId}」を全員に反映`, await until(H, (id) => window.__app.store.design.value.theme.id === id, themeId, 10000));
  // 色（メンバー）
  await M.click('[data-guide=look-tabs] [role=radio] >> text="色"');
  await until(M, () => document.querySelectorAll('[data-testid=colorway-picker] [data-key] button[aria-label$="をプレビュー"]').length >= 3, null, 10000);
  const ck = await M.evaluate(() => [...document.querySelectorAll('[data-testid=colorway-picker] [data-key]')].filter((e) => !/適用中/.test(e.textContent ?? '')).map((e) => e.getAttribute('data-key')).find((k) => k && k !== 'color:base'));
  check('色をプレビューできる', !!(await previewCard(M, `[data-testid=colorway-picker] [data-key="${ck}"] button[aria-label$="をプレビュー"]`, '^色「')));
  await M.click('[data-testid=try-bar] >> text=全員に反映');
  check('色を全員に反映（履歴「色を「…」に変更」）', await until(H, () => /^色を「/.test(window.__app.store.history.value[0]?.label ?? ''), null, 10000), await histTop(H));
  await M.click('[data-guide=look-tabs] [role=radio] >> text="一覧"');
  await toStep(s, 'sushi');
  // イラスト 3 つ（用紙に 2 つ: 右のふちと左のまんなか / 方法のブロックに 1 つ）
  const ids = await addAssets(H, ['しかく1', 'しかく2', 'しかく3']);
  await until(M, (n) => window.__app.store.assets.value.length >= n, ids.length, 10000);
  const size = await H.evaluate(async () => (await import('/src/contracts/design.ts')).POSTER_SIZE);
  const L = size.landscape;
  const placed = await H.evaluate(
    ([a, L]) => {
      const st = window.__app.store;
      return [
        st.addSticker({ assetId: a[0], anchor: 'page', x: L.w - 520, y: 180, w: 480 }),
        st.addSticker({ assetId: a[1], anchor: 'page', x: 160, y: L.h / 2 - 200, w: 420 }),
        st.addSticker({ assetId: a[2], anchor: 'houhou', x: 60, y: 60, w: 300 }),
      ];
    },
    [ids, L],
  );
  const [pRight, pLeft, pBlock] = placed;
  check('イラストを 3 つ置ける（2 人の画面に出る）', placed.every(Boolean) && (await until(M, (ps) => ps.every((i) => !!document.querySelector(`[data-testid=stage] .poster [data-sticker="${i}"]`)), placed, 10000)));
  const before = await design(H);
  await shot(H, 'orient-1-before-host');
  await shot(M, 'orient-1-before-member');

  // ホストがレイアウトのパネルを開いて、向きを変更
  check('ホスト: イラストのステップの途中で、レイアウトのパネルを開ける', await viewPanel(H, 3, 'レイアウト', 'narabe'));
  check('ホスト: 「向きを変更」がある', (await H.locator('[data-testid=change-orientation]').count()) === 1);
  await openChange(H);
  await H.click('[data-testid=change-orientation-confirm]');
  const bothPortrait = (await until(H, () => window.__app.store.design.value.orientation === 'portrait', null, 10000)) && (await until(M, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait', null, 10000));
  check('横 → 縦: 2 人の画面で、用紙が縦になる', bothPortrait && (await orientOf(H)) === 'portrait');
  await sleep(800);
  const after = await design(H);
  const afterM = await design(M);
  check('横 → 縦: レイアウトも縦のもの（ならべ方が変わる）', JSON.stringify(after.layout) !== JSON.stringify(before.layout));
  check('横 → 縦: スタイル・色・フォントはそのまま', lookKey(after) === lookKey(before));
  check('横 → 縦: 2 人の画面のデザインが同じ', JSON.stringify(after) === JSON.stringify(afterM));
  check('横 → 縦: イラストは 3 つのまま', Object.keys(after.stickers).length === 3);
  for (const [p, who] of [
    [H, 'ホスト'],
    [M, 'メンバー'],
  ]) {
    const b = await stickerBoxes(p);
    check(`横 → 縦（${who}）: 用紙に置いたイラストが、新しい用紙の中にある`, insidePaper(b, [pRight, pLeft]), JSON.stringify({ paper: b.paper, r: b.stickers[pRight], l: b.stickers[pLeft] }));
    const r = b.stickers[pRight];
    const l = b.stickers[pLeft];
    check(`横 → 縦（${who}）: 2 つが 1 か所に固まらない`, !!r && !!l && Math.hypot(r.x - l.x, r.y - l.y) > b.paper.w * 0.25);
    check(`横 → 縦（${who}）: ブロックに付けたイラストは、ブロック（方法）の中`, centerIn(b.stickers[pBlock], await blockBox(p, 'houhou')));
  }
  await shot(H, 'orient-2-portrait-host');
  await shot(M, 'orient-2-portrait-member');

  // 元に戻す 1 回 → 向きもイラストの場所も戻る
  await dismissToasts(H);
  await clickUndo(H);
  const back = (await until(H, () => window.__app.store.design.value.orientation === 'landscape', null, 10000)) && (await until(M, () => window.__app.store.design.value.orientation === 'landscape', null, 10000));
  check('元に戻す 1 回: 2 人とも横に戻る', back);
  await sleep(600);
  const undone = await design(M);
  const posOf = (d) => JSON.stringify(Object.values(d.stickers).map((x) => [x.id, x.anchor, Math.round(x.x), Math.round(x.y), x.w]).sort());
  check('元に戻す 1 回: イラストの場所も戻る', posOf(undone) === posOf(before), `${posOf(undone)} / ${posOf(before)}`);
  check('元に戻す 1 回: レイアウトも戻る', JSON.stringify(undone.layout) === JSON.stringify(before.layout));
  const sumL = await H.evaluate(() => document.querySelector('[data-testid=orientation-summary]')?.textContent ?? '');
  check('元に戻す 1 回: パネルの 1 行は「用紙の向き：横」', sumL.includes('用紙の向き：横'), sumL);
  await shot(H, 'orient-2b-undone-host');
  await clickUndo(H);
  await sleep(1200);
  const d2h = await design(H);
  const d2m = await design(M);
  check('元に戻す 2 回目: こわれない（2 人の画面が同じ・イラストは 3 つ・横のまま）', JSON.stringify(d2h) === JSON.stringify(d2m) && Object.keys(d2h.stickers).length === 3 && d2h.orientation === 'landscape');
  console.log(`    2 回目に戻したもの: ${await histTop(H)}`);
  noNewErrors(e0, '(A) 向きの変更と元に戻す');

  // もう一度 縦にして、はみ出していれば「はみ出しを自動調整」
  console.log('(A2) 縦にして、はみ出しを自動調整');
  e0 = errors.length;
  if ((await H.locator('[data-testid=change-orientation]').count()) === 0) {
    // 元に戻したあと「決まった」が外れている（p3-requests に書いた）。続けるために、決定だけを店で付け直す
    console.log('    （元に戻したあと「向きを変更」が無いので、決定を付け直して続ける）');
    await H.evaluate(() => window.__app.store.decide('orientation', window.__app.store.design.value.orientation));
    await until(H, () => !!document.querySelector('[data-testid=change-orientation]'), null, 5000);
  }
  await openChange(H);
  await H.click('[data-testid=change-orientation-confirm]');
  await until(H, () => window.__app.store.design.value.orientation === 'portrait', null, 10000);
  const m0 = await settled(H);
  console.log(`    縦にした直後: はみ出し ${Math.round(m0?.overflowY ?? NaN)}px・文字 ${(await design(H)).type.scale}`);
  if ((m0?.overflowY ?? 0) > 0) {
    const fitBtn = H.locator('[data-guide=autofit]');
    check('はみ出している: 「はみ出しを自動調整」のボタンがある', (await fitBtn.count()) > 0);
    await fitBtn.first().click();
    const fit = await until(H, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0, null, 30000);
    const said = await H.evaluate(() => window.__app.ctx.toasts.value.map((t) => t.text).join(' / '));
    check('「はみ出しを自動調整」: 収まる、または「自動では収まりませんでした」と言う', fit || /自動では収まりませんでした/.test(said), said);
  } else check('縦にした直後: 収まっている（向きの見こみの文字サイズで当たる）', true);
  await shot(H, 'orient-3-portrait-fitted-host');
  noNewErrors(e0, '(A2)');

  // ═════ (B) 向きを変えたのと同じときに、メンバーがイラストを動かす ═════
  console.log('(B) 同時の書きこみ');
  e0 = errors.length;
  await openChange(H); // 縦 → 横
  const d0 = await design(M);
  const moveTo = { x: d0.stickers[pRight].x - 120, y: d0.stickers[pRight].y + 90 };
  // 同じときに: ホストが「変更する」/ メンバーが右の絵を動かす（メンバーの画面はまだ縦）
  await Promise.all([
    H.click('[data-testid=change-orientation-confirm]'),
    M.evaluate(([id, p]) => window.__app.store.updateSticker(id, p), [pRight, moveTo]),
  ]);
  await until(M, () => window.__app.store.design.value.orientation === 'landscape', null, 10000);
  await sleep(1500);
  const bh = await design(H);
  const bm = await design(M);
  check('同時の書きこみ: 2 人の画面のデザインが同じ', JSON.stringify(bh) === JSON.stringify(bm), JSON.stringify(bh.stickers[pRight]) + ' / ' + JSON.stringify(bm.stickers[pRight]));
  check('同時の書きこみ: イラストが消えない（3 つ）', Object.keys(bh.stickers).length === 3 && Object.keys(bm.stickers).length === 3);
  for (const [p, who] of [
    [H, 'ホスト'],
    [M, 'メンバー'],
  ]) {
    const b = await stickerBoxes(p);
    check(`同時の書きこみ（${who}）: 用紙のイラストが用紙の中`, insidePaper(b, [pRight, pLeft]), JSON.stringify({ paper: b.paper, r: b.stickers[pRight] }));
  }
  console.log(`    勝った書きこみ: 右の絵 ${JSON.stringify(bh.stickers[pRight])}`);
  noNewErrors(e0, '(B)');
  await s.ctx.close();

  // ═════ (C) 向きごとの内容を持つ内容包 ═════
  console.log('(C) 向きごとの内容（tate-pack）');
  e0 = errors.length;
  const t = await open2(browser, base, errors, { members: 2 });
  const tH = t.H;
  const tM = t.M; // あとで共有して見せる
  const tM2 = t.M2; // 共有の前に見る（サンプルの文章のまま）
  check('内容包を読み込める（ホスト）', await loadPack(tH, tatePack));
  await toStep(t, 'narabe');
  const decided = await decideOrientation(t, 'landscape');
  const portraitOver = (await tH.locator('[data-orientation=portrait][data-over=true]').count()) > 0;
  check('レイアウト: 横向きに決定（または、縦が入りきらないので横のまま）', decided || portraitOver);
  const yokoW = tatePack.blocks.kekka.size.w;
  const tateW = tatePack.byOrientation.portrait.blocks.kekka.size.w;
  /** 向きのカードの小さい絵の中身の印（fetch して SHA-1 の頭） */
  async function cardThumbs(p) {
    if ((await p.locator('[data-testid=preset-card]').count()) === 0) await p.click('[data-testid=change-orientation]').catch(() => undefined);
    await until(p, () => document.querySelectorAll('[data-testid=preset-card] img').length >= 2, null, 30000);
    await sleep(1500);
    return p.evaluate(async () => {
      const out = {};
      for (const c of document.querySelectorAll('[data-testid=preset-card]')) {
        const img = c.querySelector('img');
        if (!img) continue;
        const buf = await (await fetch(img.src)).arrayBuffer();
        const d = await crypto.subtle.digest('SHA-1', buf);
        out[c.getAttribute('data-orientation')] = [...new Uint8Array(d)].slice(0, 6).map((x) => x.toString(16)).join('');
      }
      return out;
    });
  }
  /** 縦にする: 入るなら「向きを変更」、入りきらないなら（カードはプレビューだけ）店で当てる */
  async function toOrientation(o) {
    if ((await tH.evaluate(() => window.__app.store.design.value.orientation)) === o) return 'same';
    if ((await tH.locator('[data-testid=change-orientation]').count()) > 0) {
      await openChange(tH);
      await tH.click('[data-testid=change-orientation-confirm]');
      await until(tH, (w) => window.__app.store.design.value.orientation === w, o, 10000);
      return 'ui';
    }
    await tH.evaluate(async (w) => {
      const { presetsFor } = await import('/src/presets/layouts.ts');
      const p = presetsFor(window.__app.ctx.packs.pack.value).find((x) => x.orientation === w);
      window.__app.store.applyPreset({ ...p, type: { scale: 0.85 } });
    }, o);
    await until(tH, (w) => window.__app.store.design.value.orientation === w, o, 10000);
    return 'store';
  }
  if (portraitOver) {
    // 入りきらない縦も、カードからプレビューはできる。プレビューの紙は縦用の内容
    const lab = await previewCard(tH, '[data-orientation=portrait] button[aria-label="縦向きをプレビュー"]');
    await sleep(800);
    check(`tate-pack・縦のプレビュー（帯「${lab}」）: 縦用の図（幅 ${tateW}）`, (await figW(tH)) === tateW, `figW=${await figW(tH)}`);
    await shot(tH, 'orient-4a-tatepack-portrait-preview-host');
    await tH.keyboard.press('Escape');
    await until(tH, () => !window.__app.ctx.trying.value, null, 5000);
  }
  for (const [o, label] of [
    ['landscape', '横'],
    ['portrait', '縦'],
    ['landscape', '横に戻す'],
  ]) {
    const how = await toOrientation(o);
    if (how === 'store') console.log(`    （${label}: 入りきらないと言われた向きなので、画面からは当てられない。店で当てて続ける）`);
    await until(tM2, (w) => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === w, o, 10000);
    await sleep(800);
    const want = o === 'portrait' ? tateW : yokoW;
    const hw = await figW(tH);
    check(`tate-pack・${label}: ホストの図は、その向きの図（幅 ${want}）`, hw === want, `figW=${hw}`);
    const m2w = await figW(tM2);
    check(`tate-pack・${label}: 共有していないメンバーは、サンプルの図のまま（幅 ${yokoW}）`, m2w === yokoW, `figW=${m2w}`);
    const m = await settled(tH);
    check(`tate-pack・${label}: 測りもの（図の幅の下限 tooNarrow なし・1 行に収まらない行なし）`, !!m && m.tooNarrow.length === 0 && m.fit.broken === 0, JSON.stringify(m && { tn: m.tooNarrow, br: m.fit.broken, ov: Math.round(m.overflowY) }));
    if (o === 'portrait') {
      console.log(`    tate-pack・縦（文字 ${(await design(tH)).type.scale}）: はみ出し ${Math.round(m?.overflowY)}px`);
      await shot(tH, 'orient-4-tatepack-portrait-host');
      await shot(tM2, 'orient-4-tatepack-portrait-member-unshared');
      const th = await cardThumbs(tH);
      // 小さい絵を作る係（probe）が、縦用の内容で描くか: 同じデザインを、この内容包と、差しかえを外した内容包で描いて比べる
      const pr = await tH.evaluate(async () => {
        const ctx = window.__app.ctx;
        const d = { ...window.__app.store.design.value, stickers: {}, slots: {} };
        const pack = ctx.packs.pack.value;
        const plain = { ...pack, byOrientation: undefined };
        const h = async (pk) => {
          const r = await ctx.probe.value.render(d, { pack: pk, png: true, width: 400 });
          if (!r.png) return null;
          const dg = await crypto.subtle.digest('SHA-1', await r.png.arrayBuffer());
          return [...new Uint8Array(dg)].slice(0, 6).map((x) => x.toString(16)).join('');
        };
        return { withOverride: await h(pack), without: await h(plain) };
      });
      console.log(`    向きのカードの小さい絵: ホスト ${JSON.stringify(th)}・測る係 ${JSON.stringify(pr)}`);
      check('tate-pack・縦: 向きのカードに小さい絵が出る', !!th.portrait && !!th.landscape);
      check('tate-pack・縦: 小さい絵を作る係が、縦用の内容で描く（差しかえを外したものとちがう）', !!pr.withOverride && !!pr.without && pr.withOverride !== pr.without);
      await tH.click('[data-testid=change-orientation-cancel]').catch(() => undefined);
      const pdf = await makePdf(tH, 'orient-5-tatepack-portrait-pdf');
      check('tate-pack・縦: PDF（印刷用のポスター）も縦用の図・縦の用紙', !!pdf && pdf.orientation === 'portrait' && pdf.figW === tateW, JSON.stringify(pdf && { o: pdf.orientation, w: pdf.figW }));
      check('tate-pack・縦: PDF は 1 ページ・文字が文字のまま・画像 0', !!pdf && /Pages:\s+1/.test(pdf.info) && pdf.text.replace(/\s/g, '').length > 500 && pdf.images === 0, pdf ? `${pdf.info.match(/Page size:.*/)?.[0]} text=${pdf.text.length} img=${pdf.images}` : 'null');
    }
  }
  // 共有すると、メンバーも縦用の図
  await viewPanel(tH, 1, '集合', 'lobby');
  check('ホスト: 読み込んだ文章を、メンバーにも表示できる', await sharePack(tH));
  await viewPanel(tH, 3, 'レイアウト', 'narabe');
  check('共有: メンバーの画面が、共有された文章になる', await until(tM, () => window.__app.ctx.packs.source.value !== 'dummy', null, 15000), await tM.evaluate(() => window.__app.ctx.packs.source.value));
  await toOrientation('portrait');
  await until(tM, () => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-orientation') === 'portrait', null, 10000);
  await sleep(1000);
  check('共有したメンバー・縦: 縦用の図', (await figW(tM)) === tateW, `figW=${await figW(tM)}`);
  check('共有したメンバー・縦: もう 1 人のメンバーも縦用の図', (await figW(tM2)) === tateW, `figW=${await figW(tM2)}`);
  await shot(tM, 'orient-6-tatepack-portrait-member-shared');
  noNewErrors(e0, '(C) tate-pack');
  await t.ctx.close();

  // ═════ (D) パネルを開いてすぐ「向きを変更」（見こみを測り終わる前）: はみ出した形で当たらない ═════
  for (const themeId of ['shinya', 'lemon']) {
    console.log(`(D) ${themeId}: パネルを開いてすぐ、横 → 縦`);
    e0 = errors.length;
    const q = await open2(browser, base, errors, { solo: true });
    await toStep(q, 'narabe');
    await decideOrientation(q, 'landscape');
    await q.H.evaluate(async (id) => {
      const { THEMES } = await import('/src/presets/themes.ts');
      const th = THEMES.find((x) => x.id === id);
      window.__app.store.applyTheme(th, th.name);
    }, themeId);
    await toStep(q, 'funiki');
    if ((await q.H.locator('[data-testid=orientation-summary]').count()) === 0) {
      // まだ決めていない（片方が入らない）ときは、決定を店で付けて「向きを変更」を出す
      await q.H.evaluate(() => window.__app.store.decide('orientation', 'landscape'));
    }
    await q.H.click('button[aria-label^="3. レイアウト"]');
    await q.H.locator('[role=dialog] button', { hasText: '自分だけ開く' }).click({ timeout: 3000 }).catch(() => undefined);
    const t0 = Date.now();
    // 測る前に押す（ボタンが押せない＝待っている、なら押せるようになるまで待つ。それも正しい作り）
    await q.H.click('[data-testid=change-orientation]', { timeout: 10000 });
    await q.H.click('[data-testid=change-orientation-go]', { timeout: 30000 });
    await q.H.click('[data-testid=change-orientation-confirm]', { timeout: 30000 });
    const waited = Date.now() - t0;
    await until(q.H, () => window.__app.store.design.value.orientation === 'portrait', null, 10000);
    const m = await settled(q.H, 20000);
    const d = await design(q.H);
    console.log(`    押してから当たるまで ${waited}ms・文字 ${d.type.scale}・余白 ${d.theme.density}・図 ${d.figure.maxScale}・はみ出し ${Math.round(m?.overflowY)}px`);
    check(`(D) ${themeId}: パネルを開いてすぐ向きを変えても、はみ出した形で当たらない`, !!m && m.overflowY <= 0, `overflowY=${m?.overflowY} scale=${d.type.scale}`);
    await shot(q.H, `orient-7-quick-change-${themeId}`);
    noNewErrors(e0, `(D) ${themeId}`);
    await q.ctx.close();
  }
});

await browser.close();
done();
