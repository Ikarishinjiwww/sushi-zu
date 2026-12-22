/**
 * 道具の流れ 2: スタイル・色・フォントを続けて替える。
 *   E2E_PORT=5384 node e2e/flows-look.e2e.mjs      （E2E_BASE=http://127.0.0.1:5300 なら、立っているサーバーを使う）
 *
 * (1) スタイル → 色 → フォント → 別のスタイル → 色 → 「元の色」と続けてプレビュー: 最後に押したものがプレビューされている
 * (2) 1 つずつ全員に反映: 2 人の画面が同じ・履歴とお知らせの文・フォントのあとも収まる・色だけなら文字の大きさは変わらない・
 *     「元に戻す」1 回ずつで 1 つ前に戻る
 * (3) 文字サイズの戻り: 小さくしないと収まらないスタイル（すしの名前 + ゆうやけ）→ プレーン: 標準に戻り、収まり、帯とお知らせの mm が測りものと合う
 * (4) 部分ごとの調整のあとでスタイルを替える: 2 人の画面で同じ（調整は消える）
 * (5) 色をこわれた値で入れても入らない・読めない色は直される（店の確かめ）
 * (6) 16 のスタイル × 2 つの向き: 一覧の小さい絵がぜんぶ出る。測る係（probe）のはみ出しが、画面の測りものと合う
 * (7) 書体が読めない（フォントの通信を止める）: 落ちない・小さい絵が出る・測る係と画面の測りものが合う
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { done, withServer } from './lib.mjs';
import { check, design, dismissToasts, histTop, metrics, open2, openBrowser, previewCard, settled, shot, toStep, until } from './flows-kit.mjs';
import { clickUndo } from './flows-kit.mjs';

const serve = process.env.E2E_BASE ? (_p, fn) => fn(process.env.E2E_BASE) : withServer;
const { browser, errors } = await openBrowser();
const BODY_MM = 10.6;
const mmOf = (scale) => (Math.round(BODY_MM * scale * 10) / 10).toFixed(1);
const noNew = (from, label, filter = () => true) => {
  const list = errors.slice(from).filter(filter);
  return check(`${label}: ページのエラーと console.error が 0 件`, list.length === 0, list.slice(0, 4).join(' / '));
};
const tab = (p, name) => p.click(`[data-guide=look-tabs] [role=radio] >> text="${name}"`);
const themeKey = (t) => JSON.stringify({ id: t.id, palette: t.palette, fonts: t.fonts, heading: t.heading, panel: t.panel });
const patchTheme = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__app.ctx.trying.value?.patch.theme ?? null)));
async function pickKey(p, picker, notBase = true) {
  return p.evaluate(
    ([sel, nb]) => {
      const els = [...document.querySelectorAll(`[data-testid=${sel}] [data-key]`)].filter((e) => !/適用中/.test(e.textContent ?? ''));
      const ks = els.map((e) => e.getAttribute('data-key')).filter((k) => k && (!nb || !/:base$/.test(k)));
      return ks[Math.floor(ks.length / 2)] ?? null;
    },
    [picker, notBase],
  );
}
async function previewKey(p, picker, key, re) {
  await until(p, (s) => document.querySelectorAll(`[data-testid=${s}] [data-key] button[aria-label$="をプレビュー"]`).length >= 3, picker, 10000);
  return previewCard(p, `[data-testid=${picker}] [data-key="${key}"] button[aria-label$="をプレビュー"]`, re);
}
const apply = async (p) => {
  await p.click('[data-testid=try-bar] >> text=全員に反映');
  await until(p, () => !window.__app.ctx.trying.value, null, 10000);
};
/** 測る係で、いまのデザインのはみ出しを測る（画面の測りものと比べるため） */
const probeOverflow = (p) =>
  p.evaluate(async () => {
    const probe = window.__app.ctx.probe.value;
    if (!probe) return null;
    const d = window.__app.store.design.value;
    const r = await probe.render({ ...d, stickers: {}, slots: {} }, { pack: window.__app.ctx.packs.pack.value });
    return r.metrics ? Math.round(r.metrics.overflowY) : null;
  });

