/**
 * 同期を本物のブラウザで確かめる。
 *   node e2e/sync.e2e.mjs
 * (a) 単機モード: 同じブラウザの 2 つのページ（タブ）で同じ部屋をさわる。読みこみ直しても残るか。
 * (b) /home/claude/sushi-private/firebase.json があれば: 本物のデータベースで、別々のブラウザ（context）2 つ。
 *     閉じた人の在室が、もう一人の画面から 5 秒以内に消えるか。最後に試した部屋を消す。
 * Firebase の設定の値は、画面にもログにも出さない。
 */
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { check, done, launch, withServer } from './lib.mjs';

const PORT = 5181;
const PRIVATE = '/home/claude/sushi-private/firebase.json';
const UID_A = 'aaaaaaaaaaaaaaaa';
const UID_B = 'bbbbbbbbbbbbbbbb';

const state = (page) => page.evaluate(() => window.__state());

/** ページの状態が条件を満たすまで待つ（満たさなければ false） */
async function until(page, fn, arg, timeout = 8000) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

const click = (page, act) => page.click(`[data-act="${act}"]`);

/** 2 つのページで同じことを確かめる（単機と Firebase の両方で使う） */
async function scenario(label, p1, p2, reloadable) {
  const ready = (p) => until(p, () => window.__state && window.__state().phase === 'ready', null, 20000);
  check(`${label}: 1 つめのページが部屋を開いた`, await ready(p1));
  check(`${label}: 2 つめのページが同じ部屋に入れた`, await ready(p2));
  const s1 = await state(p1);
  const s2 = await state(p2);
  check(`${label}: 1 つめがホスト、2 つめはゲスト`, s1.isHost && !s2.isHost, JSON.stringify([s1.isHost, s2.isHost]));

  await click(p1, 'join');
  await click(p2, 'join');
  check(
    `${label}: 2 人とも在室が見える`,
    await until(p1, () => window.__state().members.length === 2) && (await until(p2, () => window.__state().members.length === 2)),
  );

  // 見本のページの「スタイル次」は、THEMES の 2 つ目を当てる（スタイルの id は作り直しで変わるので、当てた側から読む）
  const before = (await state(p1)).design.theme;
  await click(p1, 'theme');
  await until(p1, (b) => window.__state().design.theme !== b, before);
  const THEME = (await state(p1)).design.theme;
  check(`${label}: スタイルがもう一方に届く`, THEME !== before && (await until(p2, (t) => window.__state().design.theme === t, THEME)));

  await click(p1, 'preset'); // よこ → たて
  check(`${label}: ならべ方がもう一方に届く`, await until(p2, () => window.__state().design.orientation === 'portrait'));

  await click(p1, 'asset');
  check(`${label}: 絵がもう一方の一覧に出る`, await until(p2, () => window.__state().assets.length === 1));
  await click(p1, 'sticker');
  check(`${label}: 置いた絵がもう一方に出る`, await until(p2, () => window.__state().design.stickers.length === 1));
  const src = await p2.evaluate(async () => {
    const id = window.__state().assets[0];
    const sig = window.__store.assetSrc(id);
    for (let i = 0; i < 100 && !(sig.value && sig.value.length > 0); i += 1) await new Promise((r) => setTimeout(r, 50));
    return sig.value;
  });
  check(`${label}: 絵の画像が読める`, typeof src === 'string' && src.startsWith('data:image/png;base64,'));
  await click(p2, 'move');
  check(`${label}: 動かした絵がもう一方に届く`, await until(p1, () => window.__state().design.stickers[0]?.x === 300));

  await click(p1, 'lock');
  check(`${label}: つかんでいる印がもう一方に見える`, await until(p2, (uid) => window.__state().locks.theme === uid, s1.uid));
  const otherCan = await p2.evaluate(() => window.__store.lock('theme'));
  check(`${label}: ほかの人がつかんでいるものはつかめない`, otherCan === false);
  check(`${label}: lockOwner がつかんでいる人を返す`, (await p2.evaluate(() => window.__store.lockOwner('theme'))) === s1.uid);
  await click(p1, 'unlock');
  check(`${label}: はなすと消える`, await until(p2, () => !window.__state().locks.theme));

  await click(p2, 'vote');
  check(`${label}: 投票が届く`, await until(p1, (uid) => window.__state().votes.title[uid] === 'katari', s2.uid));

  await click(p1, 'undo'); // ならべ方をもどす
  check(`${label}: もどすがもう一方に届く`, await until(p2, () => window.__state().design.orientation === 'landscape'));
  check(`${label}: 元に戻したあとも、スタイルはそのまま`, (await state(p2)).design.theme === THEME);

  await click(p2, 'cursor');
  check(`${label}: カーソルがもう一方に見える`, await until(p1, (uid) => window.__state().cursors.includes(uid), s2.uid));

  if (reloadable) {
    await p2.reload();
    check(`${label}: 読みこみ直したページがまた開く`, await ready(p2));
    const after = await state(p2);
    check(
      `${label}: 読みこみ直しても残っている`,
      // もどすは「ならべ方」だけをもどす（あとから置いた絵は残る）
      after.design.theme === THEME && after.design.stickers.length === 1 && after.assets.length === 1 && after.design.orientation === 'landscape',
      JSON.stringify(after.design),
    );
    await click(p2, 'join');
    check(`${label}: 読みこみ直した人が入り直せる`, await until(p1, () => window.__state().members.length === 2));
  }
  for (const p of [p1, p2]) {
    const e = (await state(p)).lastError;
    check(`${label}: 書きこみの失敗がない`, e === null, e ?? '');
  }
  return THEME;
}

