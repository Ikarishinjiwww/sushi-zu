/**
 * レビュー: 本物の Firebase・本物のマウスで、絵をドラッグしている途中に
 *   (a) 進行役が鍵をかける (b) ドラッグしている人が読みこみ直す (c) ほかの人が「のこした形」にもどす (d) 進行役がミッションを進める
 * をして、最後に全員のデザインがデータベースと同じ・ロックが残らない・ほかの人がすぐ動かせる、を見る。
 *   node e2e/review/interrupt.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, readRoom, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];
const PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function stickerBox(page, sid) {
  return page.evaluate((sid) => {
    const el = document.querySelector(`[data-testid=stage] .poster [data-sticker="${sid}"]`) || document.querySelector(`.poster [data-sticker="${sid}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
  }, sid);
}
const designOf = (p) => p.evaluate(() => JSON.stringify(window.__app.store.design.peek()));
async function dbDesign(page) {
  const raw = await readRoom(room, 'design');
  return page.evaluate(async (raw) => {
    const { normalizeDesign } = await import('/src/contracts/design.ts');
    const { defaultDesign } = await import('/src/store/room.ts');
    return JSON.stringify(normalizeDesign(raw, defaultDesign()));
  }, raw);
}

await withQuietServer(5197, async (base) => {
  const browser = await launchBrowser();
  try {
    const H = await openPerson(browser, base, { room, f, k, who: uid('hosti'), host: true, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const M = await openPerson(browser, base, { room, f, k, who: uid('memim'), profile: { name: 'えむ', avatar: 'ebi', device: 'pc' }, errors });
    const N = await openPerson(browser, base, { room, f, k, who: uid('memin'), profile: { name: 'えぬ', avatar: 'tamago', device: 'pc' }, errors });
    for (const p of [H, M, N]) await until(p.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await sleep(2500);
    await H.page.evaluate(async (px) => {
      const d = `data:image/png;base64,${px}`;
      const im = { thumb: d, screen: { mime: 'image/png', data: d, w: 1, h: 1 }, orig: { mime: 'image/png', data: d, w: 1, h: 1 } };
      const a = await window.__app.store.addAsset({ kind: 'upload', label: 'A', mock: false }, im);
      await new Promise((r) => setTimeout(r, 800));
      window.__app.store.setMission('sushi');
      window.__app.store.addSticker({ assetId: a, anchor: 'poster', x: 1800, y: 1300, w: 1400 });
    }, PX);
    await sleep(2500);
    const sid = await M.page.evaluate(() => Object.keys(window.__app.store.design.peek().stickers)[0]);
    check('絵が 1 枚置けた', !!sid);
    for (const p of [M, N]) await p.page.evaluate(() => { window.__app.ctx.tool.value = 'stickers'; });
    await sleep(800);

    const startDrag = async (P) => {
      const b = await stickerBox(P.page, sid);
      if (!b) return null;
      await P.page.mouse.move(b.x, b.y);
      await P.page.mouse.down();
      for (let i = 1; i <= 8; i += 1) { await P.page.mouse.move(b.x + i * 6, b.y + i * 3); await sleep(60); }
      return b;
    };
    const finishDrag = async (P, b) => {
      for (let i = 9; i <= 14; i += 1) { await P.page.mouse.move(b.x + i * 6, b.y + i * 3); await sleep(60); }
      await P.page.mouse.up();
    };
    const lockOwner = (P) => P.page.evaluate((sid) => window.__app.store.lockOwner(sid), sid);
    const allEqual = async (tag) => {
      await sleep(3500);
      const db = await dbDesign(H.page);
      for (const P of [H, M, N]) check(`${tag}: ${P.who.slice(0, 5)} がデータベースと同じ`, (await designOf(P.page)) === db);
      const locks = await Promise.all([H, M, N].map((P) => P.page.evaluate(() => Object.keys(window.__app.store.locks.peek()).length)));
      check(`${tag}: ロックが残っていない`, locks.every((n) => n === 0), locks.join('/'));
      const ghosts = await Promise.all([M, N].map((P) => P.page.evaluate(() => document.querySelectorAll('[data-dragging], [class*=ghost]').length)));
      check(`${tag}: ドラッグの影が残っていない`, ghosts.every((n) => n === 0), ghosts.join('/'));
    };

    // (a) 鍵
    let b = await startDrag(M);
    check('(a) M がつかんだ（N から見て M のもの）', !!b && (await until(N.page, (sid) => window.__app.store.lockOwner(sid) !== null, sid, 5000)));
    await H.page.evaluate(() => window.__app.store.setLocked(true));
    await sleep(1200);
    await finishDrag(M, b);
    await allEqual('(a) 鍵をかけた');
    await H.page.evaluate(() => window.__app.store.setLocked(false));
    await sleep(1500);

    // (b) 読みこみ直し
    b = await startDrag(M);
    await until(N.page, (sid) => window.__app.store.lockOwner(sid) !== null, sid, 5000);
    await M.page.reload();
    const t0 = Date.now();
    const freed = await until(N.page, (sid) => window.__app.store.lockOwner(sid) === null, sid, 20000);
    check('(b) 読みこみ直したら、ほかの人がすぐ動かせる', freed, `${Date.now() - t0}ms`);
    console.log(`   (b) lock freed after ${Date.now() - t0}ms`);
    await until(M.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await M.page.evaluate(() => { window.__app.ctx.tool.value = 'stickers'; });
    await allEqual('(b) 読みこみ直し');

    // (c) のこした形にもどす（N）
    const snap = await N.page.evaluate(() => window.__app.store.saveSnapshot('まえ'));
    await sleep(1000);
    b = await startDrag(M);
    await N.page.evaluate((id) => window.__app.store.restoreSnapshot(id), snap);
    await sleep(800);
    await finishDrag(M, b);
    await allEqual('(c) もどしながら');

    // (d) ミッションを進める
    b = await startDrag(M);
    await H.page.evaluate(() => window.__app.store.setMission('shiage'));
    await sleep(1200);
    await finishDrag(M, b);
    await allEqual('(d) ミッションを進めながら');
    const errs = errors.filter((e) => !/favicon/.test(e));
    check('エラー 0 件', errs.length === 0, errs.slice(0, 6).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
