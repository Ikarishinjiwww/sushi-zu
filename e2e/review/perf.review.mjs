/**
 * レビュー: 遅いノート PC（CPU 4 倍おそく）で、60 枚の絵・40 枚の素材・4 人のカーソルが動いている部屋。
 * 進行役の画面の長い処理（50ms 超）と、ふんいきを当ててから画面が変わるまで・拡大の反応を測る。メモリの増え方も見る。
 *   node e2e/review/perf.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];
await withQuietServer(5196, async (base) => {
  const browser = await launchBrowser();
  try {
    const H = await openPerson(browser, base, { room, f, k, who: uid('hostp'), host: true, profile: { name: 'しん', avatar: 'maguro', device: 'pc' }, viewport: { width: 1280, height: 600 }, extra: { deviceScaleFactor: 1.25 }, errors });
    await until(H.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const others = [];
    for (const t of ['pa', 'pb', 'pc', 'pd']) {
      const o = await openPerson(browser, base, { room, f, k, who: uid('memp' + t), profile: { name: t, avatar: { pa: 'ebi', pb: 'tamago', pc: 'ikura', pd: 'kappa' }[t], device: 'pc' }, errors });
      others.push(o);
    }
    for (const o of others) await until(o.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await sleep(2000);
    // 40 枚の素材（240px の見本つき）と 60 枚の絵
    await H.page.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 800; c.height = 600;
      const g = c.getContext('2d');
      const ids = [];
      for (let i = 0; i < 40; i += 1) {
        g.clearRect(0, 0, 800, 600); g.fillStyle = `hsl(${i * 9},70%,50%)`; g.beginPath(); g.arc(400, 300, 250, 0, 7); g.fill();
        const screen = c.toDataURL('image/png');
        const t = document.createElement('canvas'); t.width = 240; t.height = 180; t.getContext('2d').drawImage(c, 0, 0, 240, 180);
        const thumb = t.toDataURL('image/png');
        ids.push(await window.__app.store.addAsset({ kind: 'drawing', label: 'e' + i, mock: false }, { thumb, screen: { mime: 'image/png', data: screen, w: 800, h: 600 }, orig: { mime: 'image/png', data: screen, w: 800, h: 600 } }));
      }
      await new Promise((r) => setTimeout(r, 3000));
      window.__app.store.setMission('sushi');
      for (let i = 0; i < 60; i += 1) window.__app.store.addSticker({ assetId: ids[i % 40], anchor: 'poster', x: 200 + (i % 10) * 400, y: 200 + Math.floor(i / 10) * 450, w: 360 });
    });
    await sleep(6000);
    for (const o of others) await o.context.close();
    await sleep(3000);
    const { initializeApp, deleteApp } = await import('firebase/app');
    const fdb = await import('firebase/database');
    const capp = initializeApp(fbConfig(), 'cursors');
    const cdb = fdb.getDatabase(capp);
    let curOn = process.env.CURSORS !== '0';
    const fake = ['memppaaaaaaaaaaa', 'memppbaaaaaaaaaa', 'memppcaaaaaaaaaa', 'memppdaaaaaaaaaa'];
    for (const [i, u] of fake.entries()) await fdb.set(fdb.ref(cdb, `rooms/${room}/members/${u}`), { uid: u, name: 'p' + i, avatar: ['ebi', 'tamago', 'ikura', 'kappa'][i], device: 'pc', joinedAt: Date.now() });
    const cursorLoop = (async () => { const t0 = Date.now(); while (Date.now() - t0 < 26000) { if (curOn) for (const [i, u] of fake.entries()) { const a = Date.now() / 500 + i; void fdb.set(fdb.ref(cdb, `rooms/${room}/cursors/${u}`), { x: Math.round(2000 + Math.cos(a) * 1500), y: Math.round(1500 + Math.sin(a) * 1000), at: Date.now() }); } await sleep(83); } })();
    const cdp = await H.context.newCDPSession(H.page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.RATE ?? 4) });
    await H.page.evaluate(() => {
      window.__long = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: false });
    });
    // 4 人がカーソルを動かす（1 秒に 12 回まで送られる）
    const moving = [cursorLoop]; const unused = others.map((o, i) => (async (i) => {
      const t0 = performance.now();
      while (performance.now() - t0 < 25000) { if (!window.__cursors) { await new Promise((r) => setTimeout(r, 200)); continue; } const a = (performance.now() / 500) + i; window.__app.store.moveCursor(2000 + Math.cos(a) * 1500, 1500 + Math.sin(a) * 1000); await new Promise((r) => setTimeout(r, 30)); }
    }, i));
    const mem0 = await H.page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    // ふんいきを当てて、絵が変わるまで
    const applyMs = [];
    for (const id of ['noren', 'kaitenzushi', 'shirokuro']) {
      const ms = await H.page.evaluate(async (id) => {
        const { THEMES } = await import('/src/presets/themes.ts');
        const t = THEMES.find((x) => x.id === id) ?? THEMES[1];
        const t0 = performance.now();
        window.__app.store.applyTheme(t);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - t0;
      }, id);
      applyMs.push(Math.round(ms));
      await sleep(1500);
    }
    // ホイールで拡大（ctrl なし = スクロール、ctrl あり = 拡大）
    const stage = await H.page.$('[data-testid=stage]');
    const bb = await stage.boundingBox();
    await H.page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    const w0 = Date.now();
    for (let i = 0; i < 10; i += 1) { await H.page.keyboard.down('Control'); await H.page.mouse.wheel(0, -100); await H.page.keyboard.up('Control'); }
    await H.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const zoomMs = Date.now() - w0;
    await Promise.all(moving);
    const long = await H.page.evaluate(() => window.__long);
    const mem1 = await H.page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    const sum = long.reduce((a, b) => a + b, 0);
    console.log(`   theme apply → paint (ms, 4x CPU): ${applyMs.join(', ')}; 10 ctrl+wheel steps: ${zoomMs}ms`);
    console.log(`   long tasks in ~30s: ${long.length}, total ${Math.round(sum)}ms, max ${Math.round(Math.max(0, ...long))}ms; heap ${Math.round(mem0 / 1e6)}MB → ${Math.round(mem1 / 1e6)}MB`);
    check('ふんいきを当てて 1 秒以内に変わる（4 倍おそい CPU）', applyMs.every((m) => m < 1000), applyMs.join(','));
    check('カーソルが動いている間、長い処理が 30 秒で合計 3 秒未満', sum < 3000, `${Math.round(sum)}ms`);
    const errs = errors.filter((e) => !/favicon/.test(e));
    check('エラー 0 件', errs.length === 0, errs.slice(0, 6).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