await serve(5384, async (base) => {
  const s = await open2(browser, base, errors);
  const { H, M } = s;
  let e0 = errors.length;
  await toStep(s, 'funiki');
  const THEMES = await H.evaluate(async () => (await import('/src/presets/themes.ts')).THEMES.map((t) => JSON.parse(JSON.stringify(t))));
  const byId = Object.fromEntries(THEMES.map((t) => [t.id, t]));

  // ═════ (1) 続けてプレビュー ═════
  console.log('(1) 続けてプレビュー');
  const l1 = await previewCard(M, '[data-testid=theme-choice][data-theme="cobalt"] button[aria-label$="をプレビュー"]');
  check('スタイル「コバルト」をプレビュー', !!l1 && (await patchTheme(M))?.id === 'cobalt', l1);
  await tab(M, '色');
  const c1 = await pickKey(M, 'colorway-picker');
  const l2 = await previewKey(M, 'colorway-picker', c1, '^色「');
  const t2 = await patchTheme(M);
  check(`→ 色（${c1}）: コバルトの書体のまま、色だけ替わる`, !!l2 && JSON.stringify(t2.fonts) === JSON.stringify(byId.cobalt.fonts) && JSON.stringify(t2.palette) !== JSON.stringify(byId.cobalt.palette), l2);
  await tab(M, 'フォント');
  const f1 = await pickKey(M, 'typeset-picker');
  const l3 = await previewKey(M, 'typeset-picker', f1, '^フォント「|mm');
  const t3 = await patchTheme(M);
  check(`→ フォント（${f1}）: 色はさっきの色のまま、書体が替わる`, !!l3 && JSON.stringify(t3.palette) === JSON.stringify(t2.palette) && JSON.stringify(t3.fonts) !== JSON.stringify(t2.fonts), l3);
  await tab(M, '一覧');
  const l4 = await previewCard(M, '[data-testid=theme-choice][data-theme="lemon"] button[aria-label$="をプレビュー"]');
  const t4 = await patchTheme(M);
  check('→ 別のスタイル「レモンスカッシュ」: そのスタイルの色と書体', !!l4 && t4.id === 'lemon' && JSON.stringify(t4.palette) === JSON.stringify(byId.lemon.palette) && JSON.stringify(t4.fonts) === JSON.stringify(byId.lemon.fonts), l4);
  await tab(M, '色');
  const c2 = await pickKey(M, 'colorway-picker');
  const l5 = await previewKey(M, 'colorway-picker', c2, '^色「');
  const t5 = await patchTheme(M);
  check(`→ 色（${c2}）: レモンの書体のまま`, !!l5 && JSON.stringify(t5.fonts) === JSON.stringify(byId.lemon.fonts), l5);
  const hasBase = (await M.locator('[data-testid=colorway-picker] [data-key="color:base"]').count()) > 0;
  if (hasBase) {
    const l6 = await previewKey(M, 'colorway-picker', 'color:base', '^色「');
    const t6 = await patchTheme(M);
    check('→ 「元の色」: いまプレビュー中のスタイル（レモン）の元の色に戻る', !!l6 && JSON.stringify(t6.palette) === JSON.stringify(byId.lemon.palette), `${l6} ${JSON.stringify(t6?.palette)}`);
  } else check('→ 「元の色」のカード: レモンでは組の色と同じなので出ない（役 E の決まり）', true);
  check('ホストの画面は、プレビューの間も変わらない', (await design(H)).theme.id !== 'lemon');
  await M.keyboard.press('Escape');
  await until(M, () => !window.__app.ctx.trying.value, null, 5000);
  await tab(M, '一覧');
  noNew(e0, '(1)');

  // ═════ (2) 1 つずつ全員に反映 → 元に戻す ═════
  console.log('(2) 1 つずつ反映して、元に戻す');
  e0 = errors.length;
  const d0 = await design(H);
  await previewCard(M, '[data-testid=theme-choice][data-theme="mint"] button[aria-label$="をプレビュー"]');
  await apply(M);
  await until(H, () => window.__app.store.design.value.theme.id === 'mint', null, 8000);
  const dA = await design(H);
  check('反映「ミント」: 履歴「スタイルを「ミント」に変更」', (await histTop(H)) === 'スタイルを「ミント」に変更', await histTop(H));
  check('反映「ミント」: ホストへのお知らせも同じ言い方', await until(H, () => window.__app.ctx.toasts.value.some((t) => /スタイルを「ミント」に変更/.test(t.text)), null, 5000), await H.evaluate(() => window.__app.ctx.toasts.value.map((t) => t.text).join(' / ')));
  check('反映「ミント」: 2 人の画面が同じ', JSON.stringify(dA) === JSON.stringify(await design(M)));
  await dismissToasts(H);
  await tab(M, '色');
  const c3 = await pickKey(M, 'colorway-picker');
  const cName = await M.evaluate((k) => document.querySelector(`[data-testid=colorway-picker] [data-key="${k}"]`)?.textContent?.replace(/適用中|プレビュー/g, '').trim() ?? '', c3);
  await previewKey(M, 'colorway-picker', c3, '^色「');
  await apply(M);
  await until(H, (p) => JSON.stringify(window.__app.store.design.value.theme.palette) !== p, JSON.stringify(dA.theme.palette), 8000);
  const dB = await design(H);
  const hB = await histTop(H);
  check(`反映 色: 履歴「色を「…」に変更」（${hB}）`, /^色を「.+」に変更$/.test(hB) && (!cName || cName.includes(hB.slice(3, -4)) || hB.includes(cName.slice(0, 3))), `${hB} / カード ${cName}`);
  check('反映 色: お知らせも同じ言い方', await until(H, (h) => window.__app.ctx.toasts.value.some((t) => t.text.includes(h)), hB, 5000));
  check('反映 色: 文字の大きさは変わらない', dB.type.scale === dA.type.scale, `${dA.type.scale} → ${dB.type.scale}`);
  check('反映 色: 2 人の画面が同じ', JSON.stringify(dB) === JSON.stringify(await design(M)));
  await dismissToasts(H);
  await tab(M, 'フォント');
  const f2 = (await M.evaluate(() => [...document.querySelectorAll('[data-testid=typeset-picker] [data-key]')].map((e) => e.getAttribute('data-key')).find((k) => /gokubuto|pop|retro|kaku/.test(k ?? '')))) ?? (await pickKey(M, 'typeset-picker'));
  const lf = await previewKey(M, 'typeset-picker', f2, '^フォント「|mm');
  await apply(M);
  await until(H, (f) => JSON.stringify(window.__app.store.design.value.theme.fonts) !== f, JSON.stringify(dB.theme.fonts), 8000);
  const dC = await design(H);
  const hC = await histTop(H);
  check(`反映 フォント（${f2}）: 履歴「フォントを「…」に変更」（${hC}）`, /^フォントを「.+」に変更$/.test(hC), `${hC} / 帯 ${lf}`);
  check('反映 フォント: 色は変わらない', JSON.stringify(dC.theme.palette) === JSON.stringify(dB.theme.palette));
  const mC = await settled(H, 20000);
  check(`反映 フォント: はみ出していない（文字の大きさが合わせ直されている。${dB.type.scale} → ${dC.type.scale}）`, !!mC && mC.overflowY <= 0, `overflowY=${mC?.overflowY}`);
  check('反映 フォント: 2 人の画面が同じ', JSON.stringify(dC) === JSON.stringify(await design(M)));
  await shot(M, 'look-1-font-applied-member');
  // 元に戻す 1 回ずつ
  await dismissToasts(H);
  for (const [want, label] of [
    [dB, 'フォントを戻す → 色のあと'],
    [dA, '色を戻す → ミント'],
    [d0, 'スタイルを戻す → はじめ'],
  ]) {
    if ((await H.locator('[data-testid=undo][aria-disabled=true]').count()) > 0) {
      check(`元に戻す: ${label}（元に戻すボタンが押せる）`, false, '元に戻せる操作が無い');
      break;
    }
    await clickUndo(H);
    const ok = await until(H, (k) => {
      const t = window.__app.store.design.value.theme;
      return JSON.stringify({ id: t.id, palette: t.palette, fonts: t.fonts, heading: t.heading, panel: t.panel }) === k;
    }, themeKey(want.theme), 8000);
    await sleep(500);
    check(`元に戻す: ${label}（2 人とも）`, ok && themeKey((await design(M)).theme) === themeKey(want.theme) && (await design(H)).type.scale === want.type.scale, `${(await design(H)).theme.id} ${(await design(H)).type.scale}/${want.type.scale}`);
  }
  await tab(M, '一覧');
  noNew(e0, '(2)');

  // ═════ (3) 文字サイズの戻り ═════
  console.log('(3) 文字サイズの戻り');
  e0 = errors.length;
  await H.evaluate(() => window.__app.store.setFlag('participantNames', 'sushi'));
  await previewCard(M, '[data-theme="yuuyake"] button[aria-label$="をプレビュー"]');
  const ly = await M.evaluate(() => window.__app.ctx.trying.value?.label ?? '');
  await apply(M);
  await until(H, () => window.__app.store.design.value.theme.id === 'yuuyake', null, 8000);
  const dY = await design(H);
  const mY = await settled(H, 20000);
  console.log(`    すしの名前 + ゆうやけ: 帯「${ly}」・文字 ${mmOf(dY.type.scale)}mm・はみ出し ${Math.round(mY?.overflowY)}px・本文の最小 ${mY?.minBodyMm?.toFixed(2)}mm`);
  check('すしの名前 + ゆうやけ: 反映したら収まっている', !!mY && mY.overflowY <= 0);
  await dismissToasts(M);
  const lp = await previewCard(M, '[data-theme="shirokuro"] button[aria-label$="をプレビュー"]');
  const pScale = await M.evaluate(() => window.__app.ctx.trying.value?.patch.type?.scale ?? null);
  const mP = await settled(M, 20000);
  console.log(`    → プレーンをプレビュー: 帯「${lp}」・文字 ${mmOf(pScale)}mm・はみ出し ${Math.round(mP?.overflowY)}px`);
  check('プレーンのプレビュー: 文字が標準（1）より小さくならない（標準で収まるので）', pScale !== null && pScale >= 1 - 1e-6, `${pScale}`);
  check('プレーンのプレビュー: はみ出していない', !!mP && mP.overflowY <= 0);
  const mmInLabel = (lp ?? '').match(/([\d.]+)→([\d.]+)mm/);
  if (dY.type.scale < 1) check(`プレーンのプレビュー: 帯が「${mmOf(dY.type.scale)}→${mmOf(pScale)}mm」と、いまの大きさとくらべて言う`, !!mmInLabel && mmInLabel[1] === mmOf(dY.type.scale) && mmInLabel[2] === mmOf(pScale), lp);
  await apply(M);
  await until(H, () => window.__app.store.design.value.theme.id === 'shirokuro', null, 8000);
  const dP = await design(H);
  const mPa = await settled(H, 20000);
  const toastP = await M.evaluate(() => window.__app.ctx.toasts.value.map((t) => t.text).join(' / '));
  console.log(`    反映: 文字 ${mmOf(dP.type.scale)}mm・本文の最小 ${mPa?.minBodyMm?.toFixed(2)}mm・お知らせ「${toastP}」`);
  check('プレーンを反映: 文字が標準の大きさに戻る', dP.type.scale >= 1 - 1e-6, `${dP.type.scale}`);
  check('プレーンを反映: はみ出していない', !!mPa && mPa.overflowY <= 0);
  if (dY.type.scale < 1) {
    const mt = toastP.match(/（([\d.]+)→([\d.]+)mm）/);
    check(`プレーンを反映: お知らせの mm（${mt?.[2]}）が、反映した文字サイズ（${mmOf(dP.type.scale)}）と同じ`, !!mt && mt[2] === mmOf(dP.type.scale) && mt[1] === mmOf(dY.type.scale), toastP);
  }
  check(`プレーンを反映: 測りものの本文の最小（${mPa?.minBodyMm?.toFixed(2)}mm）が、言った mm と 0.2mm 以内`, !!mPa && Math.abs(mPa.minBodyMm - Number(mmOf(dP.type.scale))) <= 0.2);
  await shot(H, 'look-2-plain-after-yuuyake-host');
  noNew(e0, '(3)');

  // ═════ (4) 部分ごとの調整のあとでスタイルを替える ═════
  console.log('(4) 部分ごとの調整 → スタイル');
  e0 = errors.length;
  await H.evaluate(() => window.__app.store.patchTheme({ heading: 'marker' }));
  await until(M, () => window.__app.store.design.value.theme.heading === 'marker', null, 5000);
  const tweaked = await design(M);
  console.log(`    部分の調整のあと: id=${tweaked.theme.id}・見出し=${tweaked.theme.heading}・履歴「${await histTop(H)}」`);
  await previewCard(M, '[data-theme="cobalt"] button[aria-label$="をプレビュー"]');
  await apply(M);
  await until(H, () => window.__app.store.design.value.theme.id === 'cobalt', null, 8000);
  const dK = await design(H);
  check(`部分の調整のあとでスタイルを替える: 2 人の画面で同じ（見出し=${dK.theme.heading}）`, JSON.stringify(dK) === JSON.stringify(await design(M)));
  check('部分の調整のあとでスタイルを替える: 新しいスタイルの見出しになる（部分の調整は消える）', dK.theme.heading === byId.cobalt.heading, `${dK.theme.heading} / ${byId.cobalt.heading}`);
  noNew(e0, '(4)');

  // ═════ (5) こわれた色・読めない色（店の確かめ） ═════
  console.log('(5) こわれた色・読めない色');
  e0 = errors.length;
  const ink0 = (await design(H)).theme.palette.ink;
  for (const bad of ['', '#12', 'red;', 'url(x)', '#12345g']) {
    await H.evaluate((c) => window.__app.store.patchTheme({ palette: { ink: c } }), bad);
    await sleep(150);
    check(`こわれた色「${bad}」は入らない`, (await design(H)).theme.palette.ink === ink0 && (await design(M)).theme.palette.ink === ink0);
  }
  // 読めない色（紙と同じ色）は、自由に選ぶ色の窓から: 文字の色を紙の色にする
  await tab(M, '部分ごと');
  let hasFree = false;
  for (const chip of ['タイトル', '見出し', '本文', '語り']) {
    await M.click(`[data-testid=part-chips] button:has-text("${chip}")`).catch(() => undefined);
    hasFree = await until(M, () => !!document.querySelector('[data-testid=part-popover] [data-testid=free-color] input[type=color]'), null, 4000);
    if (hasFree) {
      console.log(`    「自由に選ぶ」: ${chip}`);
      break;
    }
  }
  if (hasFree) {
    const paper = (await design(M)).theme.palette.paper;
    await M.locator('[data-testid=part-popover] [data-testid=free-color] input[type=color]').first().fill(paper);
    await M.evaluate(() => document.querySelector('[data-testid=part-popover] [data-testid=free-color] input[type=color]')?.dispatchEvent(new Event('change', { bubbles: true })));
    const noted = await until(M, () => /読みやすい色に調整しました/.test(document.querySelector('[data-testid=part-popover]')?.textContent ?? document.body.textContent ?? ''), null, 5000);
    check('紙と同じ色を選ぶと「読みやすい色に調整しました」', noted);
    const role = await M.evaluate(() => document.querySelector('[data-testid=part-popover] [data-role-active]')?.getAttribute('data-role-active') ?? 'ink');
    const pal = (await design(M)).theme.palette;
    const tp = await M.evaluate(() => JSON.parse(JSON.stringify(window.__app.ctx.trying.value?.patch.theme?.palette ?? null)));
    const used = tp ?? pal;
    check(`紙と同じ色は、そのまま入らない（${role} が紙と同じ色にならない）`, String(used[role]).toLowerCase() !== String(used.paper).toLowerCase(), JSON.stringify(used));
    await shot(M, 'look-3-free-color');
  } else check('部分ごと → 本文 → 「自由に選ぶ」がある', false, '色の窓が見つからない');
  await M.keyboard.press('Escape');
  await M.keyboard.press('Escape');
  await tab(M, '一覧').catch(() => undefined);
  noNew(e0, '(5)');

  // ═════ (5b) プレビューのまま 90 秒なにもしない: プレビューが残る（R が 1 回見た「黙って消えた」の確かめ） ═════
  console.log('(5b) プレビューのまま 90 秒');
  e0 = errors.length;
  await tab(M, '色');
  const cIdle = await pickKey(M, 'colorway-picker');
  await previewKey(M, 'colorway-picker', cIdle, '^色「');
  // 消えたら、何が同じときに変わったかを見るための記録（時刻つき）
  await M.evaluate(() => {
    const t0 = Date.now();
    const log = (window.__idleLog = []);
    const a = window.__app;
    const rec = (k) => (v) => log.push([Date.now() - t0, k, typeof v === 'object' && v ? JSON.stringify(v).slice(0, 160) : String(v)]);
    window.__idleOff = [
      a.ctx.trying.subscribe((v) => log.push([Date.now() - t0, 'trying', v ? v.label : 'null'])),
      a.ctx.panel.subscribe(rec('panel')),
      a.store.canEdit.subscribe(rec('canEdit')),
      a.store.meta.subscribe((m) => log.push([Date.now() - t0, 'meta', JSON.stringify({ ...m, helperAliveAt: m?.helperAliveAt ? 'n' : 0 }).slice(0, 200)])),
      a.store.design.subscribe((d) => log.push([Date.now() - t0, 'design', JSON.stringify(d.theme).length + ':' + d.theme.id])),
      a.store.status.subscribe(rec('status')),
      a.store.history.subscribe((h) => log.push([Date.now() - t0, 'history', h[0]?.label ?? ''])),
    ];
  });
  const idle0 = await M.evaluate(() => ({ label: window.__app.ctx.trying.value?.label ?? null, tab: document.querySelector('[data-guide=look-tabs] [role=radio][aria-checked=true]')?.textContent ?? null }));
  await sleep(90000);
  const idle1 = await M.evaluate(() => ({ label: window.__app.ctx.trying.value?.label ?? null, tab: document.querySelector('[data-guide=look-tabs] [role=radio][aria-checked=true]')?.textContent ?? null, bar: !!document.querySelector('[data-testid=try-bar]') }));
  const idleLog = await M.evaluate(() => {
    for (const f of window.__idleOff ?? []) f();
    return window.__idleLog ?? [];
  });
  if (!idle1.label) console.log('    消えたときの記録:\n' + idleLog.map((x) => `      ${x[0]}ms ${x[1]} ${x[2]}`).join('\n'));
  else console.log(`    90 秒のあいだの変化: ${idleLog.length} 件（${[...new Set(idleLog.map((x) => x[1]))].join('・')}）`);
  check(`プレビューのまま 90 秒: プレビューが残る（帯「${idle0.label}」→「${idle1.label}」）`, !!idle1.label && idle1.label === idle0.label && idle1.bar, JSON.stringify(idle1));
  check(`プレビューのまま 90 秒: タブもそのまま（${idle0.tab} → ${idle1.tab}）`, idle1.tab === idle0.tab);
  await M.keyboard.press('Escape');
  await tab(M, '一覧').catch(() => undefined);
  noNew(e0, '(5b)');
  await s.ctx.close();

  // ═════ (6)(7) 16 のスタイル × 2 つの向き（ふつう / 書体が読めない） ═════
  for (const blockFonts of [false, true]) {
    const tag = blockFonts ? '書体が読めない' : 'ふつう';
    console.log(`(${blockFonts ? 7 : 6}) 16 のスタイル × 2 つの向き（${tag}）`);
    e0 = errors.length;
    const r = await open2(browser, base, errors, { solo: true, blockFonts });
    await toStep(r, 'funiki');
    for (const o of ['landscape', 'portrait']) {
      if (o === 'portrait') {
        // 向きは、ホストの店で替える（向きを変える道は flows-orientation が確かめる）
        await r.H.evaluate(async () => {
          const { presetsFor } = await import('/src/presets/layouts.ts');
          const p = presetsFor(window.__app.ctx.packs.pack.value).find((x) => x.orientation === 'portrait');
          window.__app.store.applyPreset({ ...p, type: { scale: 0.9 } });
        });
        await until(r.H, () => window.__app.store.design.value.orientation === 'portrait', null, 8000);
      }
      const ids = await r.H.evaluate(() => [...document.querySelectorAll('[data-testid=theme-choice]')].map((e) => e.getAttribute('data-theme')));
      let shown = 0;
      const missing = [];
      for (const id of ids) {
        const card = r.H.locator(`[data-testid=theme-choice][data-theme="${id}"]`);
        await card.scrollIntoViewIfNeeded();
        const ok = await until(r.H, (x) => {
          const img = document.querySelector(`[data-testid=theme-choice][data-theme="${x}"] img`);
          return !!img && img.complete && img.naturalWidth > 0;
        }, id, 20000);
        if (ok) shown += 1;
        else missing.push(id);
      }
      check(`${tag}・${o === 'portrait' ? '縦' : '横'}: スタイルの一覧の小さい絵がぜんぶ出る（${shown}/${ids.length}）`, ids.length >= 16 && shown === ids.length, missing.join(','));
      const m = await settled(r.H, 20000);
      const po = await probeOverflow(r.H);
      check(`${tag}・${o === 'portrait' ? '縦' : '横'}: 測る係のはみ出し（${po}px）と画面の測りもの（${Math.round(m?.overflowY)}px）が 4px 以内`, po !== null && !!m && Math.abs(po - m.overflowY) <= 4);
      const spill = await r.H.evaluate(() => document.querySelector('[data-testid=stage] .poster')?.getAttribute('data-overflow'));
      check(`${tag}・${o === 'portrait' ? '縦' : '横'}: 画面の赤い帯（data-overflow=${spill}）と測りものが同じことを言う`, !!m && (spill === '1') === m.overflowY > 0);
      await shot(r.H, `look-4-gallery-${blockFonts ? 'nofont' : 'font'}-${o}`);
    }
    // 書体の通信を止めると、読みこみの失敗は console に出る（ブラウザが出すもの）。それ以外は 0 件
    noNew(e0, `(${tag})`, (e) => !(blockFonts && /Failed to load resource|net::ERR_FAILED|fonts\.g|woff/.test(e)));
    await r.ctx.close();
  }
});
await browser.close();
done();
