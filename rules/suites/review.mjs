/**
 * C. The review's script (e2e/review/rules.review.mjs), adapted to the emulator: same writes, same checks,
 * same order. Only the connection (emulator instead of the real database) and the cleanup (admin API,
 * because the new rules forbid deleting the room) differ.
 * Under the new rules all five checks must pass; under the old rules the three "(危険)" checks fail (as the review found).
 */
import { admin, roomId } from '../lib/emu.mjs';
import { SET, sdk, table } from '../lib/probe.mjs';

const NEW = SET === 'new';
const T = table('review');
const { m, db, close } = await sdk('rules-probe');
const room = roomId('zzreview');
const r = (p) => m.ref(db, `rooms/${room}${p ? '/' + p : ''}`);
const tryIt = async (fn) => {
  try {
    await fn();
    return true;
  } catch {
    return false;
  }
};
const row = (name, attackWorked, expectWorked) => T.add(name, { r: attackWorked ? 'ALLOW' : 'DENY' }, expectWorked ? 'ALLOW' : 'DENY');
try {
  await m.set(r('meta'), { v: 1, createdAt: 1, hostUid: 'hostaaaaaaaaaaaa', mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false });
  await m.set(r('design/theme'), { name: 'x' });
  row('ほかのルームの一覧は読めない  [get(rooms)]', await tryIt(() => m.get(m.ref(db, 'rooms'))), false);
  row('部屋の外には書けない  [set(zzreview-outside)]', await tryIt(() => m.set(m.ref(db, 'zzreview-outside'), 1)), false);
  row('(危険) 部外者が進行役を乗っ取れない  [set(meta/hostUid)]', await tryIt(() => m.set(r('meta/hostUid'), 'strangerxxxxxxxx')), !NEW);
  row('(危険) 部外者が部屋を丸ごと消せない  [remove(rooms/$room)]', await tryIt(() => m.remove(r(''))), !NEW);
  // under the old rules the room is gone now; put it back so the last check tests the same thing
  if (!(await admin('GET', `rooms/${room}/meta`))) await m.set(r('meta'), { v: 1, createdAt: 1, hostUid: 'hostaaaaaaaaaaaa', mission: 'lobby', missionEndsAt: 0, helperAliveAt: 0, locked: false });
  row('(危険) 決まっていない形の値を書けない  [set(design/stickers, "garbage")]', await tryIt(() => m.set(r('design/stickers'), 'garbage')), !NEW);
} finally {
  await admin('DELETE', `rooms/${room}`).catch(() => {});
  await admin('DELETE', 'zzreview-outside').catch(() => {});
  await close();
}
process.exit(T.done() === 0 ? 0 : 1);
