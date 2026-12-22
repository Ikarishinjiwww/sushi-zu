/**
 * レビュー: 「ことばでたのむ」を練習用の鍵（mock）で、本物の Firebase の部屋で動かす。
 *  - メンバーが画面からたのむ → 進行役の処理役が受けて、案が返る
 *  - 外（api.anthropic.com / api.openai.com）へのリクエストが 0 件
 *  - 進行役が処理の途中で読みこみ直す → たのみごとが「動いている」のまま残らない
 *  - 進行役が処理役を止める（helper off）→ メンバーの欄が送れないまま固まらない
 *   node e2e/review/askflow.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];
const outside = [];

await withQuietServer(5198, async (base) => {
  const browser = await launchBrowser();
  try {
    const H = await openPerson(browser, base, { room, f, k, who: uid('hosta'), host: true, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await H.context.addInitScript(() => localStorage.setItem('sushi-studio.helper.v1', JSON.stringify({ anthropicKey: 'mock', openaiKey: 'mock', enabled: true })));
    await H.context.route(/api\.(anthropic|openai)\.com/, (r) => { outside.push(r.request().url()); r.abort(); });
    await H.page.reload();
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const M = await openPerson(browser, base, { room, f, k, who: uid('memam'), profile: { name: 'えむ', avatar: 'ebi', device: 'pc' }, errors });
    await M.context.route(/api\.(anthropic|openai)\.com/, (r) => { outside.push(r.request().url()); r.abort(); });
    await until(M.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await H.page.evaluate(() => window.__app.store.setMission('funiki'));
    check('メンバーから見て、進行役が受けつけている', await until(M.page, () => window.__app.store.helperAlive.value, null, 30000));
    await sleep(1500);
    // メンバーがふんいきの欄でたのむ
    const box = M.page.locator('[data-testid=ask][data-target=theme] textarea, [data-testid=ask][data-target=theme] input').first();
    await box.fill('もう少しあたたかく');
    await box.press('Enter');
    const got = await until(M.page, () => Object.keys(window.__app.store.options.value).length > 0, null, 90000);
    check('案が返ってくる', got);
    const st = await M.page.evaluate(() => window.__app.store.requests.peek().map((r) => r.status));
    check('たのみごとが done', st.every((s) => s === 'done'), st.join(','));

    // 進行役が処理の途中で読みこみ直す
    const before = await M.page.evaluate(() => window.__app.store.requests.peek().length);
    await M.page.evaluate(() => window.__app.store.request('もっとあかるく', 'theme'));
    await until(H.page, () => window.__app.store.requests.peek().some((r) => r.status === 'working'), null, 20000);
    await H.page.reload();
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const ended = await until(M.page, (n) => { const r = window.__app.store.requests.peek(); return r.length > n && r.every((x) => x.status === 'done' || x.status === 'error'); }, before, 120000);
    check('進行役が読みこみ直しても、たのみごとが終わる（done か error）', ended, JSON.stringify(await M.page.evaluate(() => window.__app.store.requests.peek().map((r) => [r.status, r.note, r.error]))));

    // 処理役を止める（設定で off）→ メンバーの欄
    await H.page.evaluate(() => window.__app.ctx.helperSig.peek()?.stop?.());
    await M.page.evaluate(() => window.__app.store.request('みどりっぽく', 'theme'));
    await sleep(2000);
    await H.page.evaluate(() => window.__app.ctx.helperSig.peek()?.destroy?.());
    await H.page.close();
    const off = await until(M.page, () => !window.__app.store.helperAlive.value, null, 60000);
    check('進行役が閉じると、メンバーの欄が「いまは たのめない」になる（60 秒以内）', off);
    const offShown = await until(M.page, () => !!document.querySelector('[data-testid=ask-off]'), null, 5000);
    check('「いまは たのめない」の 1 行が出る', offShown);
    check('外へのリクエストが 0 件', outside.length === 0, outside.slice(0, 3).join(' '));
    const errs = errors.filter((e) => !/favicon/.test(e));
    check('エラー 0 件', errs.length === 0, errs.slice(0, 6).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
