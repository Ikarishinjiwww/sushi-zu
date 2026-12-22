/**
 * 道具の流れ 1b: 向きのカードの見こみが、うそを言わない（統括 14:25 のたのみ）。
 *   E2E_PORT=5382 node e2e/flows-outlook.e2e.mjs        （E2E_BASE=http://127.0.0.1:5300 なら、立っているサーバーを使う）
 *
 * 3 つの内容包（ふつうのダミー・短いダミー・長い試験用）× スタイル（はじめのまま / 台紙あり + すしの名前）で:
 *  - レイアウトのパネルの向きのカードに出た見こみ（「文字サイズ：標準」「文字が少し小さめ（10.1mm）」「文章が入りきりません」）を読む
 *  - その向きを、カードから実際に全員に反映して、測りもの（はみ出し・いちばん小さい本文の mm・縮めた行・1 行に収まらない行）を読む
 *  - カードの mm と、反映したあとの文字サイズ（mm）が同じ。入ると言った向きは本当に入り、入りきらないと言った向きは本当に入りきらない
 *  - 「この文章量では、横向きだけが収まります」は、片方が入りきらないときだけ
 * 表を shots/p3/flows/outlook.json に出す。
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { done, withServer } from './lib.mjs';
import { check, design, dummy, loadPack, metrics, open2, openBrowser, previewCard, settled, shot, toStep, until, writeJson } from './flows-kit.mjs';

const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE) : withServer;
const { browser, errors } = await openBrowser();
const BODY_MM = 10.6;
const mmOf = (scale) => (Math.round(BODY_MM * scale * 10) / 10).toFixed(1);

function shortPack() {
  const p = JSON.parse(JSON.stringify(dummy));
  p.name = '短いダミー';
  for (const b of Object.values(p.blocks)) {
    if (Array.isArray(b.items) && b.items.length > 1) b.items = b.items.slice(0, Math.max(1, Math.ceil(b.items.length / 2)));
  }
  return p;
}
function longPack() {
  const p = JSON.parse(JSON.stringify(dummy));
  p.name = '長い試験用の文章';
  for (const id of ['toi', 'houhou', 'kousatsu']) {
    const items = p.blocks[id].items;
    const ps = items.filter((it) => it.t === 'p');
    items.push({ ...(ps[0] ?? items[0]) });
  }
  return p;
}

/** カードの見こみを読む: { landscape: { text, mm, over }, portrait: … } */
async function readCards(H) {
  await until(H, () => document.querySelectorAll('[data-testid=preset-card] [data-testid=outlook-badge]').length === 2, null, 60000);
  await sleep(400);
  const raw = await H.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid=preset-card]')].map((c) => [c.getAttribute('data-orientation'), c.querySelector('[data-testid=outlook-badge]')?.textContent ?? ''])));
  const out = {};
  for (const [o, text] of Object.entries(raw)) {
    const m = /([\d.]+)mm/.exec(text);
    out[o] = { text, over: /入りきりません/.test(text), mm: /標準/.test(text) ? mmOf(1) : m ? Number(m[1]).toFixed(1) : null };
  }
  return out;
}

/**
 * その向きを、カードのプレビュー → 「全員に反映」で当てて測る。
 * いまの向きのカードはプレビューにならないので、先にもう片方を当ててから戻す（呼ぶ側の順番で）。
 */
