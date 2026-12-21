/**
 * レビュー: データベースに、こわれた値・とても大きな値・文字列の HTML・10,000 枚のステッカーを直接書く
 * （リンクを持っていればだれでも書ける）。開いている画面が落ちない・白くならない・固まらないかを見る。
 *   node e2e/review/hostile.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];

async function poke(path, value) {
  const { initializeApp, deleteApp } = await import('firebase/app');
  const { getDatabase, ref, set } = await import('firebase/database');
  const app = initializeApp(fbConfig(), `poke-${Math.random()}`);
  try { await set(ref(getDatabase(app), `rooms/${room}/${path}`), value); } finally { await deleteApp(app); }
}

await withQuietServer(5198, async (base) => {
  const browser = await launchBrowser();
  try {
    const H = await openPerson(browser, base, { room, f, k, who: uid('hosth'), host: true, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, errors });
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const M = await openPerson(browser, base, { room, f, k, who: uid('memhm'), profile: { name: 'えむ', avatar: 'ebi', device: 'pc' }, errors });
    await until(M.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const P = await openPerson(browser, base, { room, f, k, who: uid('memhp'), profile: { name: 'ぴー', avatar: 'ikura', device: 'phone' }, viewport: { width: 390, height: 844 }, extra: { isMobile: true, hasTouch: true }, errors });
    await until(P.page, () => window.__app?.store?.me.value, null, 20000);
    await sleep(2000);
    const alive = async (tag) => {
      for (const X of [H, M, P]) {
        const ok = await X.page.evaluate(() => !!document.querySelector('[data-testid=room-bar], [data-testid=phone-sheet], [data-testid=stage]') && !document.querySelector('[data-testid=error-boundary]')).catch(() => false);
        const t0 = Date.now();
        await X.page.evaluate(() => 1).catch(() => null);
        check(`${tag}: ${X.who.slice(0, 5)} の画面が生きている`, ok);
        if (Date.now() - t0 > 2000) check(`${tag}: ${X.who.slice(0, 5)} が固まっていない`, false, `${Date.now() - t0}ms`);
      }
    };
    const xss = '<img src=x onerror="window.__pwned=1">';
    await poke('members/evilxxxxxxxxxxxx', { uid: 'evilxxxxxxxxxxxx', name: xss + 'A'.repeat(100000), avatar: 'maguro', device: 'pc', joinedAt: 1 });
    await poke('design/theme', { name: xss, palette: { paper: 'red;background:url(//evil)', ink: '#000' }, fonts: { title: 'x' }, shape: { radius: 1e308 } });
    await poke('design/layout', JSON.stringify({ kind: 'col', children: [{ kind: 'leaf', id: '__proto__' }, { kind: 'leaf', id: 'constructor' }] }));
    await sleep(2500);
    await alive('名前・テーマ・木がこわれている');
    const stickers = {};
    for (let i = 0; i < 10000; i += 1) stickers[`k${String(i).padStart(6, '0')}`] = { id: `k${i}`, assetId: 'nope', anchor: 'poster', x: i, y: i, w: 300, z: i, layer: 'front', rot: 0, by: 'x' };
    const t0 = Date.now();
    await poke('design/stickers', stickers);
    await sleep(4000);
    await alive('10,000 枚のステッカー');
    console.log(`   10k stickers written in ${Date.now() - t0}ms`);
    await poke('history/zzz', { id: 'zzz', kind: 'restore', label: xss, by: 'x', at: Date.now() + 10_000_000, before: '{"stickers":' + '['.repeat(5000) });
    await poke('snapshots/zzz', { id: 'zzz', name: xss, by: 'x', at: Date.now(), design: 'not json' });
    await poke('options/zzz', { reqId: 'zzz', say: xss, cards: [{ kind: 'image', assetId: '../../etc', label: xss }], at: 1 });
    await poke('requests/zzz', { id: 'zzz', by: 'x', at: 1, text: xss, target: 'theme', status: 'working' });
    await poke('assets/zzz', { id: 'zzz', kind: 'upload', label: xss, by: 'x', at: 1, w: 1, h: 1, thumb: 'javascript:alert(1)', mock: false });
    await poke('assetData/zzz', { mime: 'image/png', data: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIG9ubG9hZD0id2luZG93Ll9fcHduZWQ9MiIvPg==', w: 1, h: 1 });
    await poke('meta/mission', 'nope');
    await poke('votes/title', { a: '<b>', b: 12 });
    await sleep(3000);
    await alive('履歴・保存・案・素材がこわれている');
    // undo（いちばん新しい履歴がこわれている）
    const u = await M.page.evaluate(() => { try { return window.__app.store.undo(); } catch (e) { return 'threw ' + e; } });
    check('こわれた履歴で「もどす」を押しても落ちない', u === false || u === true, String(u));
    const pwned = await Promise.all([H, M, P].map((X) => X.page.evaluate(() => window.__pwned ?? 0)));
    check('文字列の HTML が動かない', pwned.every((x) => !x), pwned.join('/'));
    await H.page.screenshot({ path: new URL('../../docs/review/shots/hostile-host.png', import.meta.url).pathname });
    const errs = errors.filter((e) => !/favicon/.test(e));
    check('エラー 0 件', errs.length === 0, errs.slice(0, 6).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
