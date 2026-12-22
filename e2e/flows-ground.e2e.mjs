/**
 * 道具の流れ 3: 台紙のあるスタイルで、道具ぜんぶが正しく動く。
 *   E2E_PORT=5385 node e2e/flows-ground.e2e.mjs      （E2E_BASE=http://127.0.0.1:5300 なら、立っているサーバーを使う）
 *
 * (1) 「はみ出しを自動調整」が、台紙ありのスタイル（lemon・shinya・yuuyake）で、台紙なし（shirokuro）と同じに働く
 * (2) 測る係（probe）の小さい絵・ふつうの絵・PDF が画面と同じに見える（絵は並べて自分の目で見る）。PDF は文字が文字のまま・画像 0
 * (3) 縦向き + 台紙あり + 長い文章: 収まらないことを正直に言う（「収まっています」と言わない）
 * (4) 濃い台紙（shinya・yoru）で、線だけの絵が読める（下の色とのコントラスト 3 以上）。台紙の上の題の色も読める
 */
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { done, withServer } from './lib.mjs';
import { OUT, check, design, dismissToasts, dummy, loadPack, makePdf, open2, openBrowser, settled, shot, toStep, until, viewPanel } from './flows-kit.mjs';

const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE) : withServer;
const { browser, errors } = await openBrowser();
const noNew = (from, label) => check(`${label}: ページのエラーと console.error が 0 件`, errors.length === from, errors.slice(from, from + 4).join(' / '));
const applyTheme = (p, id) =>
  p.evaluate(async (x) => {
    const { THEMES } = await import('/src/presets/themes.ts');
    const t = THEMES.find((y) => y.id === x);
    window.__app.store.applyLook({ theme: t, typeScale: 1 }, t.name, 'style');
  }, id);

function longPack() {
  const p = JSON.parse(JSON.stringify(dummy));
  p.name = '長い試験用の文章';
  for (const id of ['toi', 'houhou', 'kousatsu']) {
    const items = p.blocks[id].items;
    items.push({ ...(items.filter((it) => it.t === 'p')[0] ?? items[0]) });
  }
  return p;
}