async function applyVia(H, o) {
  const name = o === 'portrait' ? '縦向き' : '横向き';
  // 決まったあと（向きのカードがたたまれている）は、ホストの「向きを変更」からカードを出す
  let changing = false;
  if ((await H.locator(`[data-orientation=${o}] button[aria-label="${name}をプレビュー"]`).count()) === 0 && (await H.locator('[data-testid=change-orientation]').count()) > 0) {
    await H.click('[data-testid=change-orientation]');
    changing = true;
  }
  const label = await previewCard(H, `[data-orientation=${o}] button[aria-label="${name}をプレビュー"]`);
  const patchScale = await H.evaluate(() => window.__app.ctx.trying.value?.patch.type?.scale ?? null);
  const viaBar = (await H.locator('[data-testid=try-bar] button', { hasText: '全員に反映' }).count()) > 0;
  const viaDecide = !viaBar && (await H.locator('[data-testid=decide-orientation]:not([disabled])').count()) > 0;
  const viaChange = !viaBar && !viaDecide && (changing || (await H.locator('[data-testid=change-orientation-go]').count()) > 0);
  const canApply = viaBar || viaDecide || viaChange;
  if (viaChange) {
    // ホストが実際に押す道: 『◯』に変更 → 確認の「変更する」（見こみの答えごと 1 回で当たる）
    await H.click('[data-testid=change-orientation-go]', { timeout: 30000 });
    await H.click('[data-testid=change-orientation-confirm]', { timeout: 30000 });
  } else if (viaDecide) {
    // 決める前: プレビューした向きが決定のボタンの相手になる →『◯』に決定
    await H.click('[data-testid=decide-orientation]', { timeout: 30000 });
  } else if (viaBar) await H.click('[data-testid=try-bar] >> text=全員に反映');
  else {
    // 入りきらない向きは、プレビューだけ（反映のボタンが無い）。測りものはプレビューのもの
    await sleep(300);
  }
  await until(H, (w) => window.__app.store.design.value.orientation === w || !!window.__app.ctx.trying.value, o, 8000);
  const m = await settled(H, 20000);
  const d = await design(H);
  if (!canApply) await H.keyboard.press('Escape');
  return {
    label,
    how: viaChange ? '向きを変更' : viaDecide ? '決定' : viaBar ? '全員に反映' : 'なし',
    applied: canApply,
    patchScale,
    scale: canApply ? d.type.scale : patchScale,
    overflowY: m ? Math.round(m.overflowY) : null,
    minBodyMm: m ? Math.round(m.minBodyMm * 10) / 10 : null,
    minTextMm: m ? Math.round(m.minTextMm * 10) / 10 : null,
    shrunk: m?.fit.shrunk ?? null,
    broken: m?.fit.broken ?? null,
    tooNarrow: m?.tooNarrow ?? null,
  };
}

/** 画面の「はみ出しを自動調整」と同じ planFit を、いまのデザインをその向きの組み込みのレイアウトにして、測る係で回す */
const planIn = (H, o) =>
  H.evaluate(async (w) => {
    const { planFit } = await import('/src/poster/fitplan.ts');
    const { presetsFor } = await import('/src/presets/layouts.ts');
    const { normalizeLayout } = await import('/src/contracts/design.ts');
    const ctx = window.__app.ctx;
    const pack = ctx.packs.pack.value;
    const d0 = window.__app.store.design.value;
    const p = presetsFor(pack).find((x) => x.orientation === w);
    const d = { ...d0, orientation: w, layout: normalizeLayout(p.layout, d0.layout), type: { scale: 1 }, figure: p.figure ?? d0.figure, stickers: {}, slots: {} };
    const measure = async (x) => {
      const r = await ctx.probe.value.render({ ...x, stickers: {}, slots: {} }, { pack });
      return r.metrics;
    };
    const plan = await planFit(d, measure, { presets: presetsFor(pack) });
    if (!plan) return null;
    return plan.fits ? { fits: true, readable: plan.readable, knobs: plan.knobs, overflowY: Math.round(plan.overflowY) } : { fits: false, best: plan.best?.knobs, overflowY: Math.round(plan.best?.overflowY ?? NaN), options: (plan.options ?? []).map((x) => x.id ?? x.label) };
  }, o);

