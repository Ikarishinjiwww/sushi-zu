/**
 * レビュー: データベースの決まり（rules）。部屋の id を知っている人（= 招待リンク・QR を見た人）は、
 * 認証なしで、部屋の中の何でも書きかえ・消せる（進行役を乗っ取る、部屋を丸ごと消す）。
 * 使い捨ての部屋で確かめて、最後に消す。
 *   node e2e/review/rules.review.mjs
 */
import { check, done } from '../lib.mjs';
import { fbConfig, roomId } from './rt.mjs';

const { initializeApp, deleteApp } = await import('firebase/app');
const { getDatabase, ref, set, get, remove } = await import('firebase/database');
const room = roomId();
const app = initializeApp(fbConfig(), 'rules-probe');
const db = getDatabase(app);
const r = (p) => ref(db, `rooms/${room}${p ? '/' + p : ''}`);
const tryIt = async (fn) => { try { await fn(); return true; } catch { return false; } };
try {
  await set(r('meta'), { v: 1, createdAt: 1, hostUid: 'hostaaaaaaaaaaaa', mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false });
  await set(r('design/theme'), { name: 'x' });
  check('ほかのルームの一覧は読めない', !(await tryIt(() => get(ref(db, 'rooms')))));
  check('部屋の外には書けない', !(await tryIt(() => set(ref(db, 'zzreview-outside'), 1))));
  check('(危険) 部外者が進行役を乗っ取れない', !(await tryIt(() => set(r('meta/hostUid'), 'strangerxxxxxxxx'))));
  check('(危険) 部外者が部屋を丸ごと消せない', !(await tryIt(() => remove(r('')))));
  check('(危険) 決まっていない形の値を書けない', !(await tryIt(() => set(r('design/stickers'), 'garbage'))));
} finally {
  await remove(r('')).catch(() => {});
  await deleteApp(app);
}
done();