await serve(5385, async (base) => {
  // ═════ (1) 自動調整 ═════
  console.log('(1) はみ出しを自動調整（台紙あり・なし）');
  const s = await open2(browser, base, errors, { solo: true });
  const { H } = s;
  let e0 = errors.length;
  await toStep(s, 'narabe');
  const fitRows = [];
  for (const id of ['shirokuro', 'lemon', 'shinya', 'yuuyake']) {
    await applyTheme(H, id);
    await until(H, (x) => window.__app.store.design.value.theme.id === x, id, 5000);
    // 文字をいちばん大きく → はみ出す
    await H.evaluate(() => window.__app.store.setTypeScale(1.15));
    await H.evaluate(() => window.__app.store.applyFit({ density: 1.25 }));
    const m0 = await settled(H, 20000);
    await dismissToasts(H);
    let after = m0;
    let said = '';
    if ((m0?.overflowY ?? 0) > 0) {
      const btn = H.locator('[data-guide=autofit]');
      if ((await btn.count()) === 0) {
        check(`${id}: はみ出しているのに「はみ出しを自動調整」のボタンが無い`, false);
        continue;
      }
      await btn.first().click();
      await until(H, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0 || window.__app.ctx.toasts.value.some((t) => /自動では収まりませんでした/.test(t.text)), null, 40000);
      after = await settled(H, 20000);
      said = await H.evaluate(() => window.__app.ctx.toasts.value.map((t) => t.text).join(' / '));
    }
    const d = await design(H);
    const row = { id, before: Math.round(m0?.overflowY ?? NaN), after: Math.round(after?.overflowY ?? NaN), scale: d.type.scale, density: d.theme.density, minBodyMm: after?.minBodyMm, said };
    fitRows.push(row);
    console.log(`    ${id}: はみ出し ${row.before}px → ${row.after}px・文字 ${row.scale}・余白 ${row.density}・本文の最小 ${row.minBodyMm?.toFixed(2)}mm ${said ? `「${said}」` : ''}`);
    check(`${id}: 文字と余白を大きくすると、はみ出す`, row.before > 0);
    check(`${id}: 「はみ出しを自動調整」で収まる`, row.after <= 0, said);
    if (id === 'shinya') await shot(H, 'ground-1-autofit-shinya');
  }
  const plainScale = fitRows[0]?.scale;
  check('台紙ありの 3 つも、台紙なしと同じに働く（どれも収まり、文字は 0.85 より小さくならない）', fitRows.every((r) => r.after <= 0 && r.scale >= 0.85), JSON.stringify(fitRows.map((r) => [r.id, r.scale, r.after])));
  console.log(`    台紙なしの文字 ${plainScale}`);
  noNew(e0, '(1)');

  // ═════ (2) 小さい絵・ふつうの絵・PDF ═════
  console.log('(2) 測る係の絵・PDF が画面と同じ');
  e0 = errors.length;
  for (const id of ['shinya', 'yuuyake']) {
    await applyTheme(H, id);
    await until(H, (x) => window.__app.store.design.value.theme.id === x, id, 5000);
    await settled(H, 20000);
    // 画面のポスターだけを撮る
    const el = await H.$('[data-testid=stage] .poster');
    await el.screenshot({ path: `${OUT}ground-2-${id}-screen.png` });
    // 測る係の絵（PNG）
    const png = await H.evaluate(async () => {
      const probe = window.__app.ctx.probe.value;
      const d = window.__app.store.design.value;
      const r = await probe.render({ ...d, stickers: {}, slots: {} }, { pack: window.__app.ctx.packs.pack.value, png: true, width: 900 });
      if (!r.png) return null;
      const b = new Uint8Array(await r.png.arrayBuffer());
      let s = '';
      for (let i = 0; i < b.length; i += 1) s += String.fromCharCode(b[i]);
      return btoa(s);
    });
    if (png) writeFileSync(`${OUT}ground-2-${id}-probe.png`, Buffer.from(png, 'base64'));
    check(`${id}: 測る係が絵（PNG）を作れる`, !!png);
    const pdf = await makePdf(H, `ground-2-${id}-pdf`);
    check(`${id}: PDF は 1 ページ・文字が文字のまま・画像 0`, !!pdf && /Pages:\s+1/.test(pdf.info) && pdf.text.replace(/\s/g, '').length > 500 && pdf.images === 0, pdf ? `pages=${pdf.info.match(/Pages:.*/)?.[0]} text=${pdf.text.length} img=${pdf.images}` : 'null');
    check(`${id}: PDF の用紙は A0`, !!pdf && /Page size:\s+(3370|2384)/.test(pdf.info), pdf?.info.match(/Page size:.*/)?.[0]);
  }
  noNew(e0, '(2)');
  await s.ctx.close();

  // ═════ (3) 縦 + 台紙あり + 長い文章: 正直に言う ═════
  console.log('(3) 縦 + 台紙あり + 長い文章');
  e0 = errors.length;
  const t = await open2(browser, base, errors, { solo: true });
  await loadPack(t.H, longPack());
  await toStep(t, 'narabe');
  await applyTheme(t.H, 'yuuyake');
  await t.H.evaluate(() => window.__app.store.setFlag('participantNames', 'sushi'));
  await t.H.evaluate(async () => {
    const { presetsFor } = await import('/src/presets/layouts.ts');
    const p = presetsFor(window.__app.ctx.packs.pack.value).find((x) => x.orientation === 'portrait');
    window.__app.store.applyPreset({ ...p, type: { scale: 0.85 } });
  });
  await until(t.H, () => window.__app.store.design.value.orientation === 'portrait', null, 5000);
  const mt = await settled(t.H, 20000);
  console.log(`    縦 + ゆうやけ + すしの名前 + 長い文章（文字 0.85）: はみ出し ${Math.round(mt?.overflowY)}px`);
  if ((mt?.overflowY ?? 0) > 0) {
    const meter = await t.H.evaluate(() => document.querySelector('[data-testid=narabe-fit]')?.textContent ?? '');
    check('はみ出しているとき、目もりが「収まっています」と言わない', !/収まっています/.test(meter), meter);
    const btn = t.H.locator('[data-guide=autofit]');
    if ((await btn.count()) > 0) {
      await btn.first().click();
      await until(t.H, () => (window.__app.ctx.metrics.value?.overflowY ?? 1) <= 0 || window.__app.ctx.toasts.value.some((x) => /自動では収まりませんでした/.test(x.text)), null, 60000);
    }
    const ma = await settled(t.H, 20000);
    const said = await t.H.evaluate(() => window.__app.ctx.toasts.value.map((x) => x.text).join(' / '));
    const meter2 = await t.H.evaluate(() => document.querySelector('[data-testid=narabe-fit]')?.textContent ?? '');
    console.log(`    自動調整のあと: はみ出し ${Math.round(ma?.overflowY)}px・お知らせ「${said}」・目もり「${meter2.slice(0, 60)}」`);
    if ((ma?.overflowY ?? 0) > 0) {
      check('収まらないとき、正直に言う（お知らせ「自動では収まりませんでした」か、目もりに「はみ出し」）', /自動では収まりませんでした/.test(said) || /はみ出/.test(meter2), `${said} / ${meter2}`);
      check('収まらないとき、目もりが「収まっています」と言わない', !/収まっています/.test(meter2), meter2);
    } else check('自動調整で収まった（はみ出し 0 以下）', true);
    await shot(t.H, 'ground-3-portrait-long-yuuyake');
  } else check('縦 + 台紙あり + 長い文章が、文字 0.85 で収まった（試験の前提が成り立たない）', false, `overflowY=${mt?.overflowY}`);
  noNew(e0, '(3)');
  await t.ctx.close();

  // ═════ (4) 濃い台紙で、線だけの絵 ═════
  console.log('(4) 濃い台紙で、線だけの絵が読める');
  e0 = errors.length;
  const u = await open2(browser, base, errors, { solo: true });
  await toStep(u, 'sushi');
  const lineId = await u.H.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 200;
    const g = c.getContext('2d');
    g.strokeStyle = '#000';
    g.lineWidth = 10;
    g.beginPath();
    g.ellipse(100, 100, 70, 50, 0, 0, Math.PI * 2);
    g.stroke();
    const data = c.toDataURL('image/png');
    const img = { thumb: data, screen: { mime: 'image/png', data, w: 200, h: 200 }, orig: { mime: 'image/png', data, w: 200, h: 200 } };
    return window.__app.store.addAsset({ kind: 'drawing', label: 'せん', mock: true, lineArt: true }, img);
  });
  const sids = await u.H.evaluate((a) => {
    const st = window.__app.store;
    return [st.addSticker({ assetId: a, anchor: 'page', x: 10, y: 10, w: 220 }), st.addSticker({ assetId: a, anchor: 'houhou', x: 80, y: 200, w: 260 })];
  }, lineId);
  for (const id of ['shinya', 'yoru']) {
    await applyTheme(u.H, id);
    await until(u.H, (x) => window.__app.store.design.value.theme.id === x, id, 5000);
    await sleep(800);
    const res = await u.H.evaluate(async (ids) => {
      const { contrast, onGround, hasGround } = await import('/src/contracts/design.ts');
      const theme = window.__app.store.design.value.theme;
      const rgbHex = (c) => {
        const m = c.match(/\d+(\.\d+)?/g);
        if (!m) return null;
        return '#' + m.slice(0, 3).map((x) => Math.round(Number(x)).toString(16).padStart(2, '0')).join('');
      };
      const out = {};
      for (const sid of ids) {
        const el = document.querySelector(`[data-testid=stage] .poster [data-sticker="${sid}"] .p-lineart`);
        if (!el) {
          out[sid] = null;
          continue;
        }
        const r = el.getBoundingClientRect();
        // 絵の下の色: 絵をよけて、その点の要素の背景をたどる
        // 絵の下にある、ポスターの中の要素（舞台の上の編集用の重ね板はのぞく）で、色の付いたいちばん上のもの
        const poster = document.querySelector('[data-testid=stage] .poster');
        // 舞台のポスターは指を通さない（pointer-events: none）ので elementsFromPoint では拾えない。四角で探す（深いものから）
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const stack = [poster, ...poster.querySelectorAll('*')]
          .filter((x) => !x.closest('[data-sticker]'))
          .filter((x) => {
            const b = x.getBoundingClientRect();
            return b.width > 0 && cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
          })
          .reverse();
        let bg = null;
        for (const x of stack) {
          const c = getComputedStyle(x).backgroundColor;
          if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) {
            bg = rgbHex(c);
            break;
          }
        }
        const fg = rgbHex(getComputedStyle(el).backgroundColor);
        const f = getComputedStyle(el.closest('[data-sticker]')).filter;
        out[sid] = { fg, bg, ratio: fg && bg ? Math.round(contrast(fg, bg) * 100) / 100 : null, halo: f && f !== 'none' ? f : null };
      }
      return { out, ground: hasGround(theme) ? theme.palette.ground : null, title: hasGround(theme) ? Math.round(contrast(onGround(theme), theme.palette.ground) * 100) / 100 : null };
    }, sids);
    console.log(`    ${id}: ${JSON.stringify(res)}`);
    const [onPage, onBlock] = sids.map((x) => res.out[x]);
    check(`${id}: 用紙のふち（台紙の上）に置いた線だけの絵が読める（下の色とのコントラスト ${onPage?.ratio} ≥ 3、または縁取りあり）`, !!onPage && (onPage.ratio >= 3 || !!onPage.halo), JSON.stringify(onPage));
    check(`${id}: ブロックの中に置いた線だけの絵が読める（コントラスト ${onBlock?.ratio} ≥ 3）`, !!onBlock && onBlock.ratio >= 3, JSON.stringify(onBlock));
    if (res.title !== null) check(`${id}: 台紙の上の題の色が読める（${res.title} ≥ 4.5）`, res.title >= 4.5);
    await shot(u.H, `ground-4-lineart-${id}`);
  }
  noNew(e0, '(4)');
  await u.ctx.close();
});
await browser.close();
done();