const table = [];
await serve(5382, async (base) => {
  const combos = [];
  for (const [packName, pack] of [
    ['ふつうのダミー', null],
    ['短いダミー', shortPack()],
    ['長い試験用', longPack()],
  ]) {
    for (const look of ['はじめのまま', 'ゆうやけ + すしの名前']) combos.push([packName, pack, look]);
  }
  // 台紙のあるスタイル・濃い色のスタイル × 縦（統括 14:55）。ふつうのダミーで
  for (const look of ['cobalt', 'lemon', 'shinya']) combos.push(['ふつうのダミー', null, look]);
  for (const [packName, pack, look] of combos) {
    {
      const e0 = errors.length;
      console.log(`\n${packName} × ${look}`);
      const s = await open2(browser, base, errors, { solo: true });
      const { H } = s;
      if (pack) await loadPack(H, pack);
      if (look !== 'はじめのまま') {
        // スタイルの道は flows-look が確かめる。ここでは見こみが変わるかだけを見るので、店で当てる
        await H.evaluate(async (lk) => {
          const { THEMES } = await import('/src/presets/themes.ts');
          const id = lk.startsWith('ゆうやけ') ? 'yuuyake' : lk;
          const t = THEMES.find((x) => x.id === id);
          window.__app.store.applyTheme(t, t.name);
          if (lk.startsWith('ゆうやけ')) window.__app.store.setFlag('participantNames', 'sushi');
        }, look);
      }
      await toStep(s, 'narabe');
      const cards = await readCards(H);
      console.log(`    見こみ: 横「${cards.landscape?.text}」 / 縦「${cards.portrait?.text}」`);
      const cardText = await H.evaluate(() => document.querySelector('[data-testid=task-card]')?.textContent ?? '');
      const onlyLine = /だけが収まります/.test(cardText);
      const oneOver = !!cards.landscape?.over !== !!cards.portrait?.over;
      check(`${packName} × ${look}: 「…だけが収まります」は、片方だけが入りきらないときだけ（出た=${onlyLine}・片方だけ=${oneOver}）`, onlyLine === oneOver || (oneOver && !onlyLine && /準備ができました|完了/.test(cardText)), cardText.slice(0, 120));
      const cur = await H.evaluate(() => window.__app.store.design.value.orientation);
      const other = cur === 'landscape' ? 'portrait' : 'landscape';
      const row = { pack: packName, look, cards };
      // もう片方 → いまの向き、の順で当てる（いまの向きはプレビューできないので）
      row[other] = await applyVia(H, other);
      if (row[other].applied) row[cur] = await applyVia(H, cur);
      else {
        // 反映できなかった（入りきらない）ので、いまの向きはそのまま測る
        const m = await settled(H, 15000);
        const d = await design(H);
        row[cur] = { applied: false, scale: d.type.scale, overflowY: Math.round(m?.overflowY ?? NaN), minBodyMm: Math.round((m?.minBodyMm ?? 0) * 10) / 10, minTextMm: Math.round((m?.minTextMm ?? 0) * 10) / 10, shrunk: m?.fit.shrunk, broken: m?.fit.broken, note: 'いまの向き（はじめの文字サイズ）' };
      }
      for (const o of ['landscape', 'portrait']) {
        const c = cards[o];
        const r = row[o];
        const name = o === 'portrait' ? '縦' : '横';
        console.log(`    ${name}: カード ${c.over ? '入りきらない' : `${c.mm}mm`} → ${r.applied ? `反映（${r.how}）` : 'プレビュー'} 文字 ${mmOf(r.scale ?? NaN)}mm・はみ出し ${r.overflowY}px・本文の最小 ${r.minBodyMm}mm・読む文字の最小 ${r.minTextMm}mm・縮めた行 ${r.shrunk}・収まらない行 ${r.broken}`);
        if (c.over) {
          check(`${packName} × ${look}・${name}: 「入りきりません」と言った向きは、プレビューしても本当にはみ出す`, (r.overflowY ?? 0) > 0, JSON.stringify(r));
          // 「はみ出しを自動調整」と同じ処理（planFit: 文字・余白・図の目もり）でも収まらないか
          const plan = await planIn(H, o);
          r.plan = plan;
          console.log(`      自動調整（planFit）なら: ${JSON.stringify(plan)}`);
          check(`${packName} × ${look}・${name}: 「入りきりません」と言った向きは、自動調整（文字・余白・図）でも読める形に収まらない`, !!plan && !(plan.fits && plan.readable), JSON.stringify(plan));
        } else if (r.applied || o === cur) {
          if (r.note) continue;
          check(`${packName} × ${look}・${name}: カードの mm（${c.mm}）と、反映したあとの文字サイズ（${mmOf(r.scale)}）が同じ`, c.mm === mmOf(r.scale), JSON.stringify(r));
          check(`${packName} × ${look}・${name}: 反映したら、本当に収まっている（はみ出し ${r.overflowY}px）`, (r.overflowY ?? 1) <= 0);
          check(`${packName} × ${look}・${name}: 本文の最小（${r.minBodyMm}mm）が、カードの mm から 0.3mm より小さくならない（読めない縮め方をしていない）`, r.minBodyMm !== null && r.minBodyMm >= Number(c.mm) - 0.3, JSON.stringify(r));
        }
      }
      check(`${packName} × ${look}: 入ると言った向きは、画面から当てられた（決定・向きを変更）`, ['landscape', 'portrait'].every((o) => cards[o]?.over || row[o]?.applied || row[o]?.note), JSON.stringify(['landscape', 'portrait'].map((o) => row[o]?.how)));
      await shot(H, `outlook-${table.length}`);
      table.push(row);
      check(`${packName} × ${look}: ページのエラーと console.error が 0 件`, errors.length === e0, errors.slice(e0, e0 + 3).join(' / '));
      await s.ctx.close();
    }
  }
  writeJson('outlook', table);
  // スタイルを替えたら見こみも変わる（少なくとも 1 つの内容包で、どれかのカードの文がちがう）
  const changed = [0, 2, 4, 6, 7].some((i) => table[i] && table[i + 1] && JSON.stringify(table[i].cards) !== JSON.stringify(table[i + 1].cards));
  check('スタイル（台紙あり・すしの名前）を替えると、見こみも変わる（どれかの内容包で）', changed, JSON.stringify(table.map((r) => [r.pack, r.look, r.cards.landscape?.text, r.cards.portrait?.text])));
});
await browser.close();
done();
