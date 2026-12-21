/**
 * レビュー: 本物の Firebase で、アプリの画面を 4 人分（進行役 + 3 人）開き、
 * 全員が同時にランダムな操作（ふんいき・ならべ方・つまみのドラッグ・絵を置く/動かす/消す・のこす/もどす・undo）を
 * window.__app.store から何百回もして、最後に全員のデザインが同じになり、例外が 0 件かを見る。
 *   node e2e/review/multi.review.mjs        （OPS=120 SEED=7 で変えられる）
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { withQuietServer as withServer, deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, readRoom, roomId, uid, until } from './rt.mjs';

const PORT = 5196;
const OPS = Number(process.env.OPS ?? 120);
const SKEW = Number(process.env.SKEW ?? 0); // 1 人の時計をずらす（ms）

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];

const people = [
  { who: uid('hostr'), host: true, profile: { name: 'しんこう', avatar: 'maguro', device: 'pc' } },
  { who: uid('mema'), profile: { name: 'えー', avatar: 'ebi', device: 'pc' } },
  { who: uid('memb'), profile: { name: 'びー', avatar: 'tamago', device: 'pc' } },
  { who: uid('memc'), profile: { name: 'しー', avatar: 'ikura', device: 'pc' }, skew: SKEW },
];

await withServer(PORT, async (base) => {
  const browser = await launchBrowser();
  try {
    const open = [];
    for (const p of people) {
      const extra = {};
      const o = await openPerson(browser, base, { room, f, k, who: p.who, host: !!p.host, profile: p.profile, skew: p.skew ?? 0, errors });
      open.push(o);
      if (p.host) await until(o.page, () => window.__app?.store?.phase.value === 'ready' && !!window.__app.store.me.value, null, 20000);
    }
    for (const o of open) check(`${o.who.slice(0, 5)} が部屋に入れた`, await until(o.page, () => window.__app?.store?.me.value !== null && window.__app.store.phase.value === 'ready', null, 20000));
    await sleep(3000); // vite の依存の再読みこみが落ち着くまで
    for (const o of open) await until(o.page, () => window.__app?.store?.me.value !== null && window.__app.store.phase.value === 'ready', null, 20000);
    // 絵を 2 枚（進行役が入れる）
    await open[0].page.evaluate(async () => {
      const px = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      const d = `data:image/png;base64,${px}`;
      const im = { thumb: d, screen: { mime: 'image/png', data: d, w: 1, h: 1 }, orig: { mime: 'image/png', data: d, w: 1, h: 1 } };
      await window.__app.store.addAsset({ kind: 'upload', label: 'A', mock: false }, im);
      await window.__app.store.addAsset({ kind: 'upload', label: 'B', mock: false }, im);
    });
    for (const o of open) await until(o.page, () => window.__app.store.assets.value.length === 2);

    // 全員で同時にランダム操作
    const t0 = Date.now();
    await Promise.all(
      open.map((o, idx) =>
        o.page.evaluate(
          async ([ops, seed]) => {
            let s = seed;
            const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
            const pick = (a) => a[Math.floor(r() * a.length)];
            const st = window.__app.store;
            const wait = (ms) => new Promise((res) => setTimeout(res, ms));
            const mods = await Promise.all([import('/src/presets/themes.ts'), import('/src/presets/layouts.ts')]);
            const THEMES = mods[0].THEMES, PRESETS = mods[1].LAYOUT_PRESETS;
            const ids = () => st.assets.peek().map((a) => a.id);
            for (let n = 0; n < ops; n += 1) {
              const d = st.design.peek();
              const sk = Object.keys(d.stickers);
              const op = r();
              try {
                if (op < 0.1) st.applyTheme(pick(THEMES));
                else if (op < 0.15) st.applyPreset(pick(PRESETS));
                else if (op < 0.25) {
                  if (st.lock('layout')) {
                    st.setLayout(pick(PRESETS).layout, { transient: true });
                    await wait(r() * 120);
                    st.setLayout(pick(PRESETS.filter((x) => x.orientation === d.orientation)).layout);
                    st.unlock('layout');
                  }
                } else if (op < 0.33) {
                  for (let j = 0; j < 4; j += 1) { st.patchTheme({ ink: { line: 3 + Math.floor(r() * 9) } }, { transient: true }); await wait(r() * 60); }
                  st.patchTheme({ ink: { line: 3 + Math.floor(r() * 9) } });
                } else if (op < 0.38) st.setTypeScale(0.85 + Math.round(r() * 6) * 0.05);
                else if (op < 0.48) st.addSticker({ assetId: pick(ids()), anchor: 'poster', x: Math.round(r() * 3000), y: Math.round(r() * 2000), w: 300 });
                else if (op < 0.68 && sk.length) {
                  const id = pick(sk);
                  if (st.lock(id)) {
                    for (let j = 0; j < 6; j += 1) { st.updateSticker(id, { x: Math.round(r() * 3000), y: Math.round(r() * 2000) }, { transient: true }); await wait(r() * 70); }
                    st.updateSticker(id, { w: 200 + Math.round(r() * 400) });
                    st.unlock(id);
                  }
                } else if (op < 0.73 && sk.length) { const id = pick(sk); if (!st.lockOwner(id)) st.removeSticker(id); }
                else if (op < 0.78) st.saveSnapshot('s' + n);
                else if (op < 0.82 && st.snapshots.peek().length) st.restoreSnapshot(pick(st.snapshots.peek()).id);
                else if (op < 0.92) st.undo();
                else st.setTitleVariant(pick(['toi', 'ketsuron', 'katari']));
              } catch (e) {
                console.error('op threw', String(e));
              }
              if (r() < 0.6) await wait(r() * 80);
            }
          },
          [OPS, 1000 + idx * 7919 + Number(process.env.SEED ?? 1)],
        ),
      ),
    );
    console.log(`ops done in ${Date.now() - t0}ms; settling`);
    await sleep(6000);
    const views = await Promise.all(open.map((o) => o.page.evaluate(() => JSON.stringify(window.__app.store.design.peek()))));
    const server = await readRoom(room, 'design');
    const norm = await open[0].page.evaluate(async (raw) => {
      const { normalizeDesign } = await import('/src/contracts/design.ts');
      const { defaultDesign } = await import('/src/store/room.ts');
      return JSON.stringify(normalizeDesign(raw, defaultDesign()));
    }, server);
    views.forEach((v, i) => check(`${open[i].who.slice(0, 5)} のデザインがデータベースと同じ`, v === norm, v === norm ? '' : diff(JSON.parse(norm), JSON.parse(v))));
    const hist = await Promise.all(open.map((o) => o.page.evaluate(() => window.__app.store.history.peek().map((h) => h.id).join(','))));
    check('全員の履歴の一覧が同じ', hist.every((h) => h === hist[0]), hist.map((h) => h.split(',').length).join('/'));
    const lockState = await Promise.all(open.map((o) => o.page.evaluate(() => Object.keys(window.__app.store.locks.peek()).length)));
    check('最後にロックが残っていない', lockState.every((n) => n === 0), lockState.join('/'));
    const errs = errors.filter((e) => !/favicon/.test(e));
    check('ページのエラーと console.error が 0 件', errs.length === 0, errs.slice(0, 8).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch((e) => console.log('cleanup failed', e.message));
  }
});

function diff(a, b) {
  const out = [];
  for (const key of Object.keys(a)) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) out.push(`${key}: db=${JSON.stringify(a[key]).slice(0, 160)} view=${JSON.stringify(b[key]).slice(0, 160)}`);
  return out.join(' | ');
}
done();
