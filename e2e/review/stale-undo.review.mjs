/**
 * レビュー（S1 の再現）: 回線が切れていた人が、上のバーの「もどす」を押すと、
 * その人が最後に見た古い履歴の「変える前」が、つながったときに全員のデザインに書かれる。
 * そのあいだにほかの人が当てたふんいきは消える。本物の Firebase・本物の画面で。
 * 直しの波で決めたふるまい: 切れているあいだは「もどす」が押せない（押そうとしても何も変わらない）。つながると押せる。
 *   node e2e/review/stale-undo.review.mjs
 */
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done } from '../lib.mjs';
import { deleteRoom, encF, fbConfig, key32, launchBrowser, openPerson, roomId, uid, until, withQuietServer } from './rt.mjs';

const room = roomId();
const f = encF(fbConfig());
const k = key32();
const errors = [];
const theme = (p) => p.evaluate(() => window.__app.store.design.peek().theme.id);
const net = (p, on) => p.evaluate((on) => { const a = window.__app.adapter; const r = a.r; on ? r.m.goOnline(r.db) : r.m.goOffline(r.db); }, on);

await withQuietServer(5197, async (base) => {
  const browser = await launchBrowser();
  try {
    const A = await openPerson(browser, base, { room, f, k, who: uid('hostu'), host: true, profile: { name: 'エー', avatar: 'maguro', device: 'pc' }, errors });
    await until(A.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    const B = await openPerson(browser, base, { room, f, k, who: uid('memub'), profile: { name: 'ビー', avatar: 'ebi', device: 'pc' }, errors });
    const C = await openPerson(browser, base, { room, f, k, who: uid('memuc'), profile: { name: 'シー', avatar: 'tamago', device: 'pc' }, errors });
    for (const p of [A, B, C]) await until(p.page, () => window.__app?.store?.me.value && window.__app.store.phase.value === 'ready', null, 20000);
    await sleep(2000);
    const T = await A.page.evaluate(async () => (await import('/src/presets/themes.ts')).THEMES.map((t) => t.id));
    await A.page.evaluate(async (id) => { const { themeById } = await import('/src/presets/themes.ts'); window.__app.store.applyTheme(themeById(id)); }, T[1]);
    await until(C.page, (id) => window.__app.store.design.peek().theme.id === id, T[1]);
    // C の回線が切れる
    await net(C.page, false);
    await sleep(1500);
    await B.page.evaluate(async (id) => { const { themeById } = await import('/src/presets/themes.ts'); window.__app.store.applyTheme(themeById(id)); }, T[2]);
    await sleep(800);
    await A.page.evaluate(async (id) => { const { themeById } = await import('/src/presets/themes.ts'); window.__app.store.applyTheme(themeById(id)); }, T[3]);
    await until(B.page, (id) => window.__app.store.design.peek().theme.id === id, T[3]);
    check('A と B は最新のふんいき', (await theme(A.page)) === T[3] && (await theme(B.page)) === T[3]);
    // 決めたふるまい（直しの波）: つながっていないあいだは「もどす」を押せない。押そうとしても何も変わらない。つながると押せる
    check('回線が切れている C の「もどす」は押せない', await until(C.page, () => document.querySelector('[data-testid=undo]')?.disabled === true, null, 10000));
    const cBefore = await theme(C.page);
    await C.page.locator('[data-testid=undo]').click({ force: true, timeout: 2000 }).catch(() => undefined);
    const undoCalled = await C.page.evaluate(() => window.__app.store.undo());
    check('切れているときの undo() は何もしないで false', undoCalled === false);
    await sleep(4000);
    check('押そうとしても、C の画面は何も変わらない', (await theme(C.page)) === cBefore);
    await net(C.page, true);
    check('つながると、C の「もどす」が押せる', await until(C.page, () => document.querySelector('[data-testid=undo]')?.disabled === false, null, 20000));
    await sleep(5000);
    const a = await theme(A.page), b = await theme(B.page), c = await theme(C.page);
    console.log(`  after C's undo: A=${a} B=${b} C=${c}; before undo the group had ${T[3]}`);
    check('C の「もどす」で、ほかの人が当てた新しいふんいきが消えない', a === T[3] || a === T[2], `A sees ${a} (= the theme from before the FIRST change)`);
    check('エラー 0 件', errors.length === 0, errors.slice(0, 4).join('\n'));
  } finally {
    await browser.close();
    await deleteRoom(room).catch(() => {});
  }
});
done();