await withServer(PORT, async (base) => {
  const { browser, newPage, errors } = await launch();
  try {
    // ───── (a) 単機モード ─────
    console.log('(a) 単機モード（同じブラウザの 2 つのタブ）');
    const p1 = await newPage();
    await p1.goto(`${base}/demo/sync.html?as=${UID_A}`);
    await until(p1, () => location.hash.startsWith('#r='));
    const hash = await p1.evaluate(() => location.hash);
    check('単機: # に部屋が書かれる', /^#r=[a-z0-9]{20}$/.test(hash), hash);
    const p2 = await p1.context().newPage();
    p2.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p2.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
    await p2.goto(`${base}/demo/sync.html?as=${UID_B}${hash}`);
    const soloTheme = await scenario('単機', p1, p2, true);

    // タブを閉じると在室が消える（pagehide）
    await p2.close({ runBeforeUnload: true });
    check('単機: 閉じたタブの在室が消える', await until(p1, () => window.__state().members.length === 1, null, 10000));

    // すべて閉じてから開き直しても、部屋は IndexedDB に残っている
    await sleep(800);
    const ctx = p1.context();
    await p1.close({ runBeforeUnload: true });
    await sleep(300);
    const p3 = await ctx.newPage();
    p3.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p3.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
    await p3.goto(`${base}/demo/sync.html?as=${UID_A}${hash}`);
    check(
      '単機: 全部のタブを閉じたあと開き直しても残っている',
      await until(p3, (t) => window.__state && window.__state().phase === 'ready' && window.__state().design.theme === t, soloTheme, 10000),
    );
    const s3 = await state(p3);
    check('単機: 開き直した部屋に古い在室が残っていない', s3.members.length === 0, JSON.stringify(s3.members));
    await p3.close();

    // ───── (b) 本物のデータベース ─────
    if (existsSync(PRIVATE)) {
      console.log('\n(b) Firebase（別々のブラウザ 2 つ）');
      const cfg = JSON.parse(readFileSync(PRIVATE, 'utf8'));
      const letters = 'abcdefghijklmnopqrstuvwxyz';
      const roomId = 'zztest' + Array.from(crypto.getRandomValues(new Uint8Array(20)), (x) => letters[x % 26]).join('');
      const f = Buffer.from(JSON.stringify([cfg.apiKey, cfg.databaseURL, cfg.projectId])).toString('base64url');
      const fhash = `#r=${roomId}&f=${f}`;
      const proxy = process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {};
      try {
        const q1 = await newPage(proxy);
        const q2 = await newPage(proxy);
        await q1.goto(`${base}/demo/sync.html?create=1&as=${UID_A}${fhash}`);
        await until(q1, () => window.__state && window.__state().phase === 'ready', null, 20000);
        await q2.goto(`${base}/demo/sync.html?as=${UID_B}${fhash}`);
        await scenario('Firebase', q1, q2, true);
        const t0 = Date.now();
        await q2.context().close();
        const gone = await until(q1, () => window.__state().members.length === 1, null, 5000);
        check('Firebase: 閉じた人の在室が 5 秒以内に消える', gone, `${Date.now() - t0}ms`);
        check('Firebase: 閉じた人のカーソルも消える', await until(q1, () => window.__state().cursors.length === 0, null, 5000));
        await q1.context().close();
      } finally {
        // 試した部屋を消す（Node の SDK で）
        try {
          const { initializeApp, deleteApp } = await import('firebase/app');
          const { getDatabase, ref, remove } = await import('firebase/database');
          const app = initializeApp(cfg, `cleanup-${roomId}`);
          await Promise.race([remove(ref(getDatabase(app), `rooms/${roomId}`)), sleep(10000)]);
          await deleteApp(app);
          check('Firebase: 試した部屋を消した', true);
        } catch (e) {
          check('Firebase: 試した部屋を消した', false, e.message);
        }
      }
    } else {
      console.log('\n(b) Firebase の設定が無いので飛ばす');
    }

    check('ページのエラーが 0 件', errors.length === 0, errors.slice(0, 5).join(' | '));
  } finally {
    await browser.close();
  }
});
done();
